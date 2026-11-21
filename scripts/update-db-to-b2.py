#!/usr/bin/env python3
"""Point catalogue rows at B2 only after confirming each target object exists.

Reads every catalogue page, verifies the B2 object, and updates one row at a
time with an optimistic video_path filter. Missing objects are never linked.
"""
import os
import re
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
session.headers.update({
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
})
rest_url = f"{SUPABASE_URL}/rest/v1/catalog_titles"


def catalogue_rows():
    offset = 0
    while True:
        response = session.get(
            rest_url,
            params={
                "select": "id,video_path",
                "video_path": "not.is.null",
                "order": "id.asc",
            },
            headers={"Range": f"{offset}-{offset + PAGE_SIZE - 1}", "Range-Unit": "items"},
            timeout=90,
        )
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list):
            raise RuntimeError("Unexpected catalogue response from Supabase.")
        for row in rows:
            yield row
        if len(rows) < PAGE_SIZE:
            break
        offset += len(rows)


def b2_key_for(path):
    if path.startswith("b2/"):
        return path[3:]
    if path.startswith("r2/"):
        return path[3:]
    if path.startswith("videos/"):
        return path
    return None


def object_exists(key):
    try:
        s3.head_object(Bucket=B2_BUCKET, Key=key)
        return True
    except ClientError as error:
        code = str(error.response.get("Error", {}).get("Code", ""))
        status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if code in {"404", "NoSuchKey", "NotFound"} or status == 404:
            return False
        raise


updated = 0
verified = 0
missing_objects = []
unsupported = 0
for row in catalogue_rows():
    old_path = row.get("video_path") or ""
    key = b2_key_for(old_path)
    if not key:
        unsupported += 1
        continue

    if not object_exists(key):
        missing_objects.append((row.get("id"), old_path))
        continue
    verified += 1

    new_path = f"b2/{key}"
    if old_path == new_path:
        continue

    response = session.patch(
        rest_url,
        params={"id": f"eq.{row['id']}", "video_path": f"eq.{old_path}"},
        headers={"Prefer": "return=minimal"},
        json={"video_path": new_path},
        timeout=60,
    )
    if response.status_code not in (200, 204):
        raise RuntimeError(
            f"Could not update catalogue row {row['id']}: "
            f"HTTP {response.status_code} {response.text[:300]}"
        )
    updated += 1

print(
    f"Catalogue migration complete: {verified} B2 objects verified, "
    f"{updated} paths updated, {unsupported} non-video paths skipped, "
    f"{len(missing_objects)} referenced objects missing."
)
if missing_objects:
    for row_id, path in missing_objects[:100]:
        print(f"MISSING {row_id}: {path}")
    raise SystemExit(1)
