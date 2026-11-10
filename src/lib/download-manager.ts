// In-app background download queue. Lives at module level so downloads keep
// running while the viewer browses or watches other titles inside LOVAN.
// Network-free by itself: callers pass a URL resolver, so the offline entry can import it.
import { useSyncExternalStore } from "react";
import { saveOffline } from "./offline-store";

export type ActiveDownload = { id: string; name: string; loaded: number; total: number; status: "starting" | "downloading" | "saving" | "failed"; error?: string };

let jobs: ActiveDownload[] = [];
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const doneListeners = new Set<(id: string) => void>();
const emit = () => listeners.forEach((l) => l());
const patch = (id: string, p: Partial<ActiveDownload>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j)); emit(); };
const drop = (id: string) => { jobs = jobs.filter((j) => j.id !== id); controllers.delete(id); emit(); };

export const downloadPercent = (j: ActiveDownload) => (j.total ? Math.min(100, Math.round((j.loaded / j.total) * 100)) : 0);

export function startDownload(id: string, name: string, resolveUrl: () => Promise<string>) {
  if (controllers.has(id)) return;
  const ctrl = new AbortController();
  controllers.set(id, ctrl);
  jobs = [...jobs.filter((j) => j.id !== id), { id, name, loaded: 0, total: 0, status: "starting" }];
  emit();
  void (async () => {
    try {
      const url = await resolveUrl();
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error("Download failed.");
      const total = Number(res.headers.get("content-length") ?? 0);
      patch(id, { status: "downloading", total });
      const reader = res.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0, last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value as BlobPart);
        loaded += value.byteLength;
        if (loaded - last > 256 * 1024) { last = loaded; patch(id, { loaded }); }
      }
      patch(id, { loaded, status: "saving" });
      await saveOffline({ id, name, blob: new Blob(chunks, { type: res.headers.get("content-type") ?? "video/mp4" }) });
      drop(id);
      doneListeners.forEach((l) => l(id));
    } catch (e) {
      if (ctrl.signal.aborted) return drop(id);
      controllers.delete(id);
      patch(id, { status: "failed", error: e instanceof Error ? e.message : "Download failed." });
    }
  })();
}

export function cancelDownload(id: string) {
  const c = controllers.get(id);
  if (c) c.abort(); else drop(id);
}

export function onDownloadDone(fn: (id: string) => void) { doneListeners.add(fn); return () => { doneListeners.delete(fn); }; }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const EMPTY: ActiveDownload[] = [];
export function useActiveDownloads() { return useSyncExternalStore(subscribe, () => jobs, () => EMPTY); }
