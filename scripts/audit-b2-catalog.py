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
from botocore.exceptions import ClientError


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


# Optional focused, read-only object diagnostic. The key and expected size are
# non-secret identifiers; credentials remain in GitHub Actions secrets.
diagnostic_key = os.environ.get("B2_DIAGNOSTIC_KEY", "").strip()
diagnostic_expected_size = os.environ.get("B2_DIAGNOSTIC_EXPECTED_SIZE", "").strip()
diagnostic_failed = False
diagnostic_lines = []
if diagnostic_key:
    diagnostic_lines.extend(["", "## Focused B2 playback-object diagnostic", f"- Object: `{diagnostic_key}`"])
    try:
        head = b2.head_object(Bucket=B2_BUCKET, Key=diagnostic_key)
        actual_size = int(head.get("ContentLength", -1))
        content_type = head.get("ContentType", "not provided")
        accept_ranges = head.get("AcceptRanges", "not provided")
        etag = head.get("ETag", "not provided")
        diagnostic_lines.extend([
            f"- HEAD: **success** (HTTP {head.get('ResponseMetadata', {}).get('HTTPStatusCode', 'unknown')})",
            f"- Object size: **{actual_size:,} bytes**",
            f"- Expected size: **{int(diagnostic_expected_size):,} bytes**" if diagnostic_expected_size.isdigit() else "- Expected size: not configured",
            f"- Content-Type: `{content_type}`",
            f"- Accept-Ranges: `{accept_ranges}`",
            f"- ETag: `{etag}`",
        ])
        if diagnostic_expected_size.isdigit() and actual_size != int(diagnostic_expected_size):
            diagnostic_failed = True
            diagnostic_lines.append("- Size check: **FAILED — object size differs from catalogue expectation**")
        else:
            diagnostic_lines.append("- Size check: **passed**")
        ranged = b2.get_object(Bucket=B2_BUCKET, Key=diagnostic_key, Range="bytes=0-1023")
        first_bytes = ranged["Body"].read(1024)
        range_status = ranged.get("ResponseMetadata", {}).get("HTTPStatusCode", "unknown")
        content_range = ranged.get("ContentRange", "not provided")
        diagnostic_lines.extend([
            f"- Range GET: **HTTP {range_status}**",
            f"- Content-Range: `{content_range}`",
            f"- Bytes received: **{len(first_bytes)}**",
        ])
        range_ok = range_status == 206 and len(first_bytes) == 1024 and content_range.startswith("bytes 0-1023/")
        if range_ok:
            diagnostic_lines.append("- Byte-range check: **passed**")
        else:
            diagnostic_failed = True
            diagnostic_lines.append("- Byte-range check: **FAILED — expected HTTP 206 and exactly 1,024 bytes for bytes 0-1023**")
        if content_type not in ("video/mp4", "application/mp4"):
            diagnostic_lines.append("- Content-Type warning: expected `video/mp4` or `application/mp4`; verify browser playback compatibility")
    except ClientError as exc:
        diagnostic_failed = True
        # AWS-compatible service errors provide codes without exposing credentials.
        error = exc.response.get("Error", {})
        metadata = exc.response.get("ResponseMetadata", {})
        code = str(error.get("Code", "unknown"))
        message = str(error.get("Message", "No service message"))
        message = message.replace(B2_KEY_ID, "[REDACTED]").replace(B2_APP_KEY, "[REDACTED]")
        diagnostic_lines.append(f"- Diagnostic: **FAILED (ClientError: {code})**")
        diagnostic_lines.append(f"- Service message: `{message[:240]}`")
        diagnostic_lines.append(f"- HTTP status: **{metadata.get('HTTPStatusCode', 'unknown')}**")
        if metadata.get("RequestId"):
            diagnostic_lines.append(f"- Request ID: `{metadata['RequestId']}`")
    except Exception as exc:
        diagnostic_failed = True
        diagnostic_lines.append(f"- Diagnostic: **FAILED ({type(exc).__name__})**")
        diagnostic_lines.append("- No further details available for this error type.")

# In focused mode, finish here. Do not run the catalogue-wide bucket listing:
# that requires ListObjectsV2 permission and is unrelated to checking this file.
if diagnostic_key:
    focused_summary = "\n".join([
        "# LOVAN focused Dune storage diagnostic",
        *diagnostic_lines,
        "",
    ])
    print(focused_summary)
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as output:
            output.write(focused_summary)
    if diagnostic_failed:
        raise SystemExit("Focused Dune storage diagnostic failed.")
    raise SystemExit(0)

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

lines.extend(diagnostic_lines)

summary = "\n".join(lines) + "\n"
print(summary)
summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as output:
        output.write(summary)

if missing_b2 or missing_r2 or diagnostic_failed:
    raise SystemExit(
        f"Storage audit failed: {len(missing_b2)} B2 and {len(missing_r2)} R2 catalogue references are missing; focused B2 diagnostic failed: {diagnostic_failed}."
    )
