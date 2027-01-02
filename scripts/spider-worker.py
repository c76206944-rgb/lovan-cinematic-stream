#!/usr/bin/env python3
"""LOVAN Spider: allow-listed HTTPS intake or B2-uploaded media, verified MP4 conversion."""
import argparse, ipaddress, json, os, re, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import urlparse, unquote
import requests
import boto3
from botocore.config import Config

def normalize_b2_endpoint(value):
    endpoint=(value or "").strip().strip("\"'")
    if not endpoint:
        raise ValueError("B2_ENDPOINT is empty")
    if not endpoint.startswith(("http://","https://")):
        endpoint="https://"+endpoint
    u=urlparse(endpoint)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.port not in (None,443) or u.path not in ("","/") or u.query or u.fragment:
        raise ValueError("B2_ENDPOINT must be an HTTPS S3 endpoint URL")
    return "https://"+u.hostname.lower()

def b2_region(endpoint):
    match=re.search(r"s3\.([^.]+)\.", endpoint)
    return match.group(1) if match else "us-east-005"

def safe_url(value, allowed=None, resolver=None):
    u=urlparse(value)
    if u.scheme!="https" or not u.hostname or u.username or u.password or u.port not in (None,443):
        raise ValueError("Only HTTPS URLs on approved hosts are accepted")
    hosts=set(allowed if allowed is not None else (x.strip().lower() for x in os.environ.get("SPIDER_ALLOWED_HOSTS","").split(",") if x.strip()))
    endpoint_value=os.environ.get("B2_ENDPOINT","").strip()
    if endpoint_value:
        endpoint=urlparse(normalize_b2_endpoint(endpoint_value)).hostname
        if endpoint: hosts.add(endpoint.lower())
    host=u.hostname.lower().rstrip(".")
    if host not in hosts: raise ValueError("Host is not allow-listed")
    lookup=resolver or socket.getaddrinfo
    for item in lookup(host,443,type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(item[4][0]).is_global: raise ValueError("Non-public destination rejected")
    return u

def run(cmd):
    subprocess.run(cmd,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)

class JobCancelled(Exception):
    pass

def update_job(base, headers, job_id, **fields):
    state=requests.get(base,headers=headers,params={"id":"eq."+job_id,"select":"status"},timeout=30)
    state.raise_for_status()
    rows=state.json()
    if rows and rows[0].get("status")=="cancelled": raise JobCancelled("Cancelled by Studio admin")
    fields["updated_at"]=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())
    r=requests.patch(base,headers={**headers,"Prefer":"return=minimal"},params={"id":"eq."+job_id},json=fields,timeout=30)
    r.raise_for_status()

def main():
    p=argparse.ArgumentParser(); p.add_argument("--job-id",required=True); p.add_argument("--title-id",required=True); p.add_argument("--preflight",action="store_true"); a=p.parse_args()
    required=["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","B2_KEY_ID","B2_APPLICATION_KEY","B2_BUCKET_NAME","B2_ENDPOINT"]
    missing=[x for x in required if not os.environ.get(x)]
    if missing: raise RuntimeError("Missing worker configuration: "+", ".join(missing))
    headers={"apikey":os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Authorization":"Bearer "+os.environ["SUPABASE_SERVICE_ROLE_KEY"],"Content-Type":"application/json"}
    base=os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/spider_jobs"
    r=requests.get(base,headers=headers,params={"id":"eq."+a.job_id,"select":"*"},timeout=30); r.raise_for_status(); rows=r.json()
    if not rows: raise RuntimeError("Spider job not found")
    job=rows[0]
    if job.get("title_id")!=a.title_id: raise RuntimeError("Job/title mismatch")
    source_path=job.get("source_path")
    if source_path and not (source_path.startswith("b2/videos/spider-inbox/") and ".." not in source_path and len(source_path)<240):
        raise RuntimeError("Invalid B2 source object path")
    if not source_path:
        if not job.get("source_url"): raise RuntimeError("Spider job has no source")
        safe_url(job["source_url"])
    if a.preflight: print("Preflight passed: credentials, job and source policy."); return
    endpoint=normalize_b2_endpoint(os.environ["B2_ENDPOINT"])
    s3=boto3.client("s3",endpoint_url=endpoint,region_name=b2_region(endpoint),aws_access_key_id=os.environ["B2_KEY_ID"],aws_secret_access_key=os.environ["B2_APPLICATION_KEY"],config=Config(signature_version="s3v4"))
    try:
        with tempfile.TemporaryDirectory() as td:
            src=Path(td)/"source.media"; out=Path(td)/"browser.mp4"
            update_job(base,headers,a.job_id,status="running",progress=1,error_message=None)
            if source_path:
                key=source_path.removeprefix("b2/")
                meta=s3.head_object(Bucket=os.environ["B2_BUCKET_NAME"],Key=key); total=int(meta.get("ContentLength",0))
                done=[0]
                def callback(n):
                    done[0]+=n
                    update_job(base,headers,a.job_id,status="running",total_bytes=total,processed_bytes=done[0],progress=min(35,int(done[0]*35/total)) if total else 10)
                s3.download_file(os.environ["B2_BUCKET_NAME"],key,str(src),Callback=callback)
                original_path=source_path
            else:
                with requests.get(job["source_url"],stream=True,timeout=(20,120),allow_redirects=False) as res:
                    if res.is_redirect: raise RuntimeError("Redirects are disabled; use the final allow-listed URL.")
                    res.raise_for_status(); total=int(res.headers.get("content-length") or 0); done=0
                    with src.open("wb") as f:
                        for chunk in res.iter_content(1024*1024):
                            if chunk:
                                f.write(chunk); done+=len(chunk)
                                update_job(base,headers,a.job_id,status="running",processed_bytes=done,total_bytes=total,progress=min(35,int(done*35/total)) if total else 10)
                suffix=Path(unquote(urlparse(job["source_url"]).path)).suffix.lower()
                if suffix not in {".mkv",".avi",".mov",".webm",".mp4",".m4v",".ts",".mpeg",".mpg"}: suffix=".media"
                original_key="videos/"+a.title_id+"/spider-"+a.job_id+"-original"+suffix
                s3.upload_file(str(src),os.environ["B2_BUCKET_NAME"],original_key)
                original_path="b2/"+original_key
            update_job(base,headers,a.job_id,original_path=original_path)
            run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(src)])
            run(["ffmpeg","-v","error","-i",str(src),"-f","null","-"])
            if job.get("convert") is False:
                update_job(base,headers,a.job_id,status="done",progress=100,original_path=original_path,checks_passed=False,error_message="Original retained; conversion was not requested.")
                return
            run(["ffmpeg","-v","error","-i",str(src),"-f","null","-"])
            update_job(base,headers,a.job_id,status="converting",progress=40)
            run(["ffmpeg","-y","-i",str(src),"-map","0:v:0","-map","0:a?","-c:v","libx264","-preset","veryfast","-crf","21","-c:a","aac","-b:a","192k","-movflags","+faststart",str(out)])
            probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(out)],text=True))
            video=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="video"),None)
            audio=next((x for x in probe.get("streams",[]) if x.get("codec_type")=="audio"),None)
            if not video or video.get("codec_name")!="h264" or (audio and audio.get("codec_name")!="aac"): raise RuntimeError("MP4 codec verification failed")
            run(["ffmpeg","-v","error","-i",str(out),"-f","null","-"])
            with out.open("rb") as f: head=f.read(min(out.stat().st_size,8*1024*1024))
            if b"moov" not in head or b"mdat" not in head or head.find(b"moov")>head.find(b"mdat"): raise RuntimeError("MP4 faststart verification failed")
            key="videos/"+a.title_id+"/spider-"+a.job_id+".mp4"
            update_job(base,headers,a.job_id,status="uploading",progress=85)
            s3.upload_file(str(out),os.environ["B2_BUCKET_NAME"],key,ExtraArgs={"ContentType":"video/mp4"})
            output="b2/"+key
            update_job(base,headers,a.job_id,status="done",progress=100,output_path=output,original_path=original_path,checks_passed=True,error_message=None)
            if job.get("publish_after_check") is True and not job.get("telegram_after_publish"):
                cat=os.environ["SUPABASE_URL"].rstrip("/")+"/rest/v1/catalog_titles"
                patch=requests.patch(cat,headers=headers,params={"id":"eq."+a.title_id},json={"video_path":output,"published":True,"stream_status":"self_hosted"},timeout=30); patch.raise_for_status()
                update_job(base,headers,a.job_id,status="published")
    except JobCancelled as exc:
        print(str(exc))
        return
    except Exception as exc:
        update_job(base,headers,a.job_id,status="failed",error_message=str(exc)[:1000])
        raise

if __name__=="__main__": main()
