#!/usr/bin/env python3
"""Copy every object from Supabase Storage media/videos into B2 and verify it.

This script is deliberately additive: it never deletes objects. It paginates
through every folder and refuses to silently skip failed downloads/uploads.
"""
import os
import re
import shutil
import tempfile

import boto3
import requests
from botocore.exceptions import ClientError

PAGE_SIZE = 1000
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
B2_KEY_ID = os.environ.get("B2_KEY_ID", "")
B2_APP_KEY = os.environ.get("B2_APP_KEY") or os.environ.get("B2_APPLICATION_KEY", "")
B2_BUCKET = os.environ.get("B2_BUCKET") or os.environ.get("B2_BUCKET_NAME", "")
B2_ENDPOINT = os.environ.get("B2_ENDPOINT", "").strip()

missing = [name for name, value in {
    "SUPABASE_URL": SUPABASE_URL,
    "SUPABASE_SERVICE_ROLE_KEY": SUPABASE_KEY,
    "B2_KEY_ID": B2_KEY_ID,
    "B2_APPLICATION_KEY": B2_APP_KEY,
    "B2_BUCKET_NAME": B2_BUCKET,
    "B2_ENDPOINT": B2_ENDPOINT,
}.items() if not value]
if missing:
    raise SystemExit("Required migration settings are missing: " + ", ".join(missing))

if not B2_ENDPOINT.startswith(("http://", "https://")):
    B2_ENDPOINT = "https://" + B2_ENDPOINT

B2_REGION_MATCH = re.search(r"s3\.([^.]+)\.", B2_ENDPOINT)
B2_REGION = B2_REGION_MATCH.group(1) if B2_REGION_MATCH else os.environ.get("B2_REGION", "us-east-005")

s3 = boto3.client(
    "s3",
    endpoint_url=B2_ENDPOINT,
    region_name=B2_REGION,
    aws_access_key_id=B2_KEY_ID,
    aws_secret_access_key=B2_APP_KEY,
)
session = requests.Session()
session.headers.update({"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"})
list_url = f"{SUPABASE_URL}/storage/v1/object/list/media"


def list_folder(folder):
    """List every object in a folder, including nested folders and later pages."""
    offset = 0
    while True:
        response = session.post(
            list_url,
            json={
                "prefix": folder,
                "limit": PAGE_SIZE,
                "offset": offset,
                "sortBy": {"column": "name", "order": "asc"},
            },
            timeout=90,
        )
        response.raise_for_status()
        items = response.json()
        if not isinstance(items, list):
            raise RuntimeError(f"Unexpected Storage listing response for {folder!r}.")
        for item in items:
            name = item.get("name")
            if not name:
                continue
            object_path = f"{folder}/{name}"
            metadata = item.get("metadata") or {}
            if item.get("id") is None and not metadata:
                yield from list_folder(object_path)
            else:
                yield object_path, item
        if len(items) < PAGE_SIZE:
            break
        offset += len(items)


def existing_size(key):
    try:
        return int(s3.head_object(Bucket=B2_BUCKET, Key=key).get("ContentLength", 0))
    except ClientError as error:
        code = str(error.response.get("Error", {}).get("Code", ""))
        status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if code in {"404", "NoSuchKey", "NotFound"} or status == 404:
            return None
        raise


uploaded = 0
already_present = 0
checked = 0
for object_path, item in list_folder("videos"):
    checked += 1
    metadata = item.get("metadata") or {}
    expected_size = int(metadata.get("size") or item.get("size") or 0)
    current_size = existing_size(object_path)

    if current_size is not None:
        if expected_size and current_size != expected_size:
            raise RuntimeError(
                f"B2 already contains {object_path} at {current_size} bytes, "
                f"but Supabase Storage reports {expected_size} bytes. "
                "Refusing to overwrite a different object."
            )
        already_present += 1
        continue

    download_url = f"{SUPABASE_URL}/storage/v1/object/authenticated/media/{object_path}"
    print(f"Copying {object_path}")
    with session.get(download_url, stream=True, timeout=(30, 600)) as response:
        response.raise_for_status()
        response.raw.decode_content = True
        with tempfile.SpooledTemporaryFile(max_size=64 * 1024 * 1024) as buffer:
            shutil.copyfileobj(response.raw, buffer)
            downloaded_size = buffer.tell()
            if downloaded_size <= 0:
                raise RuntimeError(f"Downloaded an empty object: {object_path}")
            if expected_size and downloaded_size != expected_size:
                raise RuntimeError(
                    f"Download size mismatch for {object_path}: "
                    f"{downloaded_size} bytes, expected {expected_size}."
                )
            buffer.seek(0)
            content_type = metadata.get("mimetype") or metadata.get("contentType") or "application/octet-stream"
            s3.upload_fileobj(
                buffer,
                B2_BUCKET,
                object_path,
                ExtraArgs={"ContentType": content_type},
            )

    verified_size = existing_size(object_path)
    if verified_size != downloaded_size:
        raise RuntimeError(
            f"B2 verification failed for {object_path}: "
            f"stored {verified_size} bytes, downloaded {downloaded_size}."
        )
    uploaded += 1

print(
    f"Storage migration verified: {checked} source objects checked, "
    f"{uploaded} uploaded, {already_present} already present. No objects were deleted."
)
