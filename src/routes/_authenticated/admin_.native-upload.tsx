import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Capacitor } from "@capacitor/core";
import { AdminTabs, StaffGate } from "@/components/site/AdminTabs";
import { useAccount } from "@/lib/use-account";
import { NativeUpload, type NativePickedVideo, type NativeUploadStatus } from "@/lib/native-upload";
import { getValidSessionToken } from "@/lib/upload-queue";
import { supabase } from "@/integrations/supabase/client";
import { getVideoStorage, startR2Upload, saveTitle } from "@/lib/catalog.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin_/native-upload")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Background video upload | LOVAN Studio" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NativeUploadPage,
});

type PendingTitle = {
  uploadKey: string;
  path: string;
  expectedBytes: number;
  name: string;
  kind: "movie" | "series";
  seriesName: string;
  season: number;
  episode: number;
};

const PENDING_KEY = "lovan-native-upload-pending";

function NativeUploadPage() {
  const account = useAccount();
  const [picked, setPicked] = useState<NativePickedVideo | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"movie" | "series">("movie");
  const [seriesName, setSeriesName] = useState("");
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [status, setStatus] = useState<NativeUploadStatus>({ state: "idle", progress: 0, path: "", error: "" });
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [supported, setSupported] = useState(false);
  const finalizing = useRef(false);

  const finishCatalogueSave = useCallback(async (path: string) => {
    if (finalizing.current) return;
    let pending: PendingTitle | null = null;
    try {
      pending = JSON.parse(localStorage.getItem(PENDING_KEY) || "null") as PendingTitle | null;
    } catch { pending = null; }
    if (!pending || pending.path !== path) return;
    finalizing.current = true;
    setSaving(true);
    try {
      const result = await saveTitle({
        data: {
          name: pending.name,
          kind: pending.kind,
          series_name: pending.kind === "series" ? pending.seriesName : "",
          season: pending.kind === "series" ? pending.season : null,
          episode: pending.kind === "series" ? pending.episode : null,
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
          published: false,
          ad_enabled: false,
          ad_placements: [],
          ad_cues: "",
          ad_notes: "",
          video_path: pending.path,
          poster_url: null,
          upload_key: pending.uploadKey,
          expected_bytes: pending.expectedBytes,
          stream_status: "self_hosted",
        },
      });
      localStorage.removeItem(PENDING_KEY);
      setPicked(null);
      setName("");
      toast.success(result.duplicate ? "Video already exists in the catalogue." : "Video uploaded and saved as a draft.");
      setStatus((s) => ({ ...s, state: "complete", progress: 100, path }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The video uploaded, but catalogue saving failed.");
    } finally {
      finalizing.current = false;
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    const native = Capacitor.isNativePlatform();
    setSupported(native);
    if (!native) return;
    let active = true;
    const listener = NativeUpload.addListener("uploadUpdate", (event) => {
      if (!active) return;
      setStatus(event);
      if (event.state === "complete") void finishCatalogueSave(event.path);
    });
    void NativeUpload.getStatus().then((current) => {
      if (!active) return;
      setStatus(current);
      if (current.state === "complete") void finishCatalogueSave(current.path);
    }).catch(() => {});
    return () => {
      active = false;
      void listener.then((handle) => handle.remove());
    };
  }, [finishCatalogueSave]);

  const choose = async () => {
    try {
      const video = await NativeUpload.pickVideo();
      setPicked(video);
      setName((old) => old || video.name.replace(/\.[^.]+$/, ""));
      setSeriesName((old) => old || video.name.replace(/\.[^.]+$/, ""));
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!/No video selected|cancel/i.test(message)) toast.error(message || "Could not select the video.");
    }
  };

  const start = async () => {
    if (!picked || !name.trim()) return;
    if (kind === "series" && (!seriesName.trim() || season < 1 || episode < 1)) {
      toast.error("Enter the series name, season and episode.");
      return;
    }
    setStarting(true);
    try {
      const token = await getValidSessionToken();
      const { data: sessionData } = await supabase.auth.getSession();
      const refreshToken = sessionData.session?.refresh_token;
      const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"] as string;
      if (!refreshToken || !supabaseUrl) throw new Error("Could not prepare secure background authentication. Sign in again.");
      const notificationPermission = await NativeUpload.requestNotificationPermission();
      if (!notificationPermission.granted) toast("Android upload notification permission is off. You can still upload, but progress may only appear in Active apps.");
      const storage = await getVideoStorage();
      if (!storage.r2 || !storage.prefix) {
        throw new Error("Native background uploads require the connected Backblaze B2 or Cloudflare R2 storage.");
      }
      const apikey = (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_ANON_KEY"] || "") as string;
      if (!apikey) throw new Error("The app's public Supabase API key is missing.");
      const uploadKey = crypto.randomUUID();
      const safe = picked.name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "") || "video";
      const path = `${storage.prefix}/videos/${uploadKey.slice(0, 8)}-${safe}`;
      const pending: PendingTitle = {
        uploadKey,
        path,
        expectedBytes: picked.size,
        name: name.trim(),
        kind,
        seriesName: seriesName.trim(),
        season,
        episode,
      };
      const { uploadId } = await startR2Upload({ data: { path, contentType: picked.mimeType || "video/mp4" } });
      localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      await NativeUpload.startUpload({
        uri: picked.uri,
        baseUrl: window.location.origin,
        accessToken: token,
        refreshToken,
        supabaseUrl,
        apikey,
        path,
        uploadId,
        size: picked.size,
        contentType: picked.mimeType || "video/mp4",
      });
      setStatus({ state: "uploading", progress: 0, path, error: "" });
      toast.success("Android background upload started. You can leave LOVAN open in the background.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start native upload.");
    } finally {
      setStarting(false);
    }
  };

  const resume = async () => {
    try {
      await NativeUpload.resumeUpload();
      setStatus((s) => ({ ...s, state: "uploading", error: "" }));
      toast.success("Resuming the native upload.");
    } catch {
      toast.error("Could not resume the upload. Choose the video again if the file is no longer available.");
    }
  };

  const cancel = async () => {
    try {
      await NativeUpload.cancelUpload();
      setStatus((s) => ({ ...s, state: "failed", error: "Upload cancelled." }));
    } catch {
      toast.error("Could not cancel the native upload.");
    }
  };

  return (
    <StaffGate ready={account.ready} staff={account.staff} email={account.email}>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Native background upload</h1>
            <p className="mt-1 text-sm text-muted-foreground">Upload from Android's file picker. Android keeps the transfer running while you use other apps or lock the screen.</p>
          </div>
          <Link to="/admin/bulk" className="text-sm text-primary">Return to Upload many</Link>
        </div>
        <div className="mt-6"><AdminTabs /></div>
        {!supported ? (
          <div className="mt-6 rounded-lg border border-border p-4 text-sm">
            This upload mode is available in the LOVAN Android APK, not in Chrome or the website.
          </div>
        ) : (
          <div className="mt-6 space-y-4 rounded-xl border border-border p-4">
            <Button onClick={choose} disabled={starting || status.state === "uploading"}>Choose video from device</Button>
            {picked ? <p className="text-sm text-muted-foreground">{picked.name} · {(picked.size / 1024 / 1024).toFixed(1)} MB</p> : null}
            <label className="block text-sm font-medium">Catalogue title
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" placeholder="Enter the film or episode title" />
            </label>
            <label className="block text-sm font-medium">Type
              <select value={kind} onChange={(e) => setKind(e.target.value as "movie" | "series")} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2">
                <option value="movie">Film</option>
                <option value="series">Series episode</option>
              </select>
            </label>
            {kind === "series" ? (
              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-3 text-sm font-medium">Series name
                  <input value={seriesName} onChange={(e) => setSeriesName(e.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" />
                </label>
                <label className="text-sm">Season
                  <input type="number" min="1" value={season} onChange={(e) => setSeason(Math.max(1, Number(e.target.value)))} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" />
                </label>
                <label className="text-sm">Episode
                  <input type="number" min="1" value={episode} onChange={(e) => setEpisode(Math.max(1, Number(e.target.value)))} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" />
                </label>
              </div>
            ) : null}
            <Button onClick={start} disabled={!picked || !name.trim() || starting || saving || status.state === "uploading"}>
              {starting ? "Preparing upload…" : "Start background upload"}
            </Button>
            {status.state !== "idle" ? (
              <div className="space-y-2 rounded-lg bg-muted/40 p-3">
                <div className="flex justify-between text-sm"><span className="capitalize">{status.state}</span><span>{status.progress}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${status.progress}%` }} /></div>
                {status.error ? <p className="text-sm text-destructive">{status.error}</p> : null}
                {status.state === "uploading" ? <Button variant="outline" onClick={cancel}>Cancel upload</Button> : null}
                {status.state === "failed" ? <Button variant="outline" onClick={resume}>Resume upload</Button> : null}
                {saving ? <p className="text-xs text-muted-foreground">Saving the uploaded video to the catalogue…</p> : null}
                {status.state === "complete" ? <p className="text-sm text-green-700">Transfer complete. The video is saved as a draft in your catalogue.</p> : null}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </StaffGate>
  );
}
