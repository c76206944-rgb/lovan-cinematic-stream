#!/usr/bin/env python3
"""Bounded private B2 conversion worker. No catalogue writes or source deletion.

Queue and per-file results survive sandbox resets in a private B2 JSON checkpoint.
Run one worker only. Resume with --run; initialize once with --inventory FILE.
Requires boto3, ffmpeg, ffprobe and the existing B2 environment variables.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

CHECKPOINT = 'conversion-jobs/all-mkv-v1.json'
SETTINGS = 'h264-yuv420p-aac-faststart-v1'


def destination(key):
    if not key.startswith('videos/') or not key.lower().endswith('.mkv'):
        raise ValueError('Expected a private videos/ MKV key')
    return key[:-4] + '.h264.mp4'


def pending(items):
    return [x for x in items if x['status'] != 'verified' and x.get('attempts', 0) < 3]


def priority(item):
    key = item['key'].lower()
    return (0 if item.get('existing') else 1 if 'alchemy' in key else 2, key)


def probe(path, deadline):
    result = subprocess.run(['ffprobe', '-v', 'error', '-show_streams',
                             '-show_format', '-of', 'json', str(path)],
                            capture_output=True, text=True, check=True,
                            timeout=max(1, deadline - time.monotonic()))
    return json.loads(result.stdout)


def validate(info, source):
    videos = [s for s in info['streams'] if s['codec_type'] == 'video']
    audio = [s for s in info['streams'] if s['codec_type'] == 'audio']
    source_audio = [s for s in source['streams'] if s['codec_type'] == 'audio']
    if len(videos) != 1 or videos[0].get('codec_name') != 'h264' or videos[0].get('pix_fmt') != 'yuv420p':
        raise ValueError('Video is not phone-friendly H.264')
    if source_audio and not audio:
        raise ValueError('Source audio missing from conversion')
    if any(s.get('codec_name') != 'aac' for s in audio):
        raise ValueError('Audio is not AAC')
    length = float(info['format']['duration'])
    if abs(length - float(source['format']['duration'])) > 1:
        raise ValueError('Duration changed')
    if audio and abs(float(audio[0].get('start_time', 0)) - float(videos[0].get('start_time', 0))) > .25:
        raise ValueError('Audio/video start times differ')
    return length


def faststart(path):
    with open(path, 'rb') as f:
        size = path.stat().st_size
        while f.tell() < size:
            header = f.read(8)
            if len(header) != 8:
                break
            length = int.from_bytes(header[:4], 'big')
            atom = header[4:]
            header_size = 8
            if length == 1:
                length = int.from_bytes(f.read(8), 'big')
                header_size = 16
            if atom == b'moov':
                return True
            if atom == b'mdat' or length < header_size:
                return False
            f.seek(length - header_size, 1)
    return False


def verify(path, source, deadline):
    info = probe(path, deadline)
    length = validate(info, source)
    if not faststart(path):
        raise ValueError('MP4 moov is not before media')
    for position in (0, length / 2, max(0, length - 3)):
        subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-threads', '2',
                        '-ss', str(position), '-i', str(path), '-t', '2',
                        '-map', '0:v:0', '-map', '0:a?', '-f', 'null', '-'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       timeout=max(1, deadline - time.monotonic()))
    return length


def client():
    import boto3
    from botocore.config import Config
    endpoint = os.environ['B2_ENDPOINT'].strip().strip('\"\'')
    if not endpoint.startswith('https://'):
        endpoint = 'https://' + endpoint
    match = re.search(r's3\.([^.]+)\.', endpoint)
    if not match:
        raise ValueError('Invalid B2 endpoint')
    return boto3.client('s3', endpoint_url=endpoint, region_name=match.group(1),
                        aws_access_key_id=os.environ['B2_KEY_ID'],
                        aws_secret_access_key=os.environ['B2_APPLICATION_KEY'],
                        config=Config(connect_timeout=15, read_timeout=60,
                                      retries={'max_attempts': 3})), os.environ.get('B2_BUCKET_NAME') or os.environ['B2_BUCKET']


def counts(state):
    items = state['items']
    return {'total': len(items), 'verified': sum(x['status'] == 'verified' for x in items),
            'failed': sum(x['status'] == 'failed' for x in items),
            'pending': sum(x['status'] not in ('verified', 'failed') for x in items)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inventory', type=Path)
    parser.add_argument('--run', action='store_true')
    parser.add_argument('--seconds', type=int, default=3200)
    parser.add_argument('--work-dir', type=Path, default=Path('/tmp/all-mkv-conversion'))
    args = parser.parse_args()
    args.work_dir.mkdir(parents=True, exist_ok=True)
    import fcntl
    lock = open(args.work_dir / 'worker.lock', 'w')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    s3, bucket = client()
    from botocore.exceptions import ClientError
    try:
        state = json.loads(s3.get_object(Bucket=bucket, Key=CHECKPOINT)['Body'].read())
    except ClientError as error:
        if error.response['Error']['Code'] not in ('NoSuchKey', '404'):
            raise
        if not args.inventory:
            raise RuntimeError('Initialize with --inventory first') from None
        items = json.loads(args.inventory.read_text())
        keys = set()
        for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix='videos/'):
            keys.update(x['Key'] for x in page.get('Contents', []))
        for item in items:
            item['destination'] = destination(item['key'])
            item['existing'] = item['destination'] in keys
        state = {'version': 1, 'settings': SETTINGS, 'items': sorted(items, key=priority)}
    if state['settings'] != SETTINGS:
        raise ValueError('Queue uses different conversion settings')

    def save():
        state['summary'] = counts(state)
        state['updated_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        data = json.dumps(state).encode()
        s3.put_object(Bucket=bucket, Key=CHECKPOINT, Body=data, ContentType='application/json')
        (args.work_dir / 'state.json').write_bytes(data)

    save()
    print('QUEUE', json.dumps(counts(state)), flush=True)
    if not args.run:
        return
    deadline = time.monotonic() + min(args.seconds, 3300)
    for item in pending(state['items']):
        if deadline - time.monotonic() < 150:
            break
        if shutil.disk_usage(args.work_dir).free < max(item['bytes'] * 8, 2_000_000_000):
            print('PAUSED: insufficient temporary disk space', flush=True)
            break
        item['status'] = 'processing'
        item['attempts'] += 1
        save()
        print('PROCESSING', item['key'], flush=True)
        try:
            with tempfile.TemporaryDirectory(dir=args.work_dir) as temp:
                source = Path(temp) / 'source.mkv'
                output = Path(temp) / 'output.mp4'
                original = s3.head_object(Bucket=bucket, Key=item['key'])
                if original['ETag'] != item['etag'] or original['ContentLength'] != item['bytes']:
                    raise ValueError('Source changed since queue creation')
                s3.download_file(bucket, item['key'], str(source))
                source_info = probe(source, deadline)
                try:
                    head = s3.head_object(Bucket=bucket, Key=item['destination'])
                    existing = True
                except ClientError as error:
                    if error.response['Error']['Code'] not in ('NoSuchKey', '404'):
                        raise
                    existing = False
                if existing:
                    s3.download_file(bucket, item['destination'], str(output))
                else:
                    print('ENCODING', item['key'], flush=True)
                    with open(Path(temp) / 'ffmpeg.log', 'w') as log:
                        subprocess.run(['ffmpeg', '-v', 'warning', '-nostdin', '-y',
                                        '-threads', '2', '-i', str(source), '-map', '0:v:0',
                                        '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast',
                                        '-crf', '22', '-pix_fmt', 'yuv420p', '-threads', '2',
                                        '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
                                        '-movflags', '+faststart', str(output)],
                                       check=True, stdout=log, stderr=log,
                                       timeout=max(1, deadline - time.monotonic() - 90))
                duration = verify(output, source_info, deadline)
                if not existing:
                    # Never replace another conversion, including one uploaded since the HEAD.
                    try:
                        s3.head_object(Bucket=bucket, Key=item['destination'])
                    except ClientError as error:
                        if error.response['Error']['Code'] not in ('NoSuchKey', '404'):
                            raise
                    else:
                        raise ValueError('Destination appeared during conversion; refusing overwrite')
                    s3.upload_file(str(output), bucket, item['destination'],
                                   ExtraArgs={'ContentType': 'video/mp4', 'Metadata': {
                                       'source-etag': item['etag'].strip('"'), 'verified-settings': SETTINGS}})
                head = s3.head_object(Bucket=bucket, Key=item['destination'])
                if head['ContentLength'] != output.stat().st_size or head.get('ContentType') != 'video/mp4':
                    raise ValueError('Uploaded MP4 size or content type mismatch')
                response = s3.get_object(Bucket=bucket, Key=item['destination'], Range='bytes=0-65535')
                response['Body'].read()
                response['Body'].close()
                if response['ResponseMetadata']['HTTPStatusCode'] != 206:
                    raise ValueError('Private storage does not support ranged playback')
                item.update(status='verified', output_bytes=output.stat().st_size,
                            duration=duration, reused=existing)
                print('VERIFIED', item['key'], flush=True)
        except subprocess.TimeoutExpired:
            item['status'] = 'pending'
            item['attempts'] -= 1
            save()
            print('PAUSED: run time limit; unfinished file will resume', flush=True)
            break
        except Exception as error:
            item['status'] = 'failed'
            # Avoid persisting credentials or signed URLs from SDK exceptions.
            item['error_type'] = type(error).__name__
            print('FAILED', item['key'], type(error).__name__, flush=True)
        save()
    save()
    print('RESULT', json.dumps(counts(state)), flush=True)


if __name__ == '__main__':
    main()