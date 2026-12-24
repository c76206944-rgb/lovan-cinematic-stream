import { createServerFn } from "@tanstack/react-start";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type StoredTrack = { lang: string; label: string; path: string };
export type PlayableTrack = { lang: string; label: string; content: string };

const trackList = z.array(z.object({ lang: z.string(), label: z.string(), path: z.string() }));

const readTracks = (value: unknown): StoredTrack[] => {
  const parsed = trackList.safeParse(value);
  return parsed.success ? parsed.data : [];
};

/** Subtitle files for one title, as short lived links the player can read. */
export const getSubtitleTracks = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<PlayableTrack[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("catalog_titles")
      .select("subtitles, published, archived")
      .eq("id", data.id)
      .maybeSingle();
    if (!row || !row.published || row.archived) return [];
    const tracks = readTracks(row.subtitles);
    if (!tracks.length) return [];
    // Read private subtitle objects on the server and return their text.
    // Browser fetches of signed storage URLs can be blocked by CORS on mobile,
    // even though the video itself plays normally.
    const loaded = await Promise.all(tracks.map(async (track) => {
      const { data: file, error } = await supabaseAdmin.storage.from("media").download(track.path);
      if (error || !file) return null;
      const content = await file.text();
      if (!content.trim()) return null;
      return { lang: track.lang, label: track.label, content };
    }));
    return loaded.filter((track): track is PlayableTrack => track !== null);
  });

/** Only plain public web addresses: no local, private or raw internal hosts. */
function isSafePublicUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "80" && url.port !== "443") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") || host.includes(":")) return false;
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/.test(host)) return false;
  if (/^\d+(\.\d+){3}$/.test(host)) return false;
  return true;
}

async function requireStaff(context: { supabase: unknown; userId: string }) {
  const client = context.supabase as {
    rpc: (n: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }>;
  };
  // Call rpc on the client itself so it keeps its internal reference.
  const { data: staff } = await client.rpc("is_staff", { _user_id: context.userId });
  if (!staff) throw new Error("Forbidden");
}


/** Staff list of the subtitle files saved on a title. */
export const listSubtitleTracks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<StoredTrack[]> => {
    await requireStaff(context);
    const { data: row } = await context.supabase
      .from("catalog_titles")
      .select("subtitles")
      .eq("id", data.id)
      .maybeSingle();
    return readTracks(row?.subtitles);
  });

const SaveInput = z.object({
  id: z.string().uuid(),
  lang: z.string().trim().min(2).max(12),
  label: z.string().trim().min(1).max(60),
  vtt: z.string().min(10).max(2_000_000),
});

/** Saves a subtitle file against a title. */
export const saveSubtitleTrack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SaveInput.parse(input))
  .handler(async ({ data, context }): Promise<StoredTrack[]> => {
    await requireStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const raw = data.vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
    // SRT files use commas in timestamps; WebVTT needs dots.
    const body = raw.startsWith("WEBVTT")
      ? raw
      : `WEBVTT\n\n${raw.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")}`;
    const path = `subtitles/${data.id}-${data.lang}.vtt`;
    const { error } = await supabaseAdmin.storage
      .from("media")
      .upload(path, new Blob([body], { type: "text/vtt" }), { contentType: "text/vtt", upsert: true });
    if (error) throw new Error(error.message);

    const { data: row } = await supabaseAdmin
      .from("catalog_titles")
      .select("subtitles")
      .eq("id", data.id)
      .maybeSingle();
    const tracks = readTracks(row?.subtitles).filter((t) => t.lang !== data.lang);
    const next = [...tracks, { lang: data.lang, label: data.label, path }];
    const { error: saveError } = await supabaseAdmin
      .from("catalog_titles")
      .update({ subtitles: next })
      .eq("id", data.id);
    if (saveError) throw new Error(saveError.message);
    return next;
  });

/** Removes one subtitle language from a title. */
export const removeSubtitleTrack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), lang: z.string().min(2).max(12) }).parse(input))
  .handler(async ({ data, context }): Promise<StoredTrack[]> => {
    await requireStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("catalog_titles")
      .select("subtitles")
      .eq("id", data.id)
      .maybeSingle();
    const tracks = readTracks(row?.subtitles);
    const gone = tracks.find((t) => t.lang === data.lang);
    const next = tracks.filter((t) => t.lang !== data.lang);
    if (gone) await supabaseAdmin.storage.from("media").remove([gone.path]);
    await supabaseAdmin.from("catalog_titles").update({ subtitles: next }).eq("id", data.id);
    return next;
  });

const TranslateInput = z.object({
  id: z.string().uuid(),
  fromLang: z.string().min(2).max(12),
  toLang: z.string().min(2).max(12),
  toLabel: z.string().trim().min(1).max(60),
});

/** Translates an existing subtitle file into another language, keeping the timings. */
export const translateSubtitleTrack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TranslateInput.parse(input))
  .handler(async ({ data, context }): Promise<StoredTrack[]> => {
    await requireStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("catalog_titles")
      .select("subtitles")
      .eq("id", data.id)
      .maybeSingle();
    const tracks = readTracks(row?.subtitles);
    const source = tracks.find((t) => t.lang === data.fromLang);
    if (!source) throw new Error("That subtitle language is not saved on this title.");

    const file = await supabaseAdmin.storage.from("media").download(source.path);
    if (file.error || !file.data) throw new Error("The subtitle file could not be read.");
    const text = await file.data.text();
    if (text.length > 120_000) throw new Error("This subtitle file is too long to translate in one go.");

    const { pickModel } = await import("@/lib/ai-model.server");
    const ai = pickModel("low");
    void createOpenAI;

    const result = streamText({
      model: ai.model,
      system: [
        "You are a professional subtitle translator producing English subtitles for film and television.",
        "Return only a valid WebVTT file. Keep the WEBVTT header, every cue, every timestamp and the cue order exactly as given. Never merge, split, drop or add cues.",
        "Translate only the spoken text lines into natural, correct, everyday English with proper spelling, grammar and punctuation.",
        "Keep the meaning and tone of each line. Keep personal names, place names and honorifics in their established English form.",
        "Keep line breaks within a cue short and readable. If a line is already English, correct obvious errors and keep it.",
        "No notes, no explanations, no code fences.",
      ].join(" "),
      prompt: `Translate the subtitle text into English.\n\n${text}`,
      providerOptions: ai.providerOptions,
    });

    let translated = (await result.text).trim();
    translated = translated.replace(/^```[a-z]*\n?/i, "").replace(/```$/, "").trim();
    if (!translated.startsWith("WEBVTT")) translated = `WEBVTT\n\n${translated}`;

    const path = `subtitles/${data.id}-${data.toLang}.vtt`;
    const { error } = await supabaseAdmin.storage
      .from("media")
      .upload(path, new Blob([translated], { type: "text/vtt" }), { contentType: "text/vtt", upsert: true });
    if (error) throw new Error(error.message);

    const next = [...tracks.filter((t) => t.lang !== data.toLang), { lang: data.toLang, label: data.toLabel, path }];
    await supabaseAdmin.from("catalog_titles").update({ subtitles: next }).eq("id", data.id);
    return next;
  });

/** Uploads a staff-selected poster into the same storage used by the public catalogue. */
export const uploadPosterFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    name: z.string().trim().min(1).max(180),
    type: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
    base64: z.string().min(1).max(28_000_000),
  }).parse(input))
  .handler(async ({ data, context }): Promise<{ path: string; width: number; height: number }> => {
    await requireStaff(context);
    const binary = atob(data.base64);
    if (binary.length > 20_000_000) throw new Error("That picture is too large. Maximum size is 20 MB.");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const size = (await import("@/lib/image-size")).readImageSize(bytes.slice(0, 64_000));
    const width = size?.width ?? 0;
    const height = size?.height ?? 0;
    if (!width || !height || width < 400 || height < 600) {
      throw new Error("Posters must be a valid image at least 400 by 600 pixels.");
    }
    const ext = data.type === "image/png" ? "png" : data.type === "image/webp" ? "webp" : data.type === "image/gif" ? "gif" : "jpg";
    const path = `posters/${Date.now()}-${data.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100)}.${ext}`;
    const { b2Configured, r2Put } = await import("@/lib/r2.server");
    if (b2Configured()) {
      await r2Put(`b2/${path}`, bytes.buffer as ArrayBuffer, data.type);
    } else {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin.storage.from("media").upload(path, bytes, { contentType: data.type, upsert: false });
      if (error) throw new Error(error.message);
    }
    return { path, width, height };
  });

/** Returns a short-lived preview URL for a stored poster. */
export const getPosterPreviewUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ path: z.string().min(1).max(500).regex(/^posters\/[a-zA-Z0-9._-]+$/) }).parse(input))
  .handler(async ({ data, context }): Promise<string> => {
    await requireStaff(context);
    const { b2Configured, presign } = await import("@/lib/r2.server");
    if (b2Configured()) return presign("GET", `b2/${data.path}`, 60 * 60);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage.from("media").createSignedUrl(data.path, 60 * 60);
    if (error || !signed?.signedUrl) throw new Error("The poster preview could not be loaded.");
    return signed.signedUrl;
  });

/** Copies a picture from a web address into the private media store. */
export const importPosterFromUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ url: z.string().url() }).parse(input))
  .handler(async ({ data, context }): Promise<{ path: string; width: number; height: number }> => {
    await requireStaff(context);
    const { upgradePosterUrl } = await import("@/lib/poster-source");
    const { readImageSize } = await import("@/lib/image-size");

    let best: { bytes: ArrayBuffer; type: string; width: number; height: number } | null = null;
    let lastError = "That picture link could not be opened.";

    for (const candidate of upgradePosterUrl(data.url)) {
      try {
        if (!isSafePublicUrl(candidate)) {
          lastError = "That picture link is not allowed.";
          continue;
        }
        const response = await fetch(candidate, { redirect: "error" });
        if (!response.ok) continue;
        const type = response.headers.get("content-type") ?? "image/jpeg";
        if (!type.startsWith("image/")) {
          lastError = "That link is not a picture.";
          continue;
        }
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > 20_000_000) {
          lastError = "That picture is too large.";
          continue;
        }
        const size = readImageSize(new Uint8Array(bytes.slice(0, 64_000)));
        const width = size?.width ?? 0;
        const height = size?.height ?? 0;
        if (!best || width * height > best.width * best.height) {
          best = { bytes, type, width, height };
        }
        // A good sized poster is enough, no need to try the rest.
        if (width >= 1000 && height >= 1400) break;
      } catch {
        continue;
      }
    }

    if (!best) throw new Error(lastError);
    if (best.width && best.height && (best.width < 400 || best.height < 600)) {
      throw new Error(
        `That picture is only ${best.width} by ${best.height} and too small for a poster. Look for a larger one.`,
      );
    }

    const ext = best.type.includes("png") ? "png" : best.type.includes("webp") ? "webp" : "jpg";
    const path = `posters/${Date.now()}-web.${ext}`;
    const { b2Configured, r2Put } = await import("@/lib/r2.server");
    if (b2Configured()) {
      await r2Put(`b2/${path}`, best.bytes, best.type);
    } else {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin.storage
        .from("media")
        .upload(path, new Blob([best.bytes], { type: best.type }), { contentType: best.type, upsert: false });
      if (error) throw new Error(error.message);
    }
    return { path, width: best.width, height: best.height };
  });

export type SubtitleMatch = { fileId: number; release: string; downloads: number; hearingImpaired: boolean };

const OS_BASE = "https://api.opensubtitles.com/api/v1";
const osHeaders = () => {
  const key = process.env["OPENSUBTITLES_API_KEY"];
  if (!key) throw new Error("Subtitle search is not set up yet. Add the OpenSubtitles key first.");
  return { "Api-Key": key, "User-Agent": "LOVAN v1.0", Accept: "application/json", "Content-Type": "application/json" };
};

/** Searches OpenSubtitles for English subtitles matching a title, year, season and episode. */
export const searchSubtitlesOnline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      query: z.string().trim().min(1).max(200),
      year: z.number().int().min(1900).max(2100).nullable(),
      season: z.number().int().min(0).max(100).nullable(),
      episode: z.number().int().min(0).max(2000).nullable(),
    }).parse(input),
  )
  .handler(async ({ data, context }): Promise<SubtitleMatch[]> => {
    await requireStaff(context);
    const params = new URLSearchParams({ query: data.query, languages: "en", order_by: "download_count" });
    if (data.year) params.set("year", String(data.year));
    if (data.season) params.set("season_number", String(data.season));
    if (data.episode) params.set("episode_number", String(data.episode));
    params.set("query", data.query.toLowerCase());
    params.sort();
    const res = await fetch(`${OS_BASE}/subtitles?${params}`, { headers: osHeaders() });
    if (!res.ok) throw new Error(`Subtitle search failed (${res.status}).`);
    const body = (await res.json()) as {
      data?: { attributes?: { release?: string; download_count?: number; hearing_impaired?: boolean; files?: { file_id: number; file_name?: string }[] } }[];
    };
    return (body.data ?? [])
      .map((d) => {
        const a = d.attributes ?? {};
        const f = a.files?.[0];
        if (!f) return null;
        return { fileId: f.file_id, release: a.release || f.file_name || "Unnamed release", downloads: a.download_count ?? 0, hearingImpaired: Boolean(a.hearing_impaired) };
      })
      .filter((m): m is SubtitleMatch => Boolean(m))
      .slice(0, 12);
  });

/** Downloads a chosen OpenSubtitles file and returns its text for review before saving. */
export const fetchOnlineSubtitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ fileId: z.number().int().positive() }).parse(input))
  .handler(async ({ data, context }): Promise<{ text: string }> => {
    await requireStaff(context);
    const res = await fetch(`${OS_BASE}/download`, { method: "POST", headers: osHeaders(), body: JSON.stringify({ file_id: data.fileId, sub_format: "srt" }) });
    if (!res.ok) throw new Error(res.status === 406 ? "Today's free download limit is used up. Try again tomorrow." : `Download failed (${res.status}).`);
    const { link } = (await res.json()) as { link?: string };
    if (!link) throw new Error("No download link was returned.");
    const file = await fetch(link);
    if (!file.ok) throw new Error("The subtitle file could not be downloaded.");
    const { decodeSubtitleBytes } = await import("@/lib/subtitle-file");
    return { text: decodeSubtitleBytes(new Uint8Array(await file.arrayBuffer())) };
  });


const ViewerSubtitleInput = z.object({ titleId: z.string().uuid() });

async function getPublishedSubtitleTitle(titleId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row, error } = await supabaseAdmin.from("catalog_titles")
    .select("id, name, kind, year, series_name, season, episode, published, archived")
    .eq("id", titleId).maybeSingle();
  if (error || !row || !row.published || row.archived) throw new Error("This title is not available for subtitle search.");
  return row;
}

/** Viewer search is limited to the exact published title being watched. */
export const searchViewerSubtitles = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => ViewerSubtitleInput.parse(input))
  .handler(async ({ data }): Promise<SubtitleMatch[]> => {
    const row = await getPublishedSubtitleTitle(data.titleId);
    const query = row.kind === "series" ? (row.series_name || row.name) : row.name;
    const params = new URLSearchParams({ query, languages: "en", order_by: "download_count" });
    if (row.kind !== "series" && row.year) params.set("year", String(row.year));
    if (row.kind === "series" && row.season != null) params.set("season_number", String(row.season));
    if (row.kind === "series" && row.episode != null) params.set("episode_number", String(row.episode));
    const res = await fetch(`${OS_BASE}/subtitles?${params}`, { headers: osHeaders(), signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Subtitle search failed (${res.status}).`);
    const body = await res.json() as { data?: { attributes?: { release?: string; download_count?: number; hearing_impaired?: boolean; files?: { file_id: number; file_name?: string }[] } }[] };
    return (body.data ?? []).map((d) => {
      const a = d.attributes ?? {}, file = a.files?.[0];
      return file ? { fileId: file.file_id, release: a.release || file.file_name || "Subtitle release", downloads: a.download_count ?? 0, hearingImpaired: Boolean(a.hearing_impaired) } : null;
    }).filter((m): m is SubtitleMatch => Boolean(m)).slice(0, 10);
  });

/** Download only a file that appears in a fresh search for this published title. */
export const downloadViewerSubtitle = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ titleId: z.string().uuid(), fileId: z.number().int().positive() }).parse(input))
  .handler(async ({ data }): Promise<{ text: string }> => {
    const row = await getPublishedSubtitleTitle(data.titleId);
    const query = row.kind === "series" ? (row.series_name || row.name) : row.name;
    const params = new URLSearchParams({ query, languages: "en" });
    if (row.kind !== "series" && row.year) params.set("year", String(row.year));
    if (row.kind === "series" && row.season != null) params.set("season_number", String(row.season));
    if (row.kind === "series" && row.episode != null) params.set("episode_number", String(row.episode));
    const check = await fetch(`${OS_BASE}/subtitles?${params}`, { headers: osHeaders(), signal: AbortSignal.timeout(12000) });
    if (!check.ok) throw new Error("Could not verify that subtitle. Search again.");
    const found = await check.json() as { data?: { attributes?: { files?: { file_id: number }[] } }[] };
    if (!(found.data ?? []).some((item) => item.attributes?.files?.some((file) => file.file_id === data.fileId))) {
      throw new Error("That subtitle does not match this title. Search again.");
    }
    const res = await fetch(`${OS_BASE}/download`, { method: "POST", headers: osHeaders(), body: JSON.stringify({ file_id: data.fileId, sub_format: "srt" }), signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(res.status === 406 ? "OpenSubtitles' download limit has been reached. Try later." : `Subtitle download failed (${res.status}).`);
    const { link } = await res.json() as { link?: string };
    if (!link) throw new Error("No subtitle download link was returned.");
    const file = await fetch(link, { signal: AbortSignal.timeout(15000) });
    if (!file.ok) throw new Error("The subtitle file could not be downloaded.");
    const { decodeSubtitleBytes } = await import("@/lib/subtitle-file");
    const text = decodeSubtitleBytes(new Uint8Array(await file.arrayBuffer()));
    if (!text.trim() || text.length > 2_000_000) throw new Error("This subtitle file is empty or too large.");
    return { text };
  });
