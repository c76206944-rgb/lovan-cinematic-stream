import os
import sys
import boto3
import requests

supa_url = os.environ.get("SUPABASE_URL", "").rstrip("/")
supa_key = os.environ.get("SUPABASE_KEY", "")
b2_key = os.environ.get("B2_KEY_ID", "")
b2_secret = os.environ.get("B2_APP_KEY", "")
b2_bucket = os.environ.get("B2_BUCKET", "")
b2_endpoint = os.environ.get("B2_ENDPOINT", "").rstrip("/")

if not (supa_url and supa_key and b2_key and b2_secret and b2_bucket and b2_endpoint):
    print("Missing credentials for Lovable Storage migration. Skipping.")
    sys.exit(0)

if not b2_endpoint.startswith("http"):
    b2_endpoint = "https://" + b2_endpoint

s3 = boto3.client(
    "s3",
    endpoint_url=b2_endpoint,
    aws_access_key_id=b2_key,
    aws_secret_access_key=b2_secret,
)

headers = {
    "apikey": supa_key,
    "Authorization": f"Bearer {supa_key}",
}

print("Listing files in Lovable Storage media bucket under videos/...")
list_url = f"{supa_url}/storage/v1/object/list/media"
resp = requests.post(list_url, headers=headers, json={"prefix": "videos", "limit": 1000})
if resp.status_code != 200:
    print(f"Failed to list Lovable media bucket ({resp.status_code}): {resp.text}")
    sys.exit(0)

items = resp.json()
print(f"Found {len(items)} files in Lovable media storage.")

for item in items:
    name = item.get("name")
    if not name:
        continue
    file_path = f"videos/{name}"
    print(f"Migrating {file_path} to Backblaze B2...")
    dl_url = f"{supa_url}/storage/v1/object/authenticated/media/{file_path}"
    with requests.get(dl_url, headers=headers, stream=True) as r:
        if r.status_code == 200:
            s3.upload_fileobj(r.raw, b2_bucket, file_path)
            print(f"Successfully uploaded {file_path} to Backblaze B2!")
        else:
            print(f"Failed to download {file_path}: {r.status_code}")
