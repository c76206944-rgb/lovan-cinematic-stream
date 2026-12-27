import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Play, ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/lib/use-account";
import { Player } from "@/components/site/Player";
import { getUgandaTranslatedMovies, getUgandaTranslatedTitle, getUgandaTranslatedPlayback, getUgandaTranslatedArtwork } from "@/lib/yocinema.functions";

type Movie = { id:string; title:string; description:string; cover:string; vj:string; type:string; year:string };
type Detail = Movie & { episodes:{season:number;episode:number;title:string}[] };
function Artwork({cover,title}:{cover:string;title:string}) {
  const load = useServerFn(getUgandaTranslatedArtwork);
  const [src,setSrc] = useState("");
  useEffect(()=>{let active=true;setSrc("");if(cover)void (async()=>{try{const {data}=await supabase.auth.getSession();if(!data.session?.access_token)return;const r=await load({data:{accessToken:data.session.access_token,cover}});if(active)setSrc(r.src);}catch{}})();return()=>{active=false};},[cover,load]);
  return src ? <img src={src} alt={title} loading="lazy" className="aspect-[2/3] w-full rounded object-cover"/> : <div className="aspect-[2/3] w-full rounded bg-muted"/>;
}
export function UgandaTranslatedRail() {
  const account = useAccount();
  const list = useServerFn(getUgandaTranslatedMovies);
  const detail = useServerFn(getUgandaTranslatedTitle);
  const playback = useServerFn(getUgandaTranslatedPlayback);
  const [movies,setMovies] = useState<Movie[]>([]);
  const [selected,setSelected] = useState<Detail|null>(null);
  const [video,setVideo] = useState<string|null>(null);
  const [currentEpisode,setCurrentEpisode] = useState<{season:number;episode:number}|null>(null);
  const [startAt,setStartAt] = useState(0);
  const [message,setMessage] = useState("");
  const [loading,setLoading] = useState(false);
  const token = async () => { const {data} = await supabase.auth.getSession(); if(!data.session?.access_token) throw new Error("Sign in to continue."); return data.session.access_token; };
  useEffect(() => {
    let active = true;
    setMovies([]); setSelected(null); setVideo(null); setCurrentEpisode(null); setStartAt(0); setMessage("");
    if (!account.ready || !account.userId || account.countryCode !== "UG") return;
    void (async()=>{try { const accessToken=await token(); const r=await list({data:{accessToken,page:1,search:""}}); if(active)setMovies(r.movies); } catch(e){if(active)setMessage(e instanceof Error?e.message:"Could not load translated titles.");}})();
    return ()=>{active=false};
  },[account.ready,account.userId,account.countryCode,list]);
  const open = async (id:string) => {setLoading(true);setMessage("");try{const accessToken=await token();setSelected(await detail({data:{accessToken,id}}));}catch(e){setMessage(e instanceof Error?e.message:"Could not load title.");}finally{setLoading(false);}};
  const play = async (season?:number,episode?:number) => {if(!selected)return;setLoading(true);setMessage("");try{const accessToken=await token();const r=await playback({data:{accessToken,id:selected.id,season,episode}});setCurrentEpisode(season && episode ? {season,episode} : null);setStartAt(0);setVideo(r.url);}catch(e){setMessage(e instanceof Error?e.message:"Could not start playback.");}finally{setLoading(false);}};
  if (!account.ready || !account.userId || account.countryCode !== "UG") return null;
  if(video && selected) return <section className="px-4 py-6"><Player title={selected.title} titleId={selected.id} contentType={selected.episodes.length?"episode":"movie"} src={video} startAt={startAt} episodeLabel={currentEpisode ? "Season "+currentEpisode.season+" · Episode "+currentEpisode.episode : undefined} onExit={()=>setVideo(null)} onLinkExpired={(position)=>{void (async()=>{try{const accessToken=await token();const r=await playback({data:{accessToken,id:selected.id,season:currentEpisode?.season,episode:currentEpisode?.episode}});setStartAt(position);setVideo(r.url);}catch(e){setVideo(null);setMessage(e instanceof Error?e.message:"Could not renew playback.");}})();}}/></section>;
  return <section className="px-4 py-8 sm:px-6"><h2 className="text-xl font-semibold">Luganda Translated Movies & Series</h2><p className="mt-1 text-sm text-muted-foreground">Exclusively for registered LOVAN viewers who selected Uganda.</p>
    {message && <p role="alert" className="mt-3 text-sm text-destructive">{message}</p>}
    {selected ? <div className="mt-4"><button type="button" onClick={()=>setSelected(null)} className="inline-flex items-center gap-2 text-sm"><ArrowLeft className="size-4"/>Back to translated titles</button><h3 className="mt-4 text-2xl font-semibold">{selected.title}</h3><p className="mt-2 text-sm text-muted-foreground">{selected.description}</p><p className="mt-2 text-sm">{selected.vj}</p>{selected.episodes.length ? <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{selected.episodes.map(e=><button key={e.season+"-"+e.episode} disabled={loading} onClick={()=>void play(e.season,e.episode)} className="rounded border p-3 text-left hover:bg-accent">S{e.season} E{e.episode} {e.title}</button>)}</div> : <button disabled={loading} onClick={()=>void play()} className="mt-4 inline-flex items-center gap-2 rounded bg-primary px-5 py-3 text-primary-foreground"><Play className="size-4"/>Play</button>}</div> : <div className="mt-4 flex gap-3 overflow-x-auto pb-4">{movies.map(m=><button key={m.id} onClick={()=>void open(m.id)} disabled={loading} className="w-36 shrink-0 text-left sm:w-44"><Artwork cover={m.cover} title={m.title}/><span className="mt-2 block text-sm font-medium">{m.title}</span><span className="text-xs text-muted-foreground">{m.vj}</span></button>)}</div>}
  </section>;
}
