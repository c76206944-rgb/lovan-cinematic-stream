import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getValidSessionToken } from "@/lib/upload-queue";
import { getVideoStorage, startR2Upload, signR2Parts, completeR2Upload, abortR2Upload, verifyUploadedSize } from "@/lib/catalog.functions";
import { getSpiderAccess, getSpiderJobs, queueSpiderJob, queueSpiderUploadJob, retrySpiderJob, cancelSpiderJob, publishSpiderResult } from "@/lib/spider.functions";

export const Route = createFileRoute("/_authenticated/spider")({
  head: () => ({ meta: [{ title: "LOVAN Spider | Studio" }, { name: "robots", content: "noindex,nofollow,noarchive" }, { name: "googlebot", content: "noindex,nofollow,noarchive" }] }),
  component: SpiderPage,
});

type Job = { id:string; title_id:string; source_url:string|null; source_path:string|null; status:string; progress:number; total_bytes:number|null; processed_bytes:number; output_path:string|null; original_path:string|null; error_message:string|null; created_at:string; telegram_after_publish?:boolean };
const bytes = (n:number|null) => !n ? "—" : n > 1024**3 ? `${(n/1024**3).toFixed(2)} GB` : `${(n/1024**2).toFixed(1)} MB`;
const MiB=1024*1024;

function SpiderPage() {
  const accessFn=useServerFn(getSpiderAccess),jobsFn=useServerFn(getSpiderJobs),queueFn=useServerFn(queueSpiderJob),queueUploadFn=useServerFn(queueSpiderUploadJob),retryFn=useServerFn(retrySpiderJob),cancelFn=useServerFn(cancelSpiderJob),publishFn=useServerFn(publishSpiderResult);
  const storageFn=useServerFn(getVideoStorage),startFn=useServerFn(startR2Upload),signFn=useServerFn(signR2Parts),completeFn=useServerFn(completeR2Upload),abortFn=useServerFn(abortR2Upload),verifyFn=useServerFn(verifyUploadedSize);
  const [ready,setReady]=useState(false),[denied,setDenied]=useState(""),[jobs,setJobs]=useState<Job[]>([]),[titles,setTitles]=useState<{id:string;name:string}[]>([]);
  const [titleId,setTitleId]=useState(""),[sourceUrl,setSourceUrl]=useState(""),[file,setFile]=useState<File|null>(null),[convert,setConvert]=useState(true),[publish,setPublish]=useState(false),[telegram,setTelegram]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[uploadProgress,setUploadProgress]=useState(0);
  const [hosts,setHosts]=useState<string[]>([]),[configured,setConfigured]=useState(false);
  const [handoffUrls,setHandoffUrls]=useState<string[]>([]);
  async function refresh(){try{setJobs(await jobsFn({}));}catch(e){setDenied(e instanceof Error?e.message:"Access denied");}}
  useEffect(()=>{let alive=true;void(async()=>{try{const a=await accessFn({});if(!alive)return;setHosts(a.configuredHosts);setConfigured(a.conversionConfigured);const {data}=await (supabase as any).from("catalog_titles").select("id,name").eq("published",false).eq("archived",false).order("created_at",{ascending:false}).limit(200);setTitles(data??[]);await refresh();setReady(true);}catch(e){if(alive)setDenied(e instanceof Error?e.message:"Access denied");}})();const timer=setInterval(()=>{void refresh();},5000);return()=>{alive=false;clearInterval(timer)};},[]);
  useEffect(() => {
    const match = window.location.hash.match(/^#lovan-spider=([A-Za-z0-9_-]+)$/);
    const encodedPart = match?.[1];
    if (!encodedPart) return;
    try {
      const encoded = encodedPart.replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(decodeURIComponent(escape(atob(encoded)))) as { version?: number; urls?: unknown[] };
      if (payload.version !== 1 || !Array.isArray(payload.urls)) throw new Error("Unsupported extension handoff.");
      const rawUrls = payload.urls.filter((item): item is string => typeof item === "string");
      const safe: string[] = [...new Set(rawUrls)].filter((raw: string) => {
        try {
          const url = new URL(raw);
          return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.search && url.href.length <= 2048;
        } catch { return false; }
      }).slice(0, 10);
      setHandoffUrls(safe);
      setMessage(safe.length ? "Links received. Choose one to fill the source field; nothing has been queued." : "No safe direct media URLs were received.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not read extension handoff.");
    }
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  async function putPart(url:string,blob:Blob,onProgress:(n:number)=>void):Promise<string>{return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open("PUT",url);xhr.timeout=180000;xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded);};xhr.ontimeout=()=>reject(new Error("B2 upload timed out."));xhr.onerror=()=>reject(new Error("B2 upload network/CORS error. Ensure bucket CORS exposes ETag."));xhr.onload=()=>{const etag=xhr.getResponseHeader("ETag");if(xhr.status>=200&&xhr.status<300&&etag)resolve(etag);else reject(new Error(`B2 upload failed (${xhr.status}). Check bucket CORS exposes ETag.`));};xhr.send(blob);});}
  async function uploadDeviceFile(f:File){
    const storage=await storageFn({});
    if(!storage.r2||storage.prefix!=="b2")throw new Error("Device uploads require Backblaze B2 to be configured in LOVAN.");
    const safe=f.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-140)||"media.bin";
    const path=`b2/videos/spider-inbox/${crypto.randomUUID()}-${safe}`;
    const partSize=Math.max(8*MiB,Math.ceil(f.size/10000/MiB)*MiB);
    if(partSize>5*1024*MiB)throw new Error("File exceeds the supported multipart upload size.");
    const count=Math.ceil(f.size/partSize);let uploadId:string|undefined;let uploadedBytes=0;
    try{
      await getValidSessionToken();
      const started=await startFn({data:{path,contentType:f.type||"application/octet-stream"}});uploadId=started.uploadId;
      const parts:{partNumber:number;etag:string}[]=[];
      for(let first=1;first<=count;first+=20){
        const numbers=Array.from({length:Math.min(20,count-first+1)},(_,i)=>first+i);
        await getValidSessionToken();
        const signed=await signFn({data:{path,uploadId,partNumbers:numbers}});
        for(const item of signed.urls){
          const blob=f.slice((item.partNumber-1)*partSize,Math.min(item.partNumber*partSize,f.size));
          const etag=await putPart(item.url,blob,(sent)=>setUploadProgress(Math.min(99,Math.floor(((uploadedBytes+sent)/f.size)*100))));parts.push({partNumber:item.partNumber,etag});uploadedBytes+=blob.size;setUploadProgress(Math.min(99,Math.floor((uploadedBytes/f.size)*100)));
          setUploadProgress(Math.min(99,Math.floor((parts.reduce((sum,p)=>sum+Math.min(partSize,f.size-(p.partNumber-1)*partSize),0)/f.size)*100)));
        }
      }
      await completeFn({data:{path,uploadId,parts}});
      await verifyFn({data:{path,expectedBytes:f.size}});
      setUploadProgress(100);
      return path;
    }catch(e){if(uploadId)await abortFn({data:{path,uploadId}}).catch(()=>undefined);throw e;}
  }
  async function submit(){
    setBusy(true);setMessage("");setUploadProgress(0);
    try{
      if(file){
        setMessage("Uploading original file to private Backblaze storage…");
        const sourcePath=await uploadDeviceFile(file);
        await queueUploadFn({data:{titleId,sourcePath,convert,publish,telegram,authorised:true}});
        setFile(null);
        setMessage("Original uploaded and verified. Spider job queued.");
      }else{
        await queueFn({data:{titleId,sourceUrl,convert,publish,telegram,authorised:true}});
        setSourceUrl("");
        setMessage("Spider job queued.");
      }
      await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:"Could not queue Spider job");}
    finally{setBusy(false);}
  }
  if(denied)return <main className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-bold">LOVAN Spider</h1><p className="mt-4 text-sm text-destructive">{denied}</p></main>;
  if(!ready)return <main className="p-8 text-sm text-muted-foreground">Waking the Spider…</main>;
  return <main className="mx-auto max-w-6xl space-y-6 p-4 pb-16 md:p-8">
    <header className="flex flex-wrap items-center gap-4"><div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-primary/30 bg-primary/5"><svg viewBox="0 0 100 100" className="h-16 w-16" role="img" aria-label="Animated spider"><g stroke="currentColor" strokeWidth="4" fill="none" strokeLinecap="round" className="origin-center animate-pulse"><path d="M42 42 20 25 8 32 M40 50 15 50 7 62 M42 58 20 78 9 75 M58 42 80 25 92 32 M60 50 85 50 93 62 M58 58 80 78 91 75 M45 36 35 15 25 10 M55 36 65 15 75 10"/></g><ellipse cx="50" cy="52" rx="19" ry="22" fill="currentColor"/><circle cx="44" cy="47" r="4" fill="white"/><circle cx="56" cy="47" r="4" fill="white"/></svg></div><div><p className="text-xs font-semibold uppercase tracking-[.25em] text-primary">Studio tool · Stage 1</p><h1 className="text-3xl font-bold">LOVAN SPIDER</h1><p className="text-sm text-muted-foreground">Authorised media intake, conversion and draft preparation.</p></div><span className="ml-auto rounded-full border px-3 py-1 text-xs">Admin only</span></header>
    <section className="grid gap-3 md:grid-cols-3"><div className="rounded-xl border p-4"><p className="text-xs text-muted-foreground">Worker connection</p><p className="mt-1 font-semibold">{configured?"Configured":"Waiting for credentials"}</p></div><div className="rounded-xl border p-4"><p className="text-xs text-muted-foreground">Approved hosts</p><p className="mt-1 break-all text-sm">{hosts.join(", ")||"Configure approved HTTPS hosts"}</p></div><div className="rounded-xl border p-4"><p className="text-xs text-muted-foreground">Publishing policy</p><p className="mt-1 font-semibold">Save drafts first</p></div></section>
    {handoffUrls.length>0&&<section className="rounded-2xl border border-primary/30 bg-primary/5 p-4"><h2 className="font-semibold">Received from browser extension</h2><p className="mt-1 text-sm text-muted-foreground">Choose a link to pre-fill the existing form. Nothing is queued until you select a draft, confirm authorisation and submit.</p><div className="mt-3 space-y-2">{handoffUrls.map((url,index)=><div key={url} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-3"><span className="min-w-0 break-all text-xs">{url}</span><button type="button" className="shrink-0 rounded-md border px-3 py-2 text-xs" onClick={()=>{setFile(null);setSourceUrl(url);setMessage("Link filled in. Choose a draft and confirm authorisation before queuing.");}}>Use link {index+1}</button></div>)}</div></section>}
    <section className="rounded-2xl border p-4 md:p-6"><h2 className="text-xl font-semibold">Give the Spider a task</h2><p className="mt-1 text-sm text-muted-foreground">Choose either an allow-listed authorised HTTPS URL or a file from your device. DRM, paywalls and protected logins are not bypassed.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2"><label className="text-sm">Catalogue draft<select className="mt-1 w-full rounded-lg border bg-background p-3" value={titleId} onChange={e=>setTitleId(e.target.value)}><option value="">Select a draft title…</option>{titles.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label className="text-sm">Authorised direct media URL<input className="mt-1 w-full rounded-lg border bg-background p-3" type="url" placeholder="https://approved-host.example/video.mkv" value={sourceUrl} disabled={Boolean(file)} onChange={e=>{setSourceUrl(e.target.value);if(e.target.value)setFile(null);}}/></label></div>
      <label className="mt-4 block text-sm">Or choose a media file from this device<input className="mt-1 block w-full rounded-lg border bg-background p-3 text-sm" type="file" accept="video/*,.mkv,.avi,.mov,.webm,.ts,.mp4" disabled={Boolean(sourceUrl)} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
      {file&&<p className="mt-2 text-xs text-muted-foreground">Selected: {file.name} · {bytes(file.size)}</p>}
      {busy&&file&&<div className="mt-3"><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{width:`${uploadProgress}%`}}/></div><p className="mt-1 text-xs text-muted-foreground">Device upload: {uploadProgress}%</p></div>}
      <div className="mt-4 flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={convert} onChange={e=>setConvert(e.target.checked)}/> Convert to browser-ready MP4</label><label className="flex items-center gap-2"><input type="checkbox" checked={publish} onChange={e=>setPublish(e.target.checked)}/> Allow publish after verified checks</label><label className="flex items-center gap-2"><input type="checkbox" checked={telegram} onChange={e=>setTelegram(e.target.checked)}/> Telegram after publish</label></div>
      <label className="mt-4 flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" required id="spider-authorised"/> I confirm I own or am authorised to download and use this media, and the source permits direct downloading.</label>
      <button disabled={busy||!titleId||(!sourceUrl&&!file)} onClick={()=>{const el=document.getElementById("spider-authorised") as HTMLInputElement|null;if(!el?.checked){setMessage("Confirm media authorisation before queuing.");return}void submit()}} className="mt-4 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy?"Spider is working…":"Send Spider to work"}</button>{message&&<p className="mt-3 text-sm">{message}</p>}
    </section>
    <section className="rounded-2xl border p-4 md:p-6"><div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Spider activity</h2><button onClick={()=>void refresh()} className="text-sm underline">Refresh</button></div><div className="mt-4 space-y-3">{jobs.length===0?<p className="text-sm text-muted-foreground">No Spider jobs yet.</p>:jobs.map(job=><article key={job.id} className="rounded-xl border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{job.status.toUpperCase()}</span><span className="text-xs text-muted-foreground">{bytes(job.processed_bytes)} / {bytes(job.total_bytes)}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{width:`${job.progress}%`}}/></div><p className="mt-2 break-all text-xs text-muted-foreground">{job.progress}% · {job.error_message||job.output_path||job.original_path||job.source_url||job.source_path}</p><div className="mt-3 flex flex-wrap gap-3 text-xs">{job.status==="failed"&&<button className="underline" onClick={()=>void retryFn({data:{jobId:job.id}}).then(refresh).catch(e=>setMessage(String(e)))}>Retry</button>}{["queued","running","uploading","converting"].includes(job.status)&&<button className="underline" onClick={()=>void cancelFn({data:{jobId:job.id}}).then(refresh)}>Cancel</button>}{job.status==="done"&&<button className="underline" onClick={()=>void publishFn({data:{jobId:job.id,telegram:Boolean(job.telegram_after_publish)}}).then(refresh).catch(e=>setMessage(String(e)))}>Publish verified MP4</button>}{job.status==="published"&&<a className="underline" href={`https://wa.me/?text=${encodeURIComponent("Watch on LOVAN: https://lovan.site/title/"+job.title_id)}`} target="_blank" rel="noopener noreferrer">Share to WhatsApp</a>}</div></article>)}</div></section>
    <p className="text-xs text-muted-foreground">Stage 1 + Stage 2 browser handoff. The extension scans only the active tab when requested; no background crawling is performed. Original uploads are retained privately in Backblaze B2; catalogue publishing remains approval-controlled.</p>
  </main>;
}
