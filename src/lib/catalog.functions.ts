export function inferStreamStatus(
  explicitStatus?: "self_hosted" | "stream_only" | "coming_soon",
  videoPath?: string | null,
  published?: boolean,
): "self_hosted" | "stream_only" | "coming_soon" {
  if (explicitStatus) {
    if (explicitStatus === "self_hosted" && !videoPath && published) {
      return "stream_only";
    }
    return explicitStatus;
  }
  if (videoPath) return "self_hosted";
  return "stream_only";
}

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { readImageSize } from "./image-size";


type Ctx = { supabase: any; userId: string };

const duplicateFields = "id, name, kind, series_name, season, episode, year, published, archived";

function existingSummary(row: any) {
  return {
    id: row.id as string,
    name: row.name as string,
    kind: row.kind as "movie" | "series",
    seriesName: (row.series_name ?? "") as string,
    season: row.season as number | null,
    episode: row.episode as number | null,
    year: row.year as number,
    published: Boolean(row.published),
    archived: Boolean(row.archived),
  };
}

async function assertStaff(context: Ctx) {
  const { data } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
  if (!data) throw new Error("Only studio staff can do this.");
}

const list = (max: number) => z.array(z.string().trim().min(1).max(80)).max(max);

const TitleInput = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1, "Title name is required.").max(200),
    kind: z.enum(["movie", "series"]),
    series_name: z.string().trim().max(200).default(""),
    season: z.number().int().min(1).max(100).nullable().default(null),
    episode: z.number().int().min(1).max(1000).nullable().default(null),
    episode_title: z.string().trim().max(200).default(""),
    synopsis: z.string().trim().max(4000).default(""),
    genres: list(10).default([]),
    cast_members: list(20),
    director: z.string().trim().max(120),
    country: z.string().trim().max(80).default(""),
    language: z.string().trim().max(80).default(""),
    runtime: z.string().trim().max(40),
    maturity: z.string().trim().max(20).default(""),
    year: z.number().int().min(1800).max(3000).default(new Date().getFullYear()),
    premium: z.boolean(),
    published: z.boolean(),
    ad_enabled: z.boolean(),
    ad_placements: z.array(z.enum(["pre_roll", "mid_roll", "post_roll", "banner", "sponsored_card"])).max(5),
    ad_cues: z.string().trim().max(500).default(""),
    ad_notes: z.string().trim().max(2000),
    video_path: z.string().regex(/^((r2|b2)\/)?videos\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/).nullable().optional(),
    poster_url: z.string().regex(/^posters\/[A-Za-z0-9._-]+$/).nullable().optional(),
    trailer_url: z.string().trim().max(500).nullable().default(null).refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"].includes(url.hostname)) return false;
        return (url.pathname === "/watch" && Boolean(url.searchParams.get("v"))) ||
          /^\/(embed|shorts)\/[A-Za-z0-9_-]{6,}/.test(url.pathname) ||
          (url.hostname === "youtu.be" && /^\/[A-Za-z0-9_-]{6,}/.test(url.pathname));
      } catch { return false; }
    }, "Use a valid YouTube trailer URL."),
    offline_allowed: z.boolean().optional(),
    tmdb_id: z.number().int().positive().nullable().optional(),
    imdb_id: z.string().regex(/^tt\d{7,10}$/i).nullable().optional(),
    // Optional so metadata-only updates can leave an existing title status unchanged.
    stream_status: z.enum(["self_hosted", "stream_only", "coming_soon"]).optional(),
    translated_for_uganda: z.boolean().optional(),
    upload_key: z.string().uuid().optional(),
    // Copy this poster to other episodes of the same series that have no poster yet.
    apply_series_poster: z.boolean().optional(),
    // Size of the file on the uploader's computer. When given, the stored video must match it.
    expected_bytes: z.number().int().positive().optional(),
  }).superRefine((data, ctx) => {
    if (data.kind === "series") {
      if (!data.series_name.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["series_name"], message: "Series name is required for an episode." });
      }
      if (data.season === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["season"], message: "Season number is required for an episode." });
      }
      if (data.episode === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["episode"], message: "Episode number is required for an episode." });
      }
    }
  });

async function objectInfo(context: Ctx, path: string) {
  if (path.match(/^(r2|b2)\//)) {
    const r2 = await import("./r2.server");
    const info = await r2.r2Head(r2.r2Key(path));
    if (!info) throw new Error(`Uploaded file not found: ${path}`);
    return info;
  }
  const { data, error } = await context.supabase.storage.from("media").info(path);
  if (error || !data) throw new Error(`Uploaded file not found: ${path}`);
  return {
    size: Number(data.size ?? data.metadata?.size ?? 0),
    mimetype: String(data.contentType ?? data.metadata?.mimetype ?? ""),
  };
}

function mb(n: number) {
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function sizeMismatchMessage(stored: number, expected: number) {
  return `The stored video is ${mb(stored)} but the original file is ${mb(expected)} (${stored} of ${expected} bytes). The upload did not finish, so the film would stop part way. Upload it again.`;
}

async function posterHead(context: Ctx, path: string) {
  // Only the first 256 KB is needed to read image dimensions.
  const { data, error } = await context.supabase.storage.from("media").createSignedUrl(path, 60);
  if (error || !data) throw new Error("Could not read the poster.");
  const res = await fetch(data.signedUrl, { headers: { Range: "bytes=0-262143" } });
  if (!res.ok) throw new Error("Could not read the poster.");
  return new Uint8Array(await res.arrayBuffer());
}

export const saveTitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const parsed = TitleInput.safeParse(input);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(" "));
    return parsed.data;
  })
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const extra: Record<string, unknown> = {};

    // Retried saves reuse the same upload key, so a second attempt returns the first record.
    if (!data.id && data.upload_key) {
      const { data: existing } = await context.supabase
        .from("catalog_titles").select(duplicateFields).eq("upload_key", data.upload_key).maybeSingle();
      if (existing) return { id: existing.id as string, duplicate: true, existing: existingSummary(existing) };
    }
    if (!data.id && data.tmdb_id) {
      const { data: byTmdb } = await context.supabase.from("catalog_titles").select(duplicateFields).eq("tmdb_id", data.tmdb_id).limit(1).maybeSingle();
      if (byTmdb) return { id: byTmdb.id as string, duplicate: true, existing: existingSummary(byTmdb) };
    }
    if (!data.id && data.imdb_id) {
      const { data: byImdb } = await context.supabase.from("catalog_titles").select(duplicateFields).eq("imdb_id", data.imdb_id).limit(1).maybeSingle();
      if (byImdb) return { id: byImdb.id as string, duplicate: true, existing: existingSummary(byImdb) };
    }
    if (!data.id) {
      let q = context.supabase.from("catalog_titles").select(duplicateFields).eq("kind", data.kind);
      q = data.kind === "series"
        ? q.ilike("series_name", data.series_name || data.name).eq("season", data.season ?? 0).eq("episode", data.episode ?? 0)
        : q.ilike("name", data.name).eq("year", data.year);
      const { data: clash } = await q.limit(1);
      if (clash && clash.length) {
        const existing = clash[0];
        if (existing) return { id: existing.id as string, duplicate: true, existing: existingSummary(existing) };
      }
    }

    // Security checks stay enforced: files must live in the expected private folders.
    if (data.video_path && !/^((r2|b2)\/)?videos\/[\w.\-]+$/.test(data.video_path)) throw new Error("Video path not allowed.");
    if (data.poster_url && !/^posters\/[\w.\-]+$/.test(data.poster_url)) throw new Error("Poster path not allowed.");
    // Recoverable metadata issues become warnings instead of errors.
    const warnings: string[] = [];
    if (!data.synopsis || data.synopsis.length < 20) warnings.push("Synopsis missing");
    if (!data.genres?.length) warnings.push("No genres");
    if (!data.country) warnings.push("No country");
    if (!data.language) warnings.push("No language");
    if (!data.poster_url) warnings.push("No poster");
    const streamStatus = inferStreamStatus(data.stream_status, data.video_path, data.published);
    if (data.published && !data.video_path && streamStatus === "self_hosted") {
      warnings.push("No video provided: stream status defaulted to stream online.");
    }
    // A video the uploader measured must be stored in full. This check is strict.
    if (data.video_path && data.expected_bytes) {
      const stored = await objectInfo(context, data.video_path).catch(() => null);
      if (!stored) throw new Error("The uploaded video could not be found in storage. Upload it again.");
      if (stored.size !== data.expected_bytes) {
        throw new Error(sizeMismatchMessage(stored.size, data.expected_bytes));
      }
    }
    // Lenient checks: record what we can, never refuse an upload.
    try {
      const [videoInfo, posterInfo, posterBytes] = await Promise.all([
        data.video_path ? objectInfo(context, data.video_path).catch(() => null) : null,
        data.poster_url ? objectInfo(context, data.poster_url).catch(() => null) : null,
        data.poster_url ? posterHead(context, data.poster_url).catch(() => null) : null,
      ]);
      if (videoInfo?.size) extra["video_bytes"] = videoInfo.size;
      const size = posterBytes ? readImageSize(posterBytes) : null;
      if (size) {
        extra["poster_width"] = size.width;
        extra["poster_height"] = size.height;
      }
      void posterInfo;
    } catch {
      /* ignore */
    }

    const { id, expected_bytes: _expected, apply_series_poster: applySeries, ...fields } = data;
    const fillSeries = async (selfId: string) => {
      if (!applySeries || data.kind !== "series" || !data.poster_url) return;
      const series = (data.series_name || data.name).trim();
      if (!series) return;
      await context.supabase
        .from("catalog_titles")
        .update({ poster_url: data.poster_url } as never)
        .eq("kind", "series")
        .ilike("series_name", series)
        .neq("id", selfId)
        .or("poster_url.is.null,poster_url.eq.");
    };
    const row: Record<string, any> = {
      ...fields,
      ...extra,
      stream_status: streamStatus,
      tmdb_id: data.tmdb_id ?? null,
      imdb_id: data.imdb_id ?? null,
      trailer_url: data.trailer_url ?? null,
      updated_at: new Date().toISOString(),
    };
    if (row["video_path"] === undefined) delete row["video_path"];
    if (row["poster_url"] === undefined) delete row["poster_url"];
    if (row["offline_allowed"] === undefined) delete row["offline_allowed"];
    if (row["upload_key"] === undefined || id) delete row["upload_key"];
    if (data.kind === "movie") {
      row["season"] = null;
      row["episode"] = null;
      row["series_name"] = "";
      row["episode_title"] = "";
    }

    if (id) {
      const { data: before } = await context.supabase.from("catalog_titles").select("video_path, poster_url, published, premium, ad_enabled, ad_placements, ad_cues, ad_notes, offline_allowed").eq("id", id).single();
      if (before) {
        const b = before as Record<string, any>;
        for (const key of ["published", "premium", "ad_enabled", "ad_placements", "ad_cues", "ad_notes", "offline_allowed"]) {
          if (row[key] === undefined && b[key] !== undefined) {
            row[key] = b[key];
          }
        }
      }
      const { error } = await context.supabase.from("catalog_titles").update(row as never).eq("id", id);
      if (error) throw new Error(error.message);
      // Retain replaced media objects. An edit should never silently destroy
      // the previous video or poster; cleanup belongs in a separate audited task.
      await fillSeries(id).catch(() => undefined);
      return { id, duplicate: false, existing: null, warnings };
    }
    const { data: inserted, error } = await context.supabase
      .from("catalog_titles")
      .insert({ ...row, created_by: context.userId } as never)
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505" && data.upload_key) {
        const { data: existing } = await context.supabase
            .from("catalog_titles").select(duplicateFields).eq("upload_key", data.upload_key).maybeSingle();
        if (existing) return { id: existing.id as string, duplicate: true, existing: existingSummary(existing) };
      }
      if (error.code === "23505") throw new Error("This title is already in the catalogue.");
      throw new Error(error.message);
    }
    return { id: inserted.id as string, duplicate: false, existing: null, warnings };
  });

export const setTitleStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), action: z.enum(["publish", "unpublish", "archive", "restore"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const patch: Record<string, any> =
      data.action === "publish"
        ? { published: true, archived: false }
        : data.action === "unpublish"
          ? { published: false }
          : data.action === "archive"
            ? { archived: true, published: false }
            : { archived: false };

    if (data.action === "publish") {
      const { data: row } = await context.supabase.from("catalog_titles").select("video_path, stream_status").eq("id", data.id).single();
      if (!row) throw new Error("Title not found.");
      if (!row.video_path && (!row.stream_status || row.stream_status === "self_hosted")) {
        patch["stream_status"] = "stream_only";
      }
    }
    const { error } = await context.supabase
      .from("catalog_titles")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    if (data.action === "publish") {
      try {
        const { postTitleToTelegram } = await import("./telegram.server");
        await postTitleToTelegram(context.supabase, data.id);
        return { ok: true, telegram: "posted" as string };
      } catch (e) {
        return { ok: true, telegram: e instanceof Error ? e.message : "failed" };
      }
    }
    return { ok: true };
  });

export const postToTelegram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { postTitleToTelegram } = await import("./telegram.server");
    return postTitleToTelegram(context.supabase, data.id);
  });

export const deleteTitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    // Permanently remove only the catalogue record. Video and poster objects
    // in Backblaze/Supabase Storage are intentionally left untouched.
    const { data: row, error } = await context.supabase
      .from("catalog_titles")
      .delete()
      .eq("id", data.id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Title not found or could not be deleted.");
    return { ok: true, deleted: true, mediaKept: true };
  });

export const getCatalogAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { data: rows, error } = await context.supabase
      .from("catalog_titles")
      .select("kind, published, archived, premium, ad_enabled, created_at, genres");
    if (error) throw new Error(error.message);
    const all = (rows ?? []) as { kind: string; published: boolean; archived: boolean; premium: boolean; ad_enabled: boolean; created_at: string; genres: string[] }[];
    const { data: storage } = await context.supabase.rpc("admin_storage_stats");

    const days: { day: string; count: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      days.push({ day: d, count: 0 });
    }
    const genreCounts: Record<string, number> = {};
    for (const r of all) {
      const d = r.created_at.slice(0, 10);
      const slot = days.find((x) => x.day === d);
      if (slot) slot.count++;
      for (const g of r.genres) genreCounts[g] = (genreCounts[g] ?? 0) + 1;
    }
    return {
      total: all.length,
      movies: all.filter((r) => r.kind === "movie").length,
      episodes: all.filter((r) => r.kind === "series").length,
      published: all.filter((r) => r.published && !r.archived).length,
      drafts: all.filter((r) => !r.published && !r.archived).length,
      archived: all.filter((r) => r.archived).length,
      premium: all.filter((r) => r.premium).length,
      withAds: all.filter((r) => r.ad_enabled).length,
      storage: ((storage ?? []) as { folder: string; files: number; bytes: number }[]).map((s) => ({
        folder: s.folder,
        files: Number(s.files),
        bytes: Number(s.bytes),
      })),
      activity: days,
      genres: Object.entries(genreCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, count]) => ({ name, count })),
    };
  });

/** Aggregate anonymous and signed-in playback events for the private Studio dashboard. */
export const getViewingAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const db = context.supabase as any;
    const { data, error } = await db
      .from("viewer_events")
      .select("visitor_id, viewer_type, event_name, title_id, title_name, content_type, episode_label, percent_watched, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20000);
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as {
      visitor_id: string;
      viewer_type: "guest" | "registered";
      event_name: string;
      title_id: string | null;
      title_name: string;
      content_type: "movie" | "episode";
      episode_label: string | null;
      percent_watched: number | null;
      created_at: string;
    }[];
    const starts = rows.filter((row) => row.event_name === "video_start");
    const completions = rows.filter((row) => row.event_name === "video_complete");
    const guests = new Set(starts.filter((row) => row.viewer_type === "guest").map((row) => row.visitor_id));
    const registered = new Set(starts.filter((row) => row.viewer_type === "registered").map((row) => row.visitor_id));
    const daily = Array.from({ length: 30 }, (_, index) => {
      const day = new Date(Date.now() - (29 - index) * 86400000).toISOString().slice(0, 10);
      return { day, plays: 0, completions: 0 };
    });
    const dailyByDay = new Map(daily.map((day) => [day.day, day]));
    const movieCounts = new Map<string, { id: string; name: string; plays: number }>();
    const seriesCounts = new Map<string, { id: string; name: string; plays: number }>();
    const episodeCounts = new Map<string, { id: string; name: string; plays: number }>();
    for (const row of rows) {
      const day = dailyByDay.get(row.created_at.slice(0, 10));
      if (day && row.event_name === "video_start") day.plays += 1;
      if (day && row.event_name === "video_complete") day.completions += 1;
      if (row.event_name !== "video_start") continue;
      if (row.content_type === "movie") {
        const key = row.title_id ?? row.title_name;
        const current = movieCounts.get(key) ?? { id: row.title_id ?? "", name: row.title_name || "Untitled", plays: 0 };
        current.plays += 1;
        movieCounts.set(key, current);
      } else {
        const seriesKey = row.title_name || "Untitled series";
        const series = seriesCounts.get(seriesKey) ?? { id: row.title_id ?? "", name: seriesKey, plays: 0 };
        series.plays += 1;
        seriesCounts.set(seriesKey, series);
        const episodeName = row.episode_label ? seriesKey + " · " + row.episode_label : seriesKey;
        const episodeKey = seriesKey + "|" + (row.episode_label ?? row.title_id ?? "");
        const episode = episodeCounts.get(episodeKey) ?? { id: row.title_id ?? "", name: episodeName, plays: 0 };
        episode.plays += 1;
        episodeCounts.set(episodeKey, episode);
      }
    }
    const sortTop = (map: Map<string, { id: string; name: string; plays: number }>) =>
      [...map.values()].sort((a, b) => b.plays - a.plays).slice(0, 10);
    const uniqueViewers = new Set(starts.map((row) => row.visitor_id));
    return {
      plays: starts.length,
      completions: completions.length,
      guestViewers: guests.size,
      registeredViewers: registered.size,
      uniqueViewers: uniqueViewers.size,
      completionRate: starts.length ? Math.round((completions.length / starts.length) * 100) : 0,
      daily,
      topMovies: sortTop(movieCounts),
      topSeries: sortTop(seriesCounts),
      topEpisodes: sortTop(episodeCounts),
      eventRows: rows.length,
    };
  });

/** Apply the same changes to many titles at once (any mix of films and series). */
export const bulkUpdateTitles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      ids: z.array(z.string().uuid()).min(1).max(500),
      fields: z.object({
        series_name: z.string().trim().max(200).optional(),
        season: z.number().int().min(1).max(100).optional(),
        add_genres: list(3).optional(),
        country: z.string().trim().max(80).optional(),
        language: z.string().trim().max(80).optional(),
        maturity: z.string().trim().max(20).optional(),
        year: z.number().int().min(1880).max(2100).optional(),
        premium: z.boolean().optional(),
        offline_allowed: z.boolean().optional(),
        published: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { add_genres, ...rest } = data.fields;
    const { data: rows, error: readErr } = await context.supabase
      .from("catalog_titles").select("id, kind, video_path, stream_status, genres").in("id", data.ids);
    if (readErr) throw new Error(readErr.message);
    let updated = 0;
    let noVideo = 0;
    for (const row of (rows ?? []) as { id: string; kind: string; video_path: string | null; stream_status: "self_hosted" | "stream_only" | "coming_soon" | null; genres: string[] | null }[]) {
      const patch: Record<string, unknown> = { ...rest, updated_at: new Date().toISOString() };
      if (row.kind !== "series") { delete patch["series_name"]; delete patch["season"]; }
      if (add_genres?.length) patch["genres"] = Array.from(new Set([...(row.genres ?? []), ...add_genres])).slice(0, 3);
      if (rest.published && !row.video_path && row.stream_status === "self_hosted") { delete patch["published"]; noVideo++; }
      if (rest.published) patch["archived"] = false;
      if (rest.archived) patch["published"] = false;
      const { error } = await context.supabase.from("catalog_titles").update(patch as never).eq("id", row.id);
      if (error) throw new Error(error.message);
      updated++;
    }
    return { updated, noVideo };
  });


export const createUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ path: z.string().regex(/^videos\/[A-Za-z0-9._-]+$/, "Invalid file path.") }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("media")
      .createSignedUploadUrl(data.path, { upsert: true });
    if (error || !signed) throw new Error(error?.message ?? "Could not prepare the upload.");
    return { signedUrl: signed.signedUrl, path: signed.path };
  });

/**
 * Compares the stored video with the size of the file on the uploader's computer.
 * On a mismatch the incomplete object is removed so it can never be published.
 */
export const verifyUploadedSize = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        path: z.string().regex(/^((r2|b2)\/)?videos\/[A-Za-z0-9._-]+$/, "Invalid file path."),
        expectedBytes: z.number().int().positive(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    if (data.path.match(/^(r2|b2)\//)) {
      const r2 = await import("./r2.server");
      const key = r2.r2Key(data.path);
      const head = await r2.r2Head(key);
      if (!head) throw new Error("The uploaded video could not be found in storage. Upload it again.");
      if (head.size !== data.expectedBytes) {
        await r2.r2Delete(key).catch(() => undefined);
        throw new Error(sizeMismatchMessage(head.size, data.expectedBytes));
      }
      return { ok: true as const, storedBytes: head.size };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Storage can take a moment to list a finished upload, so look a few times before giving up.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let info: any = null;
    for (let attempt = 0; attempt < 4 && !info; attempt += 1) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
      const res = await supabaseAdmin.storage.from("media").info(data.path);
      if (!res.error && res.data) info = res.data;
    }
    if (!info) {
      throw new Error("The uploaded video could not be found in storage. Upload it again.");
    }
    const stored = Number(info.size ?? info.metadata?.size ?? 0);
    if (stored !== data.expectedBytes) {
      await supabaseAdmin.storage.from("media").remove([data.path]);
      throw new Error(sizeMismatchMessage(stored, data.expectedBytes));
    }
    return { ok: true as const, storedBytes: stored };
  });

/* ---------- Cloudflare R2 video uploads (private bucket, signed links) ---------- */

const R2Path = z.string().regex(/^(r2|b2)\/videos\/[A-Za-z0-9._-]+$/, "Invalid file path.");

export const getVideoStorage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const r2 = await import("./r2.server");
    return { r2: r2.r2Configured(), prefix: r2.uploadPrefix() };
  });

export const startR2Upload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ path: R2Path, contentType: z.string().max(100) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const r2 = await import("./r2.server");
    const uploadId = await r2.r2StartMultipart(r2.r2Key(data.path), data.contentType || "video/mp4");
    return { uploadId };
  });

export const signR2Parts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      path: R2Path,
      uploadId: z.string().min(1).max(1024),
      partNumbers: z.array(z.number().int().min(1).max(10000)).min(1).max(50),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const r2 = await import("./r2.server");
    const key = r2.r2Key(data.path);
    const urls = await Promise.all(
      data.partNumbers.map(async (n) => ({
        partNumber: n,
        url: await r2.presign("PUT", key, 60 * 60 * 6, { partNumber: String(n), uploadId: data.uploadId }),
      })),
    );
    return { urls };
  });

export const completeR2Upload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      path: R2Path,
      uploadId: z.string().min(1).max(1024),
      parts: z.array(z.object({ partNumber: z.number().int().min(1).max(10000), etag: z.string().min(1).max(200) })).min(1).max(10000),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const r2 = await import("./r2.server");
    await r2.r2CompleteMultipart(r2.r2Key(data.path), data.uploadId, data.parts);
    return { ok: true as const };
  });

export const abortR2Upload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ path: R2Path, uploadId: z.string().min(1).max(1024) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const r2 = await import("./r2.server");
    await r2.r2AbortMultipart(r2.r2Key(data.path), data.uploadId);
    return { ok: true as const };
  });
