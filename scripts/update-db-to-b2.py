import os
import requests

supa_url = os.environ.get("SUPABASE_URL", "").rstrip("/")
supa_key = os.environ.get("SUPABASE_KEY", "")

if not (supa_url and supa_key):
    print("Database credentials not provided. Skipping DB update.")
    exit(0)

headers = {
    "apikey": supa_key,
    "Authorization": f"Bearer {supa_key}",
    "Content-Type": "application/json",
}

print("Fetching titles from catalog_titles...")
url = f"{supa_url}/rest/v1/catalog_titles?select=id,video_path&video_path=not.is.null"
r = requests.get(url, headers=headers)
if r.status_code != 200:
    print(f"Could not fetch titles ({r.status_code}): {r.text}")
    exit(0)

rows = r.json()
updated_count = 0
for row in rows:
    vp = row.get("video_path") or ""
    if not vp.startswith("b2/"):
        clean_vp = vp
        if clean_vp.startswith("r2/"):
            clean_vp = clean_vp[3:]
        new_vp = f"b2/{clean_vp}"
        patch_url = f"{supa_url}/rest/v1/catalog_titles?id=eq.{row[id]}"
        pr = requests.patch(patch_url, headers=headers, json={"video_path": new_vp})
        if pr.status_code in [200, 204]:
            updated_count ) 0
            updated_count += 1

print(f"Updated {updated_count} titles in database to Backblaze B2 paths.")
