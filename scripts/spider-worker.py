#!/usr/bin/env python3
"""LOVAN Spider: allow-listed HTTPS media intake and verified MP4 conversion."""
import argparse, ipaddress, json, os, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlparse, unquote
import requests
import boto3
from botocore.config import Config

def safe_url(value, allowed=None, resolver=None):
    u=urlparse(value)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.port not in (None,443):
        raise ValueError("Only HTTPS URLs on approved hosts are accepted")
    hosts=set(allowed if allowed is not None else (x.strip().lower() for x in os.environ.get("SPIDER_ALLOWED_HOSTS","").split(",") if x.strip()))
    endpoint=urlparse("https://"+os.environ.get("B2_ENDPOINT","")).hostname
    if endpoint: hosts.add(endpoint.lower())
    host=u.hostname.lower().rstrip(".")
    if host not in hosts: raise ValueError("Host is not allow-listed")
    lookup=resolver or socket.getaddrinfo
    for item in lookup(host,443,type=socket.SOCK_STREAM):
        ip=ipaddress.ip_address(item[4][0])
        if not ip.is_global: raise ValueError("Non-public destination rejected")
    return u

def run(cmd):
    subprocess.run(cmd,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)

def update_job(base, headers, job_id, **fields):
    fields["updated_at"]=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())
    r=requests.patch(base,headers={**headers,"Prefer":"return=minimal"},params={"id":"eq."+job_id},json=fields,timeout=30)
    r.raise_for_status()

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--job-id",required=True); p.add_argument("--title-id",required=True); p.add_argument("--preflight",action="store_true")
    a=p.parse_args()
    required=["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","B2_KEY_ID","B2_APPLICATION_KEY","B2_BUCKET_NAME","B2_ENDPOINT"]
    missing=[x for x in required if not os.environ.get(x)]
    if missing: raise RuntimeError("Missing worker configuration: "+", ".join(missing))
    headers={"apikey":os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Authorization":"Bearer "+os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Content-Type":"application/json"}
    base=os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/spider_jobs"
    r=requests.get(base,headers=headers,params={"id":"eq."+a.job_id,"select":"*"},timeout=30); r.raise_for_status()
    rows=r.json()
    if not rows: raise RuntimeError("Spider job not found")
    job=rows[0]; safe_url(job["source_url"])
    if job.get("title_id")!=a.title_id: raise RuntimeError("Job/title mismatch")
    if a.preflight:
        print("Preflight passed: credentials, job and source host."); return
    s3=boto3.client("s3",endpoint_url="https://"+os.environ["B2_ENDPOINT"],aws_access_key_id=os.environ["B2_KEY_ID"],aws_secret_access_key=os.environ["B2_APPLICATION_KEY"],config=Config(signature_version="s3v4"))
    try:
        with tempfile.TemporaryDirectory() as td:
            src=Path(td)/"source.media"; out=Path(td)/"browser.mp4"
            update_job(base,headers,a.job_id,status="running",progress=1,error_message=None)
            with requests.get(job["source_url"],stream=True,timeout=(20,120),allow_redirects=False) as res:
                if res.is_redirect: raise RuntimeError("Redirects are disabled; use the final allow-listed URL.")
                res.raise_for_status()
                total=int(res.headers.get("content-length") or 0); done=0
                with src.open("wb") as f:
                    for chunk in res.iter_content(1024*1024):
                        if chunk:
                            f.write(chunk); done+=len(chunk)
                            update_job(base,headers,a.job_id,status="running",processed_bytes=done,total_bytes=total,progress=min(35,int(done*35/total)) if total else 10)
            # Preserve the exact original object before conversion; never overwrite it.\n            suffix=Path(unquote(urlparse(job["source_url"]).path)).suffix.lower()\n            if suffix not in {".mkv",".avi",".mov",".webm",".mp4",".m4v",".ts",".mpeg",".mpg"}: suffix=".media"\n            original_key="videos/"+a.title_id+"/spider-"+a.job_id+"-original"+suffix\n            s3.upload_file(str(src),os.environ["B2_BUCKET_NAME"],original_key)\n            update_job(base,headers,a.job_id,original_path="b2/"+original_key)\n            run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(src)])
            run(["ffmpeg","-v","error","-i",str(src),"-f","null","-"])
            update_job(base,headers,a.job_id,status="converting",progress=40)
            run(["ffmpeg","-y","-i",str(src),"-map","0:v:0","-map","0:a?","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","192k","-movflags","+faststart",str(out)])
            probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(out)],text=True))
            video=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="video"),None)
            audio=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="audio"),None)
            if not video or video.get("codec_name")!="h264" or (audio and audio.get("codec_name")!="aac"): raise RuntimeError("MP4 codec verification failed")
            run(["ffmpeg","-v","error","-i",str(out),"-f","null","-"])
            # Verify the moov atom is present and precedes mdat for faststart playback.
            with out.open("rb") as f: head=f.read(min(out.stat().st_size,8*1024*1024))
            if b"moov" not in head or b"mdat" not in head or head.find(b"moov")>head.find(b"mdat"): raise RuntimeError("MP4 faststart verification failed")
            key="videos/"+a.title_id+"/spider-"+a.job_id+".mp4"
            update_job(base,headers,a.job_id,status="uploading",progress=85)
            s3.upload_file(str(out),os.environ["B2_BUCKET_NAME"],key,ExtraArgs={"ContentType":"video/mp4"})
            output="b2/"+key
            update_job(base,headers,a.job_id,status="done",progress=100,output_path=output,checks_passed=True,error_message=None)
            if job.get("publish_after_check") is True and not job.get("telegram_after_publish"):
                cat=os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/catalog_titles"
                patch=requests.patch(cat,headers=headers,params={"id":"eq."+a.title_id},json={"video_path":output,"published":True,"stream_status":"self_hosted"},timeout=30)
                patch.raise_for_status()
                update_job(base,headers,a.job_id,status="published")
    except Exception as exc:
        update_job(base,headers,a.job_id,status="failed",error_message=str(exc)[:1000])
        raise

if __name__=="__main__":
    main()
