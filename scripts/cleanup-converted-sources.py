#!/usr/bin/env python3
"""Safely replace paired MKV source objects with their existing MP4 conversions.

Only considers exact filename-stem pairs:
  videos/<stem>.mkv
  videos/converted/<stem>.mp4

For each pair it verifies both B2 objects, updates every catalogue reference to
the MKV to the B2 MP4 path, re-reads the catalogue to confirm no references
remain, and only then deletes the MKV. MP4 objects are never deleted.
"""
import os
import re
import sys
import boto3
import requests
from botocore.exceptions import ClientError

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
B2_KEY_ID = os.environ.get("B2_KEY_ID", "")
B2_APP_KEY = os.environ.get("B2_APP_KEY") or os.environ.get("B2_APPLICATION_KEY", "")
B2_BUCKET = os.environ.get("B2_BUCKET") or os.environ.get("B2_BUCKET_NAME", "")
B2_ENDPOINT = os.environ.get("B2_ENDPOINT", "").strip()
PAGE_SIZE = 1000

required = {
    "SUPABASE_URL": SUPABASE_URL,
    "SUPABASE_SERVICE_ROLE_KEY": SUPABASE_KEY,
    "B2_KEY_ID": B2_KEY_ID,
    "B2_APPLICATION_KEY": B2_APP_KEY,
    "B2_BUCKET_NAME": B2_BUCKET,
    "B2_ENDPOINT": B2_ENDPOINT,
}
missing = [key for key, value in required.items() if not value]
if missing:
    raise SystemExit("Missing required secrets: " + ", ".join(missing))

if not B2_ENDPOINT.startswith(("http://", "https://")):
    B2_ENDPOINT = "https://" + B2_ENDPOINT
region_match = re.search(r"s3\.([^.]+)\.", B2_ENDPOINT)
region = region_match.group(1) if region_match else os.environ.get("B2_REGION", "us-east-005")

s3 = boto3.client(
    "s3",
    endpoint_url=B2_ENDPOINT,
    region_name=region,
    aws_access_key_id=B2_KEY_ID,
    aws_secret_access_key=B2_APP_KEY,
)
http = requests.Session()
http.headers.update({
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
})
catalog_url = f"{SUPABASE_URL}/rest/v1/catalog_titles"


def all_catalogue_rows():
    offset = 0
    while True:
        response = http.get(
            catalog_url,
            params={"select": "id,video_path", "video_path": "not.is.null", "order": "id.asc"},
            headers={"Range": f"{offset}-{offset + PAGE_SIZE - 1}", "Range-Unit": "items"},
            timeout=90,
        )
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list):
            raise RuntimeError("Supabase returned an unexpected catalogue response.")
        yield from rows
        if len(rows) < PAGE_SIZE:
            break
        offset += len(rows)


def head(key):
    try:
        return s3.head_object(Bucket=B2_BUCKET, Key=key)
    except ClientError as error:
        code = str(error.response.get("Error", {}).get("Code", ""))
        status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if code in {"404", "NoSuchKey", "NotFound"} or status == 404:
            return None
        raise


def source_path_variants(filename):
    return {
        f"videos/{filename}",
        f"b2/videos/{filename}",
        f"r2/videos/{filename}",
    }


def update_catalogue(row, old_path, new_path):
    response = http.patch(
        catalog_url,
        params={"id": f"eq.{row['id']}", "video_path": f"eq.{old_path}"},
        headers={"Prefer": "return=representation"},
        json={"video_path": new_path},
        timeout=60,
    )
    response.raise_for_status()
    changed = response.json()
    if len(changed) != 1 or changed[0].get("video_path") != new_path:
        raise RuntimeError(
            f"Catalogue update did not affect exactly one row ({row['id']}); "
            "source file will not be deleted."
        )


def main():
    paginator = s3.get_paginator("list_objects_v2")
    converted = []
    for page in paginator.paginate(Bucket=B2_BUCKET, Prefix="videos/converted/"):
        for item in page.get("Contents", []):
            key = item["Key"]
            if key.lower().endswith(".mp4"):
                converted.append(key)

    if not converted:
        print("No converted MP4 objects found under videos/converted/. Nothing to do.")
        return

    rows = list(all_catalogue_rows())
    deleted = 0
    skipped = 0
    updated = 0
    print(f"Found {len(converted)} converted MP4 objects. Checking exact MKV counterparts.")

    for mp4_key in sorted(converted):
        filename = mp4_key.rsplit("/", 1)[-1]
        stem = filename[:-4]
        mkv_key = f"videos/{stem}.mkv"

        mp4_info = head(mp4_key)
        mkv_info = head(mkv_key)
        if not mp4_info or int(mp4_info.get("ContentLength", 0)) <= 0:
            print(f"SKIP {mkv_key}: matching MP4 is missing or empty.")
            skipped += 1
            continue
        if not mkv_info:
            print(f"SKIP {mkv_key}: source MKV is already absent.")
            skipped += 1
            continue

        old_variants = source_path_variants(mkv_key.removeprefix("videos/"))
        references = [
            row for row in rows
            if (row.get("video_path") or "") in old_variants
        ]
        new_path = f"b2/{mp4_key}"

        # Move catalogue references first. If any update fails, do not delete.
        for row in references:
            old_path = row["video_path"]
            update_catalogue(row, old_path, new_path)
            row["video_path"] = new_path
            updated += 1

        # Re-read live catalogue state before deleting the source object.
        remaining = [
            row for row in all_catalogue_rows()
            if (row.get("video_path") or "") in old_variants
        ]
        if remaining:
            print(f"KEEP {mkv_key}: {len(remaining)} catalogue reference(s) remain.")
            skipped += 1
            continue

        # Final target check immediately before the destructive operation.
        if not head(mp4_key):
            print(f"KEEP {mkv_key}: MP4 disappeared before deletion.")
            skipped += 1
            continue

        s3.delete_object(Bucket=B2_BUCKET, Key=mkv_key)
        deleted += 1
        print(
            f"DELETED {mkv_key} (source {mkv_info.get('ContentLength')} bytes); "
            f"kept {mp4_key} ({mp4_info.get('ContentLength')} bytes); "
            f"catalogue rows redirected: {len(references)}"
        )

    print(
        f"Cleanup finished: {deleted} MKV source objects deleted, "
        f"{updated} catalogue paths redirected, {skipped} pairs skipped. "
        "No MP4 objects were deleted."
    )


if __name__ == "__main__":
    main()
