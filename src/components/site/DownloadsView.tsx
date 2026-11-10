import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { listOffline, openForPlayback, removeOffline, type OfflineItem } from "@/lib/offline-store";
import { Player } from "./Player";
import { cancelDownload, downloadPercent, onDownloadDone, useActiveDownloads } from "@/lib/download-manager";

/** Shared by the normal route and the independent, network-free offline entry. */
export function DownloadsView() {
  const [items, setItems] = useState<OfflineItem[] | null>(null);
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => void listOffline().then(setItems).catch(() => { setItems([]); setErr("Saved downloads could not be opened on this device."); });
  useEffect(load, []);
  useEffect(() => onDownloadDone(() => load()), []);
  const active = useActiveDownloads();
  useEffect(() => () => { if (playing) URL.revokeObjectURL(playing.url); }, [playing]);
  const play = (item: OfflineItem) => void openForPlayback(item.id)
    .then((url) => { setErr(null); setPlaying({ id: item.id, url }); })
    .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not play this download."));
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold sm:text-3xl">Offline Downloads & Low-Data Playback</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Save full movies and episodes to your phone or computer to watch offline without using mobile data.
        </p>
      </header>
      {err ? <p role="alert" className="mb-4 text-sm text-primary">{err}</p> : null}
      {active.length ? (
        <section className="mb-8" aria-label="Downloading now">
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">Downloading now</h2>
          <ul className="space-y-3">
            {active.map((j) => { const pct = downloadPercent(j); return (
              <li key={j.id} className="rounded-md border border-border p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 flex-1 truncate text-sm">{j.name}</p>
                  <Button size="sm" variant="outline" onClick={() => cancelDownload(j.id)}>{j.status === "failed" ? "Dismiss" : "Cancel"}</Button>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${j.status === "saving" ? 100 : pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {j.status === "failed" ? j.error : j.status === "starting" ? "Starting" : j.status === "saving" ? "Finishing up" : `${pct}% · ${(j.loaded / 1048576).toFixed(0)}${j.total ? ` of ${(j.total / 1048576).toFixed(0)}` : ""} MB`}
                </p>
              </li>); })}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">You can keep browsing and watching other titles. Keep LOVAN open until it finishes.</p>
        </section>
      ) : null}
      {playing ? <div className="mb-8 overflow-hidden rounded-lg"><Player key={playing.id} src={playing.url} onExit={() => setPlaying(null)} /></div> : null}
      {items === null ? <p className="text-sm text-muted-foreground">Loading.</p> : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing saved yet. Browse films or series and tap Download to save them for offline viewing.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {items.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="min-w-0 flex-1"><p className="break-words text-sm">{item.name}</p><p className="mt-1 text-xs text-muted-foreground">{(item.bytes / 1024 / 1024).toFixed(0)} MB · saved {new Date(item.savedAt).toLocaleDateString()}</p></div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" onClick={() => play(item)}>Play</Button>
              <Button size="sm" variant="outline" onClick={() => void removeOffline(item.id).then(() => { if (playing?.id === item.id) setPlaying(null); load(); }).catch(() => setErr("Could not remove this download."))}>Remove</Button>
            </div>
          </li>)}
        </ul>
      )}
    </div>
  );
}
