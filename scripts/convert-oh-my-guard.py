#!/usr/bin/env python3
"""Convert LOVAN's Oh My Guard MKV episodes to browser-friendly MP4 files.

Run in Google Cloud Shell. The original MKV objects are never deleted.
A database row is updated only after its MP4 has been uploaded and verified.
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DEFAULT_SUPABASE_URL = "https://c--574ff51b-bf2a-4d86-8735-6d7cea7f066b-prod.lovable.cloud"
TITLE_NAME = os.environ.get("TITLE_NAME", "Oh My Guard")


def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value and sys.stdin.isatty():
        prompts = {
            "SUPABASE_SERVICE_ROLE_KEY": "Lovable/Supabase service-role key: ",
            "B2_KEY_ID": "Backblaze B2 key ID: ",
            "B2_APPLICATION_KEY": "Backblaze B2 application key: ",
            "B2_BUCKET_NAME": "Backblaze B2 bucket name: ",
            "B2_ENDPOINT": "Backblaze S3 endpoint (for example s3.us-east-005.backblazeb2.com): ",
        }
        prompt = prompts.get(name, f"{name}: ")
        value = getpass.getpass(prompt).strip() if "KEY" in name else input(prompt).strip()
        if value:
            os.environ[name] = value
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value


def supabase_request(
    method: str,
    path: str,
    *,
    params: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
) -> Any:
    base_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    key = require_env("SUPABASE_SERVICE_ROLE_KEY")
    headers = {
        "apikey": key,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
    }
    # Legacy service-role JWTs also use Bearer auth. New sb_secret_ keys do not.
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"
    if method == "PATCH":
        headers["Prefer"] = "return=representation"

    url = f"{base_url}{path}"
    if params:
        url += "?" + urlencode(params)
    body = json.dumps(payload).encode() if payload is not None else None
    request = Request(url, data=body, headers=headers, method=method)
    try:
        with urlopen(request, timeout=60) as response:
            raw = response.read().decode()
            return json.loads(raw) if raw else None
    except HTTPError as exc:
        detail = exc.read().decode(errors="replace")
        raise RuntimeError(f"Catalogue request failed [{exc.code}]: {detail}") from exc


def find_episodes() -> list[dict[str, Any]]:
    rows = supabase_request(
        "GET",
        "/rest/v1/catalog_titles",
        params={
            "select": "id,name,series_name,season,episode,video_path",
            "or": f"(name.eq.{TITLE_NAME},series_name.eq.{TITLE_NAME})",
            "order": "season.asc,episode.asc",
            "limit": "1000",
        },
    )
    if not isinstance(rows, list):
        raise RuntimeError("The catalogue returned an unexpected response.")
    return rows


def episode_label(row: dict[str, Any]) -> str:
    season = row.get("season")
    episode = row.get("episode")
    if season is not None and episode is not None:
        return f"S{int(season):02d}E{int(episode):02d}"
    return str(row.get("name") or TITLE_NAME)


def run(command: list[str]) -> None:
    print("+", " ".join(command), flush=True)
    subprocess.run(command, check=True)


def video_properties(source: Path) -> tuple[str, str]:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,pix_fmt",
            "-of",
            "json",
            str(source),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    streams = json.loads(result.stdout).get("streams", [])
    if not streams:
        raise RuntimeError(f"No video stream found in {source.name}")
    return streams[0].get("codec_name", ""), streams[0].get("pix_fmt", "")


def convert_to_mp4(source: Path, destination: Path) -> None:
    """Copy compatible H.264 video; otherwise transcode it to H.264.

    All audio tracks are converted to AAC. Embedded subtitle tracks are not copied;
    LOVAN's separately stored subtitles are unaffected.
    """
    codec, pixel_format = video_properties(source)
    compatible_copy = codec == "h264" and pixel_format in {"yuv420p", "yuvj420p"}
    command = [
        "ffmpeg",
        "-hide_banner",
        "-y",
        "-i",
        str(source),
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-map_metadata",
        "0",
    ]
    if compatible_copy:
        print("Compatible H.264 video: remuxing without re-encoding the picture.")
        command += ["-c:v", "copy"]
    else:
        print(f"Converting {codec or 'unknown'} / {pixel_format or 'unknown'} to H.264.")
        command += [
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
        ]
    command += [
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        str(destination),
    ]
    run(command)

    # Validate the output before anything is uploaded or changed in the catalogue.
    run([
        "ffprobe",
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "json",
        str(destination),
    ])
    codec, _ = video_properties(destination)
    if codec != "h264" or destination.stat().st_size == 0:
        raise RuntimeError(f"MP4 validation failed for {destination.name}")


def make_b2_client() -> tuple[Any, str]:
    try:
        import boto3
        from botocore.config import Config
    except ImportError as exc:
        raise RuntimeError(
            "boto3 is missing. Run: python3 -m pip install --user boto3"
        ) from exc

    endpoint = require_env("B2_ENDPOINT").replace("https://", "").replace("http://", "").rstrip("/")
    bucket = require_env("B2_BUCKET_NAME")
    region_match = re.match(r"s3\.([^.]+)\.", endpoint)
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{endpoint}",
        aws_access_key_id=require_env("B2_KEY_ID"),
        aws_secret_access_key=require_env("B2_APPLICATION_KEY"),
        region_name=region_match.group(1) if region_match else "us-east-005",
        config=Config(signature_version="s3v4", retries={"max_attempts": 5, "mode": "standard"}),
    )
    return client, bucket


def b2_source_key(path: str) -> str:
    for prefix in ("b2/", "r2/"):
        if path.startswith(prefix):
            path = path[len(prefix):]
            break
    if not path.startswith("videos/") or not path.lower().endswith(".mkv"):
        raise ValueError(f"Unsupported source path: {path!r}")
    return path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Convert, upload and update the catalogue. Without this flag, only list matching rows.",
    )
    args = parser.parse_args()

    rows = find_episodes()
    if not rows:
        print(f"No catalogue rows found for {TITLE_NAME!r}.")
        return 1

    print(f"Found {len(rows)} catalogue row(s) for {TITLE_NAME!r}:")
    for row in rows:
        print(f"  {episode_label(row)}: {row.get('video_path') or '(no video path)'}")
    if not args.apply:
        print("\nDry run only. Re-run with --apply to convert and upload MP4 files.")
        return 0

    client, bucket = make_b2_client()
    converted = 0
    skipped = 0
    failed = 0

    for row in rows:
        label = episode_label(row)
        full_path = row.get("video_path") or ""
        if full_path.lower().endswith(".mp4"):
            print(f"\nSkipping {label}: already MP4.")
            skipped += 1
            continue
        try:
            source_key = b2_source_key(full_path)
        except ValueError as exc:
            print(f"ERROR for {label}: {exc}", file=sys.stderr)
            failed += 1
            continue
        destination_key = str(Path(source_key).with_suffix(".mp4"))
        destination_path = f"b2/{destination_key}"
        print(f"\n=== {label}: {source_key} -> {destination_key} ===")

        try:
            with tempfile.TemporaryDirectory(prefix="lovan-mp4-") as workdir:
                source = Path(workdir) / Path(source_key).name
                output = Path(workdir) / Path(destination_key).name
                client.head_object(Bucket=bucket, Key=source_key)
                print("Downloading source MKV...")
                client.download_file(bucket, source_key, str(source))
                convert_to_mp4(source, output)
                output_size = output.stat().st_size

                print("Uploading MP4 to Backblaze...")
                client.upload_file(
                    str(output),
                    bucket,
                    destination_key,
                    ExtraArgs={
                        "ContentType": "video/mp4",
                        "CacheControl": "public, max-age=31536000, immutable",
                    },
                )
                uploaded = client.head_object(Bucket=bucket, Key=destination_key)
                if uploaded.get("ContentLength") != output_size:
                    raise RuntimeError("Uploaded MP4 size does not match the converted file.")

                # Preserve the original MKV. Switch the catalogue only now.
                updated = supabase_request(
                    "PATCH",
                    "/rest/v1/catalog_titles",
                    params={"id": f"eq.{row['id']}"},
                    payload={
                        "video_path": destination_path,
                        "video_bytes": output_size,
                        "stream_status": "self_hosted",
                    },
                )
                if not isinstance(updated, list) or len(updated) != 1:
                    raise RuntimeError(
                        "MP4 uploaded, but the catalogue update did not confirm exactly one row. "
                        f"Set {label} manually to {destination_path}."
                    )
                converted += 1
                print(f"Finished {label}. Original MKV retained.")
        except Exception as exc:
            failed += 1
            print(f"ERROR for {label}: {exc}", file=sys.stderr)
            print("Check this row before retrying; continuing with the other episodes.", file=sys.stderr)

    print(f"\nSummary: {converted} converted, {skipped} skipped, {failed} failed.")
    return 1 if failed or (converted == 0 and any(not str(r.get("video_path") or "").lower().endswith(".mp4") for r in rows)) else 0


if __name__ == "__main__":
    raise SystemExit(main())
