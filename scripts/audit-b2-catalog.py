#!/usr/bin/env python3
"""Daily read-only reconciliation of catalogue video paths against object storage.

The audit never edits catalogue rows or deletes files. It fails the workflow if a
published or draft catalogue row points to a missing object, and reports B2
objects that are not currently referenced by the catalogue.
"""
import os
import re
import sys

import boto3
import requests


def required(name, value):
    if not value:
        raise SystemExit(f"Required audit setting is missing: {name}")
    return value


SUPABASE_URL = required("SUPABASE_URL", os.environ.get("SUPABASE_URL", "").rstrip("/"))
SUPABASE_KEY = required(
    "SUPABASE_SERVICE_ROLE_KEY",
    os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""),
)
B2_KEY_ID = required("B2_KEY_ID", os.environ.get("B2_KEY_ID", ""))
B2_APP_KEY = required(
    "B2_APPLICATION_KEY",
    os.environ.get("B2_APP_KEY") or os.environ.get("B2_APPLICATION_KEY", ""),
)
B2_BUCKET = required(
    "B2_BUCKET_NAME",
    os.environ.get("B2_BUCKET") or os.environ.get("B2_BUCKET_NAME", ""),
)
B2_ENDPOINT = required("B2_ENDPOINT", os.environ.get("B2_ENDPOINT", "").strip())

if not B2_ENDPOINT.startswith(("http://", "https://")):
    B2_ENDPOINT = "https://" + B2_ENDPOINT

B2_REGION_MATCH = re.search(r"s3\.([^.]+)\.", B2_ENDPOINT)
B2_REGION = B2_REGION_MATCH.group(1) if B2_REGION_MATCH else os.environ.get("B2_REGION", "us-east-005")

b2 = boto3.client(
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
})
rest_url = f"{SUPABASE_URL}/rest/v1/catalog_titles"
PAGE_SIZE = 1000


def fetch_catalogue():
    rows = []
    offset = 0
    while True:
        response = session.get(
            rest_url,
            params={
                "select": "id,name,kind,series_name,season,episode,video_path,published,archived",
                "video_path": "not.is.null",
                "order": "id.asc",
            },
            headers={"Range": f"{offset}-{offset + PAGE_SIZE - 1}", "Range-Unit": "items"},
            timeout=90,
        )
        response.raise_for_status()
        page = response.json()
        if not isinstance(page, list):
            raise RuntimeError("Unexpected catalogue response from Supabase.")
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            break
        offset += len(page)
    return rows


def list_keys(client, bucket):
    keys = set()
    paginator = client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix="videos/"):
        for item in page.get("Contents", []):
            key = item.get("Key")
            if key:
                keys.add(key)
    return keys


catalogue = fetch_catalogue()
b2_keys = list_keys(b2, B2_BUCKET)
b2_references = {}
r2_references = {}
unsupported = []

for row in catalogue:
    path = row.get("video_path") or ""
    if path.startswith("b2/"):
        b2_references.setdefault(path[3:], []).append(row)
    elif path.startswith("videos/"):
        # Unprefixed videos/ paths use the configured upload provider. B2 is
        # the active provider whenever the B2 credentials are configured.
        b2_references.setdefault(path, []).append(row)
    elif path.startswith("r2/"):
        r2_references.setdefault(path[3:], []).append(row)
    else:
        unsupported.append((row.get("id"), path))

missing_b2 = [
    row
    for key, rows in b2_references.items()
    if key not in b2_keys
    for row in rows
]
unlinked_b2 = sorted(b2_keys - set(b2_references))

# Check legacy Cloudflare R2 paths too when its credentials are still present.
r2_account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
r2_bucket = os.environ.get("CLOUDFLARE_R2_BUCKET", "")
r2_access = os.environ.get("CLOUDFLARE_R2_ACCESS_KEY_ID", "")
r2_secret = os.environ.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY", "")
missing_r2 = []
r2_checked = False
if r2_account and r2_bucket and r2_access and r2_secret:
    r2 = boto3.client(
        "s3",
        endpoint_url=f"https://{r2_account}.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id=r2_access,
        aws_secret_access_key=r2_secret,
    )
    r2_keys = list_keys(r2, r2_bucket)
    missing_r2 = [
        row
        for key, rows in r2_references.items()
        if key not in r2_keys
        for row in rows
    ]
    r2_checked = True

lines = [
    "# LOVAN catalogue / storage audit",
    "",
    f"- Catalogue rows with video paths: **{len(catalogue)}**",
    f"- B2 objects under videos/: **{len(b2_keys)}**",
    f"- Catalogue B2 references checked: **{sum(len(v) for v in b2_references.values())}**",
    f"- Missing B2 references: **{len(missing_b2)}**",
    f"- Unlinked B2 objects (review only): **{len(unlinked_b2)}**",
    f"- Legacy R2 references: **{sum(len(v) for v in r2_references.values())}**",
    f"- R2 checked: **{'yes' if r2_checked else 'no — R2 credentials not configured'}**",
    f"- Unsupported/non-video paths skipped: **{len(unsupported)}**",
]
if missing_b2:
    lines.extend(["", "## Missing B2 objects"])
    for row in missing_b2[:100]:
        lines.append(
            f"- {row.get('series_name') or row.get('name')} "
            f"S{row.get('season') or '-'}E{row.get('episode') or '-'}: "
            f"`{row.get('video_path')}`"
        )
if missing_r2:
    lines.extend(["", "## Missing R2 objects"])
    for row in missing_r2[:100]:
        lines.append(f"- {row.get('name')}: `{row.get('video_path')}`")
if unlinked_b2:
    lines.extend(["", "## Unlinked B2 objects — not deleted"])
    lines.extend(f"- `{key}`" for key in unlinked_b2[:100])
if unsupported:
    lines.extend(["", "## Paths not covered by this storage audit"])
    lines.extend(f"- `{path}` (row {row_id})" for row_id, path in unsupported[:100])

summary = "\n".join(lines) + "\n"
print(summary)
summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as output:
        output.write(summary)

if missing_b2 or missing_r2:
    raise SystemExit(
        f"Storage audit failed: {len(missing_b2)} B2 and {len(missing_r2)} R2 catalogue references are missing."
    )
