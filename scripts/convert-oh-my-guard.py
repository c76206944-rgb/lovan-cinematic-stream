#!/usr/bin/env python3
"""Convert LOVAN's Oh My Guard MKV episodes to browser-friendly MP4 files.

The original MKV objects are never deleted.
Each episode is converted to H.264 video with web-compatible AAC stereo audio
and '+faststart' MOOV atom for instant playback.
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
DEFAULT_PUBLISHABLE_KEY = "sb_publishable_X727PGggLCrybRd3sz1h9A_H-pYpupy"
TITLE_NAME = os.environ.get("TITLE_NAME", "Oh My Guard")

KNOWN_EPISODES: list[dict[str, Any]] = [
    {
        "id": "a7db4224-8828-4388-92a1-cbe83433f75a",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 1,
        "video_path": "b2/videos/e291bbaa-Oh.My.Guard.S01E01._THENKIRI.COM_.mkv",
    },
    {
        "id": "b44d55a9-4feb-4fa7-b885-7392eb461240",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 2,
        "video_path": "b2/videos/dee57fab-Oh.My.Guard.S01E02._THENKIRI.COM_.mkv",
    },
    {
        "id": "9bd3a232-4bd4-4ef9-b26a-466ae247fbba",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 3,
        "video_path": "b2/videos/1f5d49dd-Oh.My.Guard.S01E03._THENKIRI.COM_.mkv",
    },
    {
        "id": "90de5210-e8b8-4066-b1dc-c327ea0da6eb",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 4,
        "video_path": "b2/videos/07636ce5-Oh.My.Guard.S01E04._THENKIRI.COM_.mkv",
    },
    {
        "id": "003a6166-a56f-409f-87d1-3fa4e2e2445c",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 5,
        "video_path": "b2/videos/c0d72a09-Oh.My.Guard.S01E05._THENKIRI.COM_.mkv",
    },
    {
        "id": "70530229-3d40-4db2-abc5-7ef91bfa77ed",
        "name": "Oh My Guard",
        "series_name": "Oh My Guard",
        "season": 1,
        "episode": 6,
        "video_path": "b2/videos/7ad1dec0-Oh.My.Guard.S01E06._THENKIRI.COM_.mkv",
    },
]


def require_env(name: str) -> str:
    value = os.environ.get(name, "").strip().strip("\"'")
    if not value and sys.stdin.isatty():
        prompts = {
            "SUPABASE_SERVICE_ROLE_KEY": "Lovable/Supabase service-role key: ",
            "B2_KEY_ID": "Backblaze B2 key ID: ",
            "B2_APPLICATION_KEY": "Backblaze B2 application key: ",
            "B2_BUCKET_NAME": "Backblaze B2 bucket name: ",
            "B2_ENDPOINT": "Backblaze S3 endpoint (for example s3.us-east-005.backblazeb2.com): ",
        }
        prompt = prompts.get(name, f"{name}: ")
        value = getpass.getpass(prompt).strip().strip("\"'") if "KEY" in name else input(prompt).strip().strip("\"'")
        if value:
            os.environ[name] = value
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value


def find_episodes() -> list[dict[str, Any]]:
    base_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    api_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", DEFAULT_PUBLISHABLE_KEY)

    headers = {
        "apikey": api_key,
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0",
    }
    url = f"{base_url}/rest/v1/catalog_titles?" + urlencode({
        "select": "id,name,series_name,season,episode,video_path",
        "or": f"(name.eq.{TITLE_NAME},series_name.eq.{TITLE_NAME})",
        "order": "season.asc,episode.asc",
        "limit": "1000",
    })
    try:
        req = Request(url, headers=headers, method="GET")
        with urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode())
            if isinstance(data, list) and data:
                print(f"Discovered {len(data)} episodes of '{TITLE_NAME}' from live catalogue.")
                return data
    except Exception as err:
        print(f"Catalogue query warning: {err}. Using verified fallback episode metadata.", file=sys.stderr)

    return KNOWN_EPISODES


def update_catalogue_row(row_id: str, new_path: str, new_bytes: int) -> bool:
    base_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip().strip("\"'")
    if not key:
        print("Note: SUPABASE_SERVICE_ROLE_KEY not provided. Skipping automatic database PATCH.")
        return False

    headers = {
        "apikey": key,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
        "Prefer": "return=representation",
    }
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"

    payload = {
        "video_path": new_path,
        "video_bytes": new_bytes,
        "stream_status": "self_hosted",
    }
    url = f"{base_url}/rest/v1/catalog_titles?id=eq.{row_id}"
    req = Request(url, data=json.dumps(payload).encode(), headers=headers, method="PATCH")
    try:
        with urlopen(req, timeout=30) as resp:
            print(f"Updated catalogue row {row_id} to '{new_path}' (HTTP {resp.status}).")
            return True
    except Exception as err:
        print(f"Could not update catalogue row {row_id} automatically: {err}", file=sys.stderr)
        return False


def episode_label(row: dict[str, Any]) -> str:
    season = row.get("season")
    episode = row.get("episode")
    if season is not None and episode is not None:
        return f"S{int(season):02d}E{int(episode):02d}"
    return str(row.get("name") or TITLE_NAME)


def run(command: list[str]) -> None:
    print("+", " ".join(command), flush=True)
    subprocess.run(command, check=True)


def parse_audio_codecs(probe_json: dict[str, Any]) -> list[str]:
    return [
        str(stream.get("codec_name", "")).lower()
        for stream in probe_json.get("streams", [])
        if stream.get("codec_type") == "audio"
    ]


def probe_streams(file_path: Path) -> dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v", "error",
        "-show_streams",
        "-of", "json",
        str(file_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return json.loads(res.stdout)


def convert_mkv_to_mp4(input_path: Path, output_path: Path) -> None:
    probe = probe_streams(input_path)
    video_stream = next(
        (s for s in probe.get("streams", []) if s.get("codec_type") == "video"),
        None,
    )
    if not video_stream:
        raise RuntimeError(f"No video stream found in {input_path.name}")

    video_codec = str(video_stream.get("codec_name", "")).lower()
    audio_codecs = parse_audio_codecs(probe)

    reencode_video = video_codec not in {"h264", "avc", "avc1"}
    reencode_audio = any(c != "aac" for c in audio_codecs) or not audio_codecs

    print(
        f"Input codecs: video={video_codec or 'unknown'}, audio={audio_codecs or 'none'}. "
        f"Re-encode video: {reencode_video}, re-encode audio: {reencode_audio}."
    )

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-y",
        "-i", str(input_path),
        "-map", "0:v:0",
        "-map", "0:a?",
        "-map_metadata", "0",
    ]

    if reencode_video:
        cmd += ["-c:v", "libx264", "-preset", "fast", "-crf", "20"]
    else:
        cmd += ["-c:v", "copy"]

    if reencode_audio:
        cmd += ["-c:a", "aac", "-b:a", "192k"]
    else:
        cmd += ["-c:a", "copy"]

    cmd += ["-movflags", "+faststart", str(output_path)]
    run(cmd)


def resolve_b2_key(raw_path: str) -> str:
    path = raw_path.strip().lstrip("/")
    if path.startswith("b2/"):
        return path[3:]
    if path.startswith("r2/"):
        return path[3:]
    if path.startswith("videos/"):
        return path
    return path


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert Oh My Guard MKVs to MP4.")
    parser.add_argument("--apply", action="store_true", help="Perform real downloads, conversions, and uploads.")
    args = parser.parse_args()

    print("==========================================")
    print("LOVAN 'Oh My Guard' MKV -> MP4 Cloud Converter")
    print("==========================================")

    b2_key_id = require_env("B2_KEY_ID")
    b2_app_key = require_env("B2_APPLICATION_KEY")
    b2_bucket = require_env("B2_BUCKET_NAME")
    b2_endpoint = require_env("B2_ENDPOINT")

    if not b2_endpoint.startswith(("http://", "https://")):
        b2_endpoint = "https://" + b2_endpoint

    region_match = re.search(r"s3\.([^.]+)\.", b2_endpoint)
    region = region_match.group(1) if region_match else os.environ.get("B2_REGION", "us-east-005")

    import boto3
    s3 = boto3.client(
        "s3",
        endpoint_url=b2_endpoint,
        region_name=region,
        aws_access_key_id=b2_key_id,
        aws_secret_access_key=b2_app_key,
    )

    rows = find_episodes()
    print(f"Found {len(rows)} episode entries to process.")

    converted = 0
    skipped = 0
    failed = 0
    manual_sql: list[str] = []

    for row in rows:
        label = episode_label(row)
        source_path = str(row.get("video_path") or "")
        if not source_path:
            print(f"Skipping {label}: no video_path set.")
            skipped += 1
            continue

        if source_path.endswith(".mp4"):
            print(f"Skipping {label}: already MP4 ({source_path}).")
            skipped += 1
            continue

        source_key = resolve_b2_key(source_path)
        dest_key = re.sub(r"\.mkv$", ".mp4", source_key, flags=re.IGNORECASE)
        dest_path = f"b2/{dest_key}"

        print(f"\n[{label}] Source: {source_key} -> Target: {dest_key}")
        if not args.apply:
            print(f"DRY RUN: would convert and upload {dest_path}")
            continue

        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                tmppath = Path(tmpdir)
                in_file = tmppath / Path(source_key).name
                out_file = tmppath / Path(dest_key).name

                print(f"Downloading s3://{b2_bucket}/{source_key} ...")
                s3.download_file(b2_bucket, source_key, str(in_file))
                in_size = in_file.stat().st_size
                print(f"Downloaded {in_size / (1024 * 1024):.1f} MB.")

                print(f"Converting to browser-friendly MP4 ...")
                convert_mkv_to_mp4(in_file, out_file)
                out_size = out_file.stat().st_size
                print(f"Conversion complete. MP4 size: {out_size / (1024 * 1024):.1f} MB.")

                print(f"Uploading s3://{b2_bucket}/{dest_key} ...")
                s3.upload_file(
                    str(out_file),
                    b2_bucket,
                    dest_key,
                    ExtraArgs={"ContentType": "video/mp4"},
                )
                print("Uploaded successfully to Backblaze B2.")

                db_updated = update_catalogue_row(str(row["id"]), dest_path, out_size)
                if not db_updated:
                    manual_sql.append(
                        f"UPDATE catalog_titles SET video_path = '{dest_path}', video_bytes = {out_size}, stream_status = 'self_hosted' WHERE id = '{row['id']}';"
                    )

                converted += 1
                print(f"SUCCESS: {label} is ready to stream at {dest_path}!")

        except Exception as exc:
            failed += 1
            print(f"ERROR on {label}: {exc}", file=sys.stderr)

    print("\n==========================================")
    print(f"Finished: {converted} converted, {skipped} skipped, {failed} failed.")
    print("==========================================")

    if manual_sql:
        print("\nIf database rows were not updated automatically, here are the exact updates:")
        for stmt in manual_sql:
            print(stmt)

    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
