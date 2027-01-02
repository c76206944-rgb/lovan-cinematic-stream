#!/usr/bin/env python3
"""LOVAN Spider worker. Downloads only allow-listed HTTPS URLs and preserves source files."""
import argparse, ipaddress, json, os, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlparse
import requests
import boto3
from botocore.config import Config

def safe_url(value):
    u=urlparse(value)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.port not in (None,443): raise ValueError("Only HTTPS URLs on approved hosts are accepted")
    allowed={x.strip().lower() for x in os.environ.get("SPIDER_ALLOWED_HOSTS","").split(",") if x.strip()}
    endpoint=urlparse("https://"+os.environ.get("B2_ENDPOINT","")).hostname
    if endpoint: allowed.add(endpoint.lower())
    if u.hostname.lower() not in allowed: raise ValueError("Host is not allow-listed")
    for item in socket.getaddrinfo(u.hostname,443,type=socket.SOCK_STREAM):
        ip=ipaddress.ip_address(item[4][0])
        if not ip.is_global: raise ValueError("Non-public destination rejected")
    return u

def run(cmd):
    subprocess.run(cmd,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)

def main():
    p=argparse.ArgumentParser(); p.add_argument("--job-id",required=True); p.add_argument("--title-id",required=True); p.add_argument("--preflight",action="store_true"); a=p.parse_args()
    required=["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","B2_KEY_ID","B2_APPLICATION_KEY","B2_BUCKET_NAME","B2_ENDPOINT"]
    missing=[x for x in required if not os.environ.get(x)]
    if missing: raise RuntimeError("Missing worker configuration: "+", ".join(missing))
    headers={"apikey":os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Authorization":"Bearer "+os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Content-Type":"application/json"}
    base=os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/spider_jobs"
    r=requests.get(base,headers=headers,params={"id":"eq."+a.job_id,"select":"*"},timeout=30); r.raise_for_status(); rows=r.json()
    if not rows: raise RuntimeError("Spider job not found")
    job=rows[0]; url=safe_url(job["source_url"])
    if a.preflight: print("Preflight passed: credentials, job and source host."); return
    def update(**fields):
        fields["updated_at"]=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())
        x=requests.patch(base,headers={**headers,"Prefer":"return=minimal"},params={"id":"eq."+a.job_id},json=fields,timeout=30); x.raise_for_status()
    s3=boto3.client("s3",endpoint_url="https://"+os.environ["B2_ENDPOINT"],aws_access_key_id=os.environ["B2_KEY_ID"],aws_secret_access_key=os.environ["B2_APPLICATION_KEY"],config=Config(signature_version="s3v4"))
    with tempfile.TemporaryDirectory() as td:
        src=Path(td)/"source"; out=Path(td)/"browser.mp4"
        update(status="running",progress=1,error_message=None)
        with requests.get(url.geturl(),stream=True,timeout=(20,120),allow_redirects=False) as res:
            res.raise_for_status()
            if res.is_redirect: raise RuntimeError("Redirects are disabled for source safety; use the final allow-listed URL.")
            total=int(res.headers.get("content-length") or 0); done=0
            with src.open("wb") as f:
                for chunk in res.iter_content(1024*1024):
                    if chunk:
                        f.write(chunk); done+=len(chunk)
                        update(status="running",processed_bytes=done,total_bytes=total,progress=min(40,int(done*40/total)) if total else 10)
        run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(src)])
        run(["ffmpeg","-v","error","-i",str(src),"-f","null","-"])
        update(status="converting",progress=45)
        run(["ffmpeg","-y","-i",str(src),"-map","0:v:0","-map","0:a?","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","192k","-movflags","+faststart",str(out)])
        probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(out)],text=True))
        video=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="video"),None)
        audio=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="audio"),None)
        if not video or video.get("codec_name")!="h264" or not audio or audio.get("codec_name")!="aac": raise RuntimeError("MP4 codec verification failed")
        run(["ffmpeg","-v","error","-i",str(out),"-f","null","-"])
        fast=subprocess.check_output(["ffprobe","-v","trace","-i",str(out)],stderr=subprocess.STDOUT,text=True,errors="ignore")
        if "moov" not in fast: raise RuntimeError("Could not verify MP4 metadata atom")
        key="videos/"+a.title_id+"/spider-"+a.job_id+".mp4"
        update(status="uploading",progress=85)
        s3.upload_file(str(out),os.environ["B2_BUCKET_NAME"],key,ExtraArgs={"ContentType":"video/mp4"})
        output="b2/"+key
        update(status="done",progress=100,output_path=output,checks_passed=True,error_message=None)
        if job.get("publish_after_check"):
            patch=requests.patch(os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/catalog_titles",headers=headers,params={"id":"eq."+a.title_id},json={"video_path":output,"published":True,"stream_status":"self_hosted"},timeout=30); patch.raise_for_status()
            update(status="published")
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print("Spider worker failed:",str(exc))
        raise
