import { useSyncExternalStore } from "react";
import { restoredUploadState } from "./upload-policy";
import { guessFromPath } from "./folder-files";
import { loadTus } from "@/lib/tus-browser";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { saveTitle, createUploadUrl, getVideoStorage, startR2Upload, signR2Parts, completeR2Upload } from "@/lib/catalog.functions";

export type JobState = "waiting" | "uploading" | "saving" | "paused" | "done" | "failed";

export type Job = {
  id: string;
  file: File;
  name: string;
  kind: "movie" | "series";
  seriesName: string;
  season: number | null;
  episode: number | null;
  publish: boolean;
  state: JobState;
  progress: number;
  message: string;
  videoPath: string | null;
  titleId: string | null;
  warnings?: string[];
};

const MAX_PARALLEL = 2;
let jobs: Job[] = [];
const listeners = new Set<() => void>();
const active = new Map<string, { abort: (terminate?: boolean) => unknown }>();

// Lovable Cloud's tus endpoint rejects valid user tokens ("Invalid Compact JWS").
// Signed upload URLs skip that endpoint. Set to false to go back to tus.
const USE_SIGNED_UPLOADS = true;
// "tus" sends the file in 6 MB pieces (resumable, avoids huge single requests).
// "put" sends one big request (fails on very large files).
const SIGNED_MODE: "tus" | "put" = "tus";

function putWithProgress(
  url: string,
  file: File,
  apikey: string,
  onProgress: (sent: number, total: number) => void,
  register: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("apikey", apikey);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let detail = xhr.responseText || "";
      try { detail = JSON.parse(detail).message ?? detail; } catch { /* keep raw text */ }
      reject(new Error(`Upload failed (${xhr.status}): ${String(detail).slice(0, 200)}`));
    };
    xhr.onerror = () => reject(new Error("Network error during upload. Press Retry."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    register(xhr);
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", file);
    xhr.send(form);
  });
}

/* ---------- Session & Authentication Refresh Helpers ---------- */
let refreshing: Promise<string | null> | null = null;

// A real user token is a JWT: three dot-separated parts, never the sb_publishable_ key.
const looksLikeJwt = (t?: string | null): t is string =>
  !!t && !t.startsWith("sb_") && t.split(".").length === 3;

export async function getValidSessionToken(forceRefresh = false): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const session = data?.session;
  const nowSec = Math.floor(Date.now() / 1000);

  if (!forceRefresh && looksLikeJwt(session?.access_token) && (session?.expires_at ?? 0) - nowSec > 60) {
    return session!.access_token;
  }

  // Single-flight: parallel uploads share one refresh instead of racing each other.
  refreshing ??= supabase.auth
    .refreshSession()
    .then(({ data: d, error }) =>
      !error && looksLikeJwt(d.session?.access_token) ? d.session!.access_token : null,
    )
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });

  const fresh = await refreshing;
  if (fresh) return fresh;
  if (looksLikeJwt(session?.access_token)) return session!.access_token;

  throw new Error("Your session is invalid or expired. Sign out, sign in again, then press Retry.");
}

/* ---------- Persistence (IndexedDB keeps file & resume state) ---------- */
const DB = "lovan-uploads";
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    try {
      if (typeof window === "undefined" || !("indexedDB" in window) || !window.indexedDB) {
        return rej(new Error("IndexedDB not available"));
      }
      const r = window.indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        try {
          r.result.createObjectStore("jobs", { keyPath: "id" });
        } catch { /* storage init error ignored */ }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) {
      rej(e);
    }
  });
}

async function store(fn: (s: IDBObjectStore) => void) {
  try {
    const d = await db();
    const tx = d.transaction("jobs", "readwrite");
    tx.onerror = () => { /* transaction errors caught gracefully */ };
    fn(tx.objectStore("jobs"));
  } catch {
    /* storage unavailable or private browsing quota: queue runs in memory */
  }
}

const persist = (j: Job) => {
  store((s) => {
    try {
      s.put({ ...j });
    } catch {
      // In Safari or private browsing where File cloning is blocked, persist metadata only
      const { file: _, ...meta } = j;
      s.put(meta as any);
    }
  });
};

const unpersist = (id: string) => store((s) => s.delete(id));

function emit() {
  jobs = [...jobs];
  listeners.forEach((l) => l());
  syncWakeLock();
}

/* ---------- keep the screen and computer awake while uploading ---------- */
type Sentinel = { released: boolean; release: () => Promise<void> };
let wakeLock: Sentinel | null = null;
let wakePending = false;

function syncWakeLock() {
  if (typeof navigator === "undefined") return;
  const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<Sentinel> } }).wakeLock;
  if (!wl) return;
  const busy = jobs.some((j) => j.state === "uploading" || j.state === "saving" || j.state === "waiting");
  if (busy) {
    if ((wakeLock && !wakeLock.released) || wakePending || document.visibilityState !== "visible") return;
    wakePending = true;
    wl.request("screen")
      .then((s) => { wakeLock = s; })
      .catch(() => {})
      .finally(() => { wakePending = false; });
  } else if (wakeLock && !wakeLock.released) {
    void wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

/* ---------- notifications ---------- */
const label = (j: Job) => (j.kind === "series" ? `${j.seriesName || j.name} S${j.season}E${j.episode}` : j.name);

export function notificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}
export async function enableBrowserNotifications() {
  if (!notificationsSupported()) return "unsupported" as const;
  return Notification.requestPermission();
}

export type AlertEvent = "done" | "failed" | "paused" | "retry";
export type AlertPrefs = Record<AlertEvent, { app: boolean; browser: boolean }>;
const PREFS_KEY = "lovan-upload-alerts";
const defaultPrefs: AlertPrefs = {
  done: { app: true, browser: true },
  failed: { app: true, browser: true },
  paused: { app: true, browser: false },
  retry: { app: true, browser: false },
};
export function getAlertPrefs(): AlertPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...defaultPrefs, ...(JSON.parse(raw) as Partial<AlertPrefs>) } : defaultPrefs;
  } catch { return defaultPrefs; }
}
export function setAlertPrefs(prefs: AlertPrefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

function notify(event: AlertEvent, kind: "info" | "success" | "error", title: string, body: string) {
  // Keep upload outcomes in the in-app notification centre as well as toasts.
  // This works in the Android WebView even when the platform notification API
  // is unavailable or permission has not yet been granted.
  if (typeof window !== "undefined" && (event === "done" || event === "failed")) {
    try {
      const key = "lovan-upload-notifications";
      const current = JSON.parse(localStorage.getItem(key) || "[]") as Array<Record<string, unknown>>;
      const note = {
        id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        body,
        link_url: "/admin/bulk",
        is_read: false,
        created_at: new Date().toISOString(),
      };
      localStorage.setItem(key, JSON.stringify([note, ...current].slice(0, 30)));
      window.dispatchEvent(new CustomEvent("lovan-upload-notification", { detail: note }));
    } catch { /* local notification storage is optional */ }
  }
  const pref = getAlertPrefs()[event];
  if (pref.app) {
    if (kind === "success") toast.success(title, { description: body });
    else if (kind === "error") toast.error(title, { description: body });
    else toast(title, { description: body });
  }
  if (pref.browser && notificationsSupported() && Notification.permission === "granted" && document.visibilityState === "hidden") {
    const opts = { body, icon: "/icon-192.png", tag: `lovan-${title}` };
    void navigator.serviceWorker?.getRegistration().then(async (r) => { if (r) await r.showNotification(title, opts); else new Notification(title, opts); }).catch(() => {
      try { new Notification(title, opts); } catch { /* ignore */ }
    });
  }
}

function announce(job: Job, prev: JobState, next: JobState) {
  if (prev === next) return;
  if (next === "done") notify("done", "success", "Upload finished", `${label(job)}: ${job.message}`);
  else if (next === "failed") notify("failed", "error", "Upload failed", `${label(job)}: ${job.message}`);
  else if (next === "paused") notify("paused", "info", "Upload paused", label(job));
  else if (next === "waiting" && prev === "failed") notify("retry", "info", "Retrying upload", label(job));
}

function patch(id: string, p: Partial<Job>, save = true) {
  const job = jobs.find((j) => j.id === id);
  if (!job) return;
  const prev = job.state;
  Object.assign(job, p);
  if (p.state) announce(job, prev, p.state);
  emit();
  if (save) void persist(job);
}

/** Guess title, season and episode using the shared parser so single and bulk uploads agree. */
export function guessFromFile(file: File) {
  return guessFromPath(file.name);
}

export function addJobs(items: Omit<Job, "id" | "state" | "progress" | "message" | "videoPath" | "titleId">[]) {
  for (const item of items) {
    const j: Job = { ...item, id: crypto.randomUUID(), state: "waiting", progress: 0, message: "Waiting", videoPath: null, titleId: null };
    jobs.push(j);
    void persist(j);
  }
  emit();
  pump();
}

export function pauseJob(id: string) {
  const up = active.get(id);
  if (up) void up.abort(false);
  active.delete(id);
  patch(id, { state: "paused", message: "Paused" });
  pump();
}

export function resumeJob(id: string) {
  patch(id, { state: "waiting", message: "Waiting" });
  pump();
}

export function cancelJob(id: string) {
  const up = active.get(id);
  if (up) void up.abort(true);
  active.delete(id);
  jobs = jobs.filter((j) => j.id !== id);
  emit();
  void unpersist(id);
  pump();
}

export const retryJob = resumeJob;

export function retryAll() {
  jobs.filter((j) => j.state === "failed").forEach((j) => patch(j.id, { state: "waiting", message: "Waiting" }));
  pump();
}

export function pauseAll() {
  const pending = jobs.filter((j) => j.state === "waiting" || j.state === "uploading");
  for (const job of pending) patch(job.id, { state: "paused", message: "Paused" });
  for (const job of pending) {
    void active.get(job.id)?.abort(false);
    active.delete(job.id);
  }
}

/** Clear the queue before aborting so late callbacks cannot restart another job. */
export function cancelAll() {
  const previous = jobs;
  jobs = [];
  emit();
  for (const job of previous) {
    void active.get(job.id)?.abort(true);
    active.delete(job.id);
    void unpersist(job.id);
  }
}

export function resumeAll() {
  jobs.filter((j) => j.state === "paused").forEach((j) => patch(j.id, { state: "waiting", message: "Waiting" }));
  pump();
}

export function clearFinished() {
  jobs.filter((j) => j.state === "done").forEach((j) => void unpersist(j.id));
  jobs = jobs.filter((j) => j.state !== "done");
  emit();
}

export const removeJob = cancelJob;

export function queueStorage(list: Job[]) {
  let finished = 0, pending = 0;
  for (const j of list) (j.state === "done" ? (finished += j.file?.size ?? 0) : (pending += j.file?.size ?? 0));
  return { finished, pending, total: finished + pending };
}

export async function freeFinishedFiles() {
  const done = jobs.filter((j) => j.state === "done");
  for (const j of done) await unpersist(j.id);
  jobs = jobs.filter((j) => j.state !== "done");
  emit();
  return done.length;
}

/* ---------- background sync (installed app) ---------- */
async function requestSync() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sync = (reg as unknown as { sync?: { register: (t: string) => Promise<void> } } | undefined)?.sync;
    if (sync && isBusy()) await sync.register("lovan-uploads");
  } catch { /* not supported on this browser */ }
}

function pump() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const running = jobs.filter((j) => j.state === "uploading" || j.state === "saving").length;
  const free = MAX_PARALLEL - running;
  jobs.filter((j) => j.state === "waiting").slice(0, Math.max(free, 0)).forEach((j) => void run(j));
}

/* ---------- Cloudflare R2 (private bucket) ---------- */
let r2Check: Promise<"r2" | "b2" | false> | null = null;
function useR2() {
  if (!r2Check) {
    r2Check = getVideoStorage().then((r) => (r.r2 ? (r.prefix ?? "r2") : false)).catch(() => {
      r2Check = null;
      return false;
    });
  }
  return r2Check;
}

// Small 5 MB pieces (R2 minimum) so a dropped mobile connection only loses a few seconds of work.
const R2_PART = 5 * 1024 * 1024;
const R2_MAX_ATTEMPTS = 40;
const R2_RETRY_DELAYS = [1000, 2000, 4000, 8000, 15000, 30000];

/** Waits the delay, then keeps waiting until the device reports it is back online. */
async function waitForConnection(delay: number, isCancelled: () => boolean) {
  await new Promise((r) => setTimeout(r, delay));
  while (typeof navigator !== "undefined" && navigator.onLine === false && !isCancelled()) {
    await new Promise<void>((r) => {
      const t = setTimeout(r, 5000);
      window.addEventListener("online", () => { clearTimeout(t); r(); }, { once: true });
    });
  }
}

function putPart(url: string, blob: Blob, onProgress: (sent: number) => void, register: (xhr: XMLHttpRequest) => void) {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    // A stalled mobile request otherwise leaves the queue frozen at the last
    // completed multipart chunk (often around 10–15%) forever.
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.ontimeout = () => reject(new Error("This upload part timed out. Retrying with a fresh upload link."));
    xhr.onload = () => {
      const etag = xhr.getResponseHeader("ETag");
      if (xhr.status >= 200 && xhr.status < 300 && etag) return resolve(etag);
      if (xhr.status >= 200 && xhr.status < 300) return reject(new Error("Cloudflare bucket is missing its CORS setting (ETag not exposed)."));
      reject(new Error(`Upload failed (${xhr.status}): ${xhr.responseText.slice(0, 200)}`));
    };
    xhr.onerror = () => reject(new Error("Network error during upload. Press Retry."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    register(xhr);
    xhr.send(blob);
  });
}

async function uploadToR2(job: Job, path: string): Promise<string> {
  const file = job.file;
  await getValidSessionToken();
  const { uploadId } = await startR2Upload({ data: { path, contentType: file.type || "video/mp4" } });
  const count = Math.max(1, Math.ceil(file.size / R2_PART));
  const done = new Array<number>(count + 1).fill(0);
  const parts: { partNumber: number; etag: string }[] = [];
  let cancelled = false;
  const current = new Set<XMLHttpRequest>();
  // Three in-flight parts per video keeps the mobile connection busy without
  // overwhelming phones or the storage endpoint. The queue already limits
  // concurrent video jobs to two.
  const PART_CONCURRENCY = 3;
  active.set(job.id, {
    abort: () => {
      cancelled = true;
      current.forEach((xhr) => xhr.abort());
      current.clear();
    },
  });
  const report = () => {
    const sent = done.reduce((a, b) => a + b, 0);
    const pct = Math.round((sent / file.size) * 100);
    const cur = jobs.find((j) => j.id === job.id);
    if (cur?.state === "uploading") patch(job.id, { progress: pct, message: `Uploading ${pct}%` }, pct % 5 === 0);
  };
  for (let start = 1; start <= count; start += 20) {
    if (cancelled) throw new Error("Upload cancelled.");
    const nums = Array.from({ length: Math.min(20, count - start + 1) }, (_, i) => start + i);
    const { urls } = await signR2Parts({ data: { path, uploadId, partNumbers: nums } });
    let next = 0;
    const workers = Array.from({ length: Math.min(PART_CONCURRENCY, urls.length) }, async () => {
      while (next < urls.length) {
        if (cancelled) throw new Error("Upload cancelled.");
        const signedPart = urls[next++];
        const { partNumber } = signedPart;
        let url = signedPart.url;
        const blob = file.slice((partNumber - 1) * R2_PART, Math.min(partNumber * R2_PART, file.size));
        let etag = "";
        for (let attempt = 0; ; attempt += 1) {
          if (cancelled) throw new Error("Upload cancelled.");
          try {
            etag = await putPart(
              url,
              blob,
              (sent) => { done[partNumber] = sent; report(); },
              (xhr) => { current.add(xhr); xhr.addEventListener("loadend", () => current.delete(xhr), { once: true }); },
            );
            break;
          } catch (err) {
            done[partNumber] = 0;
            report();
            if (cancelled || attempt >= R2_MAX_ATTEMPTS || /CORS/.test(String(err))) throw err;
            await waitForConnection(R2_RETRY_DELAYS[Math.min(attempt, R2_RETRY_DELAYS.length - 1)] ?? 30000, () => cancelled);
            try {
              await getValidSessionToken();
              const fresh = await signR2Parts({ data: { path, uploadId, partNumbers: [partNumber] } });
              if (fresh.urls[0]?.url) url = fresh.urls[0].url;
            } catch { /* keep the old link and try again */ }
          }
        }
        done[partNumber] = blob.size;
        parts.push({ partNumber, etag });
        report();
      }
    });
    await Promise.all(workers);
  }
  if (cancelled) throw new Error("Upload cancelled.");
        try {
          etag = await putPart(url, blob, (s) => { done[partNumber] = s; report(); }, (x) => { current = x; });
          break;
        } catch (err) {
          done[partNumber] = 0;
          report();
          if (cancelled || attempt >= R2_MAX_ATTEMPTS || /CORS/.test(String(err))) throw err;
          await waitForConnection(R2_RETRY_DELAYS[Math.min(attempt, R2_RETRY_DELAYS.length - 1)] ?? 30000, () => cancelled);
          // Signed links can expire during long outages, so fetch a fresh one.
          try {
            await getValidSessionToken();
            const fresh = await signR2Parts({ data: { path, uploadId, partNumbers: [partNumber] } });
            if (fresh.urls[0]?.url) url = fresh.urls[0].url;
          } catch { /* keep the old link and try again */ }
        }
      }
      done[partNumber] = blob.size;
      parts.push({ partNumber, etag });
    }
  }
  if (cancelled) throw new Error("Upload cancelled.");
  await completeR2Upload({ data: { path, uploadId, parts } });
  active.delete(job.id);
  return path;
}

async function upload(job: Job): Promise<string> {
  if (!job.file || job.file.size === 0) {
    throw new Error("File is empty (0 bytes). Please choose a valid video file.");
  }

  const safe = job.file.name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "") || "video";
  const path = `videos/${job.id.slice(0, 8)}-${safe}`;

  const r2 = await useR2();
  if (!jobs.some((j) => j.id === job.id && j.state === "uploading")) throw new Error("Upload cancelled.");
  if (r2) return uploadToR2(job, `${r2}/${path}`);
  
  if (USE_SIGNED_UPLOADS) {
    const anonKey = (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_ANON_KEY"] || "") as string;
    const base = (import.meta.env["VITE_SUPABASE_URL"] || "") as string;
    await getValidSessionToken(); // makes sure the server call below is authenticated
    const signed = await createUploadUrl({ data: { path } });

    const onPct = (sent: number, total: number) => {
      const pct = Math.round((sent / Math.max(total, 1)) * 100);
      const cur = jobs.find((j) => j.id === job.id);
      if (cur?.state === "uploading") {
        patch(job.id, { progress: pct, message: `Uploading ${pct}%` }, pct % 5 === 0);
      }
    };

    if (SIGNED_MODE === "put") {
      await putWithProgress(signed.signedUrl, job.file, anonKey, onPct, (xhr) =>
        active.set(job.id, { abort: () => xhr.abort() }),
      );
      active.delete(job.id);
      return path;
    }

    // Resumable upload authorised by the signed token (no user JWT involved).
    const sig = new URL(signed.signedUrl).searchParams.get("token");
    if (!sig) throw new Error("Could not prepare the upload.");
    const tus = await loadTus();
    await new Promise<void>((resolve, reject) => {
      const up = new tus.Upload(job.file, {
        endpoint: `${base}/storage/v1/upload/resumable/sign`,
        headers: { apikey: anonKey, "x-signature": sig, "x-upsert": "true" },
        metadata: {
          bucketName: "media",
          objectName: path,
          contentType: job.file.type || "application/octet-stream",
          cacheControl: "3600",
        },
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000, 30000],
        chunkSize: 6 * 1024 * 1024,
        removeFingerprintOnSuccess: true,
        fingerprint: async () => `lovan-${job.id}`,
        onShouldRetry: (err: any, attempt: number) => {
          const status: number = err?.originalResponse?.getStatus?.() ?? 0;
          if (status >= 400 && status < 500 && ![409, 423, 429].includes(status)) return false;
          return attempt < 7;
        },
        onProgress: onPct,
        onSuccess: () => resolve(),
        onError: (e: unknown) => reject(e),
      });
      active.set(job.id, up);
      up.findPreviousUploads().then((prev) => {
        if (prev[0]) up.resumeFromPreviousUpload(prev[0]);
        up.start();
      }).catch(() => up.start());
    });
    active.delete(job.id);
    return path;
  }

  // Obtain current or refreshed token
  const token = await getValidSessionToken();
  console.log("[upload] token parts:", token.split(".").length, "prefix:", token.slice(0, 12));
  const base = (import.meta.env["VITE_SUPABASE_URL"] || "") as string;
  const key = (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_ANON_KEY"] || "") as string;
  const tus = await loadTus();

  await new Promise<void>((resolve, reject) => {
    const up = new tus.Upload(job.file, {
      endpoint: `${base}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${token}`, apikey: key, "x-upsert": "true" },
      onBeforeRequest: async (req: any) => {
        try {
          const freshToken = await getValidSessionToken();
          if (freshToken && req?.setHeader) {
            req.setHeader("authorization", `Bearer ${freshToken}`);
          }
        } catch { /* retain existing authorization header */ }
      },
      onShouldRetry: (err: any, attempt: number) => {
        const res = err?.originalResponse;
        const status: number = res?.getStatus?.() ?? 0;
        const body: string = res?.getBody?.() ?? "";
        // Supabase Storage returns HTTP 400 with "statusCode":"403" in the body.
        const isAuth =
          status === 401 ||
          status === 403 ||
          /Invalid Compact JWS|Unauthorized|AccessDenied|exp.*claim/i.test(body);
        if (isAuth) {
          if (attempt >= 2) return false; // fail fast with a clear message
          void getValidSessionToken(true).catch(() => {});
          return true;
        }
        // Other 4xx errors will not fix themselves (except conflict / locked / rate-limit).
        if (status >= 400 && status < 500 && ![409, 423, 429].includes(status)) return false;
        return attempt < 7;
      },
      metadata: {
        bucketName: "media",
        objectName: path,
        contentType: job.file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000, 30000],
      chunkSize: 6 * 1024 * 1024,
      removeFingerprintOnSuccess: true,
      fingerprint: async () => `lovan-${job.id}`,
      onProgress: (sent: number, total: number) => {
        const pct = Math.round((sent / Math.max(total, 1)) * 100);
        const cur = jobs.find((j) => j.id === job.id);
        if (cur?.state === "uploading") {
          patch(job.id, { progress: pct, message: `Uploading ${pct}%` }, pct % 5 === 0);
        }
      },
      onSuccess: () => resolve(),
      onError: (e: unknown) => reject(e),
    });
    active.set(job.id, up);
    up.findPreviousUploads().then((prev) => {
      if (prev[0]) up.resumeFromPreviousUpload(prev[0]);
      up.start();
    }).catch(() => up.start());
  });

  active.delete(job.id);
  return path;
}

const stillMine = (id: string, s: JobState) => jobs.find((j) => j.id === id)?.state === s;

async function run(job: Job) {
  try {
    if (
      job.kind === "series" &&
      (!job.seriesName.trim() || !Number.isInteger(job.season) || !job.season || !Number.isInteger(job.episode) || !job.episode)
    ) {
      throw new Error("Series uploads need a series name, season number, and episode number. Correct the file details before uploading.");
    }
    let path = job.videoPath;
    if (!path) {
      patch(job.id, { state: "uploading", message: `Uploading ${job.progress}%` });
      path = await upload(job);
      if (!stillMine(job.id, "uploading")) return;
      patch(job.id, { videoPath: path, progress: 100 });
    }

    if (!jobs.some((j) => j.id === job.id)) return;
    patch(job.id, { state: "saving", message: "Adding to catalogue" });
    
    // Ensure fresh session token before saving title
    await getValidSessionToken().catch(() => {});

    const res = await saveTitle({
      data: {
        name: job.name || job.file.name,
        kind: job.kind,
        series_name: job.kind === "series" ? job.seriesName || job.name : "",
        season: job.kind === "series" ? job.season : null,
        episode: job.kind === "series" ? job.episode : null,
        episode_title: "",
        synopsis: "",
        genres: [],
        cast_members: [],
        director: "",
        country: "",
        language: "",
        runtime: "",
        maturity: "",
        year: new Date().getFullYear(),
        premium: false,
        published: job.publish,
        ad_enabled: false,
        ad_placements: [],
        ad_cues: "",
        ad_notes: "",
        video_path: path || job.videoPath,
        poster_url: null,
        upload_key: job.id,
        expected_bytes: job.file.size,
      },
    });

    const warnings = "warnings" in res && Array.isArray(res.warnings) ? (res.warnings as string[]) : [];
    patch(job.id, {
      state: "done",
      titleId: res.id,
      warnings,
      message: res.duplicate ? "Already in the catalogue" : warnings.length ? `Saved. Add later: ${warnings.join(", ")}` : "Saved",
    });
  } catch (e) {
    active.delete(job.id);
    const cur = jobs.find((j) => j.id === job.id);
    if (!cur || cur.state === "paused") return;
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const raw = e instanceof Error ? e.message : "";
    const msg = /response code: 413|Payload too large|exceeded the maximum/i.test(raw)
      ? "File is larger than the storage size limit. Raise the limit or compress the video."
      : /Invalid Compact JWS|AccessDenied|Unauthorized/i.test(raw)
        ? "Sign-in problem. Sign out, sign in again, then press Retry."
        : raw || "Upload stopped. Press Retry.";
    patch(job.id, offline
      ? { state: "waiting", message: "Waiting for connection" }
      : { state: "failed", message: msg });
  } finally {
    pump();
  }
}

export function isBusy() {
  return jobs.some((j) => j.state === "uploading" || j.state === "saving" || j.state === "waiting");
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (isBusy()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if ((e.data as { type?: string } | null)?.type === "lovan-resume-uploads") {
      jobs.filter((j) => j.state === "failed").forEach((j) => patch(j.id, { state: "waiting", message: "Waiting" }));
      pump();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void requestSync();
    else { pump(); syncWakeLock(); }
  });
  window.addEventListener("online", () => {
    jobs.filter((j) => j.state === "failed").forEach((j) => patch(j.id, { state: "waiting", message: "Waiting" }));
    pump();
  });
  window.addEventListener("offline", () => {
    void requestSync();
    jobs.filter((j) => j.state === "uploading").forEach((j) => {
      active.get(j.id)?.abort(false);
      active.delete(j.id);
      patch(j.id, { state: "waiting", message: "Waiting for connection" });
    });
  });

  // Restore the queue after an app restart
  void db().then((d) => {
    const r = d.transaction("jobs", "readonly").objectStore("jobs").getAll();
    r.onsuccess = () => {
      const all = (r.result as Job[]).filter((s) => !jobs.some((j) => j.id === s.id));
      // Finished uploads are cleared on return so they never show as activity again.
      all.filter((s) => restoredUploadState(s.state, s.titleId) === "discard").forEach((s) => void unpersist(s.id));
      const saved = all.filter((s) => restoredUploadState(s.state, s.titleId) === "paused");
      if (!saved.length) return;
      for (const s of saved) {
        s.state = "paused";
        s.message = "Paused. Resume when ready.";
        jobs.push(s);
      }
      emit();
    };
  }).catch(() => {});
}

export function useJobs() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => jobs,
    () => jobs,
  );
}
