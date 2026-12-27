import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { normalizeTitleKey, type Title } from "@/data/titles";

const fields =
  "id, name, kind, year, country, language, genres, runtime, maturity, synopsis, director, cast_members, poster_url, trailer_url, series_name, season, episode, episode_title, video_path, video_bytes, offline_allowed, stream_status, tmdb_id, imdb_id, created_at, translated_for_uganda";

export function mapCatalogStreamFields(r: {
  video_path?: string | null;
  stream_status?: "self_hosted" | "stream_only" | "coming_soon" | null;
}): {
  streamStatus: "self_hosted" | "stream_only" | "coming_soon";
  hasVideo: boolean;
  canDownload: boolean;
} {
  // A stored MP4 is the authoritative playback source, even if an older row
  // still has stream_status set to stream_only.
  const isYoCinema = Boolean(r.video_path?.startsWith("yocinema|"));
  const streamStatus = isYoCinema ? "stream_only" : (r.video_path ? "self_hosted" : (r.stream_status ?? "stream_only"));
  const hasVideo = Boolean(r.video_path) && !isYoCinema && streamStatus === "self_hosted";
  return {
    streamStatus,
    hasVideo,
    canDownload: hasVideo,
  };
}

/** Every published title, with short lived poster links. Storage paths are never returned. */
async function getViewerAccess(accessToken?: string): Promise<{ countryCode: string; staff: boolean }> {
  if (!accessToken) return { countryCode: "ZZ", staff: false };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
  const userId = authData.user?.id;
  if (authError || !userId) return { countryCode: "ZZ", staff: false };
  const [{ data: profile }, { data: staffRole, error: staffError }] = await Promise.all([
    supabaseAdmin.from("profiles").select("country_code").eq("user_id", userId).maybeSingle(),
    // is_staff() depends on auth.uid(), which is empty in a service-role RPC.
    // The access token above has already been verified, so check the role row
    // directly using that verified user ID.
    supabaseAdmin.from("user_roles").select("user_id").eq("user_id", userId).limit(1).maybeSingle(),
  ]);
  return {
    countryCode: String(profile?.country_code ?? authData.user.user_metadata?.["country_code"] ?? "ZZ").toUpperCase(),
    staff: !staffError && Boolean(staffRole),
  };
}

/** Published titles. Uganda translations are returned only to verified UG accounts and staff. */
export const getCatalog = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ accessToken: z.string().min(1).max(8192).optional() }).parse(input))
  .handler(async ({ data }): Promise<Title[]> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The database returns at most 1000 rows per request, so read the catalogue in pages.
    const PAGE = 1000;
    const rows: any[] = [];
    let reachedEnd = false;
    for (let from = 0; from < 20000; from += PAGE) {
      const { data, error } = await supabaseAdmin
        .from("catalog_titles")
        .select(fields)
        .eq("published", true)
        .eq("archived", false)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) {
        // Never return a partial catalogue: callers may cache it and make valid
        // titles appear to have vanished. Fail the whole request instead.
        console.error("[getCatalog] Database query failed:", error.message);
        throw new Error("Catalogue page could not be loaded.");
      }
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) {
        reachedEnd = true;
        break;
      }
    }
    if (!reachedEnd) {
      throw new Error("Catalogue exceeded the safe pagination limit; refusing to return an incomplete list.");
    }
    const viewer = await getViewerAccess(data.accessToken);
    // Enforce the regional restriction before any translated metadata or poster URL is returned.
    if (!viewer.staff && viewer.countryCode !== "UG") {
      rows.splice(0, rows.length, ...rows.filter((r) => !r.translated_for_uganda));
    }

    // Episodes without their own poster use the poster of another episode in the same series.
    const seriesPoster = new Map<string, { path: string; rank: number }>();
    for (const r of rows) {
      if (r.kind !== "series" || !r.poster_url) continue;
      const key = normalizeTitleKey(r.series_name || r.name);
      const rank = (r.season ?? 0) * 10000 + (r.episode ?? 0);
      const cur = seriesPoster.get(key);
      if (!cur || rank < cur.rank) seriesPoster.set(key, { path: r.poster_url, rank });
    }
    for (const r of rows) {
      if (r.kind === "series" && !r.poster_url) {
        const p = seriesPoster.get(normalizeTitleKey(r.series_name || r.name));
        if (p) r.poster_url = p.path;
      }
    }
    const paths = rows.map((r) => r.poster_url).filter((p): p is string => Boolean(p) && !/^https:\/\//.test(p!));
    const signed = new Map<string, string>();
    for (const r of rows) if (r.poster_url && /^https:\/\//.test(r.poster_url)) signed.set(r.poster_url, r.poster_url);
    const unique = Array.from(new Set(paths));
    const { b2Configured, presign } = await import("./r2.server");

    if (b2Configured()) {
      // New uploads made before Backblaze was configured may still live in
      // Supabase Storage. Check the B2 object before signing; if it is absent,
      // issue a Supabase signed URL for that same stored path.
      const { r2Head } = await import("./r2.server");
      for (let i = 0; i < unique.length; i += 100) {
        const chunk = unique.slice(i, i + 100);
        const results = await Promise.all(
          chunk.map(async (path) => {
            try {
              const exists = await r2Head(`b2/${path}`);
              if (exists) return [path, await presign("GET", `b2/${path}`, 60 * 60 * 6)] as const;
              return null;
            } catch (storageError) {
              console.warn("[getCatalog] Backblaze poster check warning:", storageError);
              return null;
            }
          }),
        );
        for (const result of results) if (result) signed.set(result[0], result[1]);
      }
      const missing = unique.filter((path) => !signed.has(path));
      for (let i = 0; i < missing.length; i += 200) {
        try {
          const { data: urls, error } = await supabaseAdmin.storage.from("media").createSignedUrls(missing.slice(i, i + 200), 60 * 60 * 6);
          if (error) console.warn("[getCatalog] Supabase poster fallback warning:", error.message);
          for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
        } catch (storageError) {
          console.warn("[getCatalog] Supabase poster fallback warning:", storageError);
        }
      }
    } else {
      // Keep the Supabase storage path as a fallback for deployments that have not moved posters to B2.
      for (let i = 0; i < unique.length; i += 200) {
        try {
          const { data: urls, error } = await supabaseAdmin.storage.from("media").createSignedUrls(unique.slice(i, i + 200), 60 * 60 * 6);
          if (error) console.warn("[getCatalog] Storage signed URLs warning:", error.message);
          for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
        } catch (storageError) {
          console.warn("[getCatalog] Storage signed URLs warning:", storageError);
        }
      }
    }
    return rows.map((r) => ({
      id: r.id,
      name: r.kind === "series" ? r.series_name || r.name : r.name,
      year: r.year,
      kind: r.kind === "series" ? "series" : "movie",
      country: r.country ?? "",
      language: r.language ?? "",
      genres: r.genres ?? [],
      runtime: r.runtime ?? "",
      maturity: r.maturity ?? "",
      image: (r.poster_url && signed.get(r.poster_url)) || "",
      trailerUrl: r.trailer_url ?? null,
      synopsis: r.synopsis ?? "",
      director: r.director ?? "",
      cast: r.cast_members ?? [],
      seriesName: r.series_name || r.name,
      season: r.season,
      episode: r.episode,
      episodeTitle: r.episode_title || (r.kind === "series" ? r.name : ""),
      hasVideo: mapCatalogStreamFields(r).hasVideo,
      canDownload: mapCatalogStreamFields(r).canDownload,
      streamStatus: mapCatalogStreamFields(r).streamStatus,
      tmdbId: r.tmdb_id ?? null,
      imdbId: r.imdb_id ?? null,
      translatedForUganda: Boolean(r.translated_for_uganda),
      addedAt: r.created_at,
      bytes: r.video_bytes ?? null,
    }));
  } catch (err) {
    console.error("[getCatalog] Catalogue load failed:", err);
    // Propagate failure so the client keeps its last known-good cache rather
    // than treating a server/database problem as an empty catalogue.
    throw new Error("LOVAN catalogue is temporarily unavailable.");
  }
});


/**
 * Resolve missing external-player identifiers from a title's exact name and year.
 * This is a read-only lookup: it does not alter catalogue records.
 */
export const resolveExternalStreamIds = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({
    title: z.string().trim().min(1).max(180),
    year: z.number().int().min(1888).max(2100).nullable().optional(),
    kind: z.enum(["movie", "series"]).default("movie"),
  }).parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env["TMDB_API_KEY"];
    if (!apiKey) throw new Error("External title lookup is temporarily unavailable.");
    const type = data.kind === "series" ? "tv" : "movie";
    const rawTitle = data.title.trim();
    const yearInTitle = rawTitle.match(/^(.*?)\s*(?:\(\s*((?:18|19|20|21)\d{2})\s*\)|\[\s*((?:18|19|20|21)\d{2})\s*\]|\s+((?:18|19|20|21)\d{2}))$/);
    const cleanTitle = (yearInTitle?.[1] ?? rawTitle).trim();
    const requestedYear = data.year ?? (yearInTitle?.[2] ?? yearInTitle?.[3] ?? yearInTitle?.[4] ? Number(yearInTitle[2] ?? yearInTitle[3] ?? yearInTitle[4]) : null);
    const searchUrl = new URL(`https://api.themoviedb.org/3/search/${type}`);
    searchUrl.searchParams.set("query", cleanTitle);
    if (requestedYear) searchUrl.searchParams.set(type === "tv" ? "first_air_date_year" : "year", String(requestedYear));
    searchUrl.searchParams.set("include_adult", "false");
    searchUrl.searchParams.set("api_key", apiKey);
    const response = await fetch(searchUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Could not identify this title right now. Please try again later.");
    const payload = await response.json() as {
      results?: Array<{ id: number; title?: string; name?: string; release_date?: string; first_air_date?: string }>;
    };
    const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const exactName = normalize(cleanTitle);
    const matches = (payload.results ?? []).filter((item) => {
      const candidate = normalize(type === "tv" ? item.name ?? "" : item.title ?? "");
      return candidate === exactName;
    });
    const yearMatch = matches.find((item) => {
      const date = type === "tv" ? item.first_air_date : item.release_date;
      return requestedYear && date?.slice(0, 4) === String(requestedYear);
    });
    // Never guess between same-name releases. A year match wins; without one,
    // only a single exact-name result is safe to use.
    const match = yearMatch ?? (matches.length === 1 ? matches[0] : undefined);
    if (!match) throw new Error("No unambiguous exact TMDB match was found. Check the title year and type.");
    const detailUrl = new URL(`https://api.themoviedb.org/3/${type}/${match.id}`);
    detailUrl.searchParams.set("append_to_response", "external_ids");
    detailUrl.searchParams.set("api_key", apiKey);
    const detailResponse = await fetch(detailUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!detailResponse.ok) throw new Error("The title was found, but its playback identifier could not be retrieved.");
    const detail = await detailResponse.json() as { id: number; imdb_id?: string | null; external_ids?: { imdb_id?: string | null } };
    return { tmdbId: detail.id, imdbId: detail.imdb_id ?? detail.external_ids?.imdb_id ?? null };
  });

/** Short lived link to watch a published title. */
export const getPlaybackUrl = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), accessToken: z.string().min(1).max(8192).optional() }).parse(input))
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row } = await supabaseAdmin
        .from("catalog_titles")
        .select("video_path, published, archived, genres, maturity, translated_for_uganda")
        .eq("id", data.id)
        .maybeSingle();
      if (!row || !row.published || row.archived || !row.video_path) throw new Error("This title cannot be played yet.");
      if (row.translated_for_uganda) {
        const viewer = await getViewerAccess(data.accessToken);
        if (!viewer.staff && viewer.countryCode !== "UG") {
          throw new Error("This translated title is available only to viewers with Uganda selected as their country.");
        }
      }
      // Kids Mode is enforced here, not only in the browser.
      const { readKidsLock } = await import("./kids-lock.server");
      if (await readKidsLock()) {
        const { isKidsTitle } = await import("./kids-mode");
        if (!isKidsTitle({ genres: row.genres ?? [], maturity: row.maturity ?? "" })) throw new Error("Not available in Kids Mode.");
      }
      // YoCinema streams are resolved server-side; the API key and provider IDs never reach the browser.
      if (row.video_path.startsWith("yocinema|")) {
        if (!row.translated_for_uganda) throw new Error("Invalid translated title source.");
        const parts = row.video_path.split("|");
        const providerId = parts[1];
        const isMovie = parts[2] === "movie";
        const episodePath = !isMovie && parts.length === 4
          ? "/episodes/" + Number(parts[2]) + "/" + Number(parts[3]) + "/stream"
          : "/stream";
        if (!providerId || (!isMovie && (parts.length !== 4 || !Number(parts[2]) || !Number(parts[3])))) {
          throw new Error("This translated title has an invalid playback reference.");
        }
        const key = (process.env.YOCINEMA_API_KEY ?? "").trim().replace(/^Bearer\\s+/i, "").replace(/^["']|["']$/g, "");
        if (!key) throw new Error("Translated playback is temporarily unavailable: YoCinema API key is not configured.");
        const response = await fetch("https://api.yocinema.cc.cd/api/v1/movies/" + encodeURIComponent(providerId) + episodePath, {
          method: "POST",
          headers: { "X-API-Key": key, "Authorization": "Bearer " + key, "Accept": "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ type: "translated" }),
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        });
        const payload = await response.json().catch(() => ({})) as any;
        if (!response.ok) throw new Error("YoCinema playback request failed (HTTP " + response.status + ").");
        const result = payload?.data ?? payload;
        const stream = result?.streamUrl ?? result?.stream_url ?? result?.url ?? result?.playbackUrl ?? result?.playback_url;
        let streamUrl: URL;
        try { streamUrl = new URL(String(stream ?? "")); } catch { throw new Error("YoCinema did not return a valid stream URL."); }
        if (streamUrl.protocol !== "https:" || !["api.yocinema.cc.cd", "cdn.yocinema.cc.cd"].includes(streamUrl.hostname)) {
          throw new Error("YoCinema returned an unsupported playback host.");
        }
        return { url: streamUrl.href };
      }
      // Free open films are hosted by their makers and stream straight from there.
      if (/^https:\/\//.test(row.video_path)) return { url: row.video_path };
      // Long enough for feature-length films, while keeping the private URL temporary.
      const playbackLinkSeconds = 60 * 60 * 6;
      const r2 = await import("./r2.server");
    if (/^(r2|b2)\//.test(row.video_path)) {
      return { url: await r2.presign("GET", r2.r2Key(row.video_path), playbackLinkSeconds) };
    }
    // Older catalogue records use videos/... without a provider prefix.
    // Match the offline-download resolver: these legacy objects live in the configured upload store.
    if (row.video_path.startsWith("videos/")) {
      return { url: await r2.presign("GET", `${r2.uploadPrefix()}/${row.video_path}`, playbackLinkSeconds) };
    }
      const { data: s, error } = await supabaseAdmin.storage.from("media").createSignedUrl(row.video_path, playbackLinkSeconds);
      if (error || !s) throw new Error("Could not start playback.");
      return { url: s.signedUrl };
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : "Could not start playback.");
    }
  });


/** Fetch one title (and only its own episodes) for fast server-rendered share pages. */
export const getTitlePageData = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<{ title: Title; seriesEpisodes: Title[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("catalog_titles")
      .select(fields)
      .eq("id", data.id)
      .eq("published", true)
      .eq("archived", false)
      .maybeSingle();
    if (error || !row) throw new Error("Title not found.");

    let rows: any[] = [row];
    if (row.kind === "series") {
      const seriesKey = row.series_name || row.name;
      const { data: episodeRows, error: episodeError } = await supabaseAdmin
        .from("catalog_titles")
        .select(fields)
        .eq("published", true)
        .eq("archived", false)
        .eq("kind", "series")
        .eq("series_name", seriesKey)
        .order("season", { ascending: true })
        .order("episode", { ascending: true });
      if (episodeError) throw new Error("Could not load this series' episodes.");
      rows = episodeRows ?? [row];
      if (!rows.some((episode) => episode.id === row.id)) rows.unshift(row);
    }

    // Match the catalogue card behavior: if an episode has no poster, reuse
    // the earliest available poster from the same series.
    if (row.kind === "series") {
      const seriesKey = normalizeTitleKey(row.series_name || row.name);
      const { data: posterRows, error: posterRowsError } = await supabaseAdmin
        .from("catalog_titles")
        .select("series_name, name, poster_url, season, episode")
        .eq("published", true)
        .eq("archived", false)
        .eq("kind", "series")
        .not("poster_url", "is", null)
        .order("season", { ascending: true })
        .order("episode", { ascending: true });
      if (posterRowsError) {
        console.warn("[getTitlePageData] Series poster fallback lookup warning:", posterRowsError.message);
      } else {
        const fallback = (posterRows ?? []).find((item) =>
          Boolean(item.poster_url) && normalizeTitleKey(item.series_name || item.name) === seriesKey
        );
        if (fallback?.poster_url) {
          for (const item of rows) if (!item.poster_url) item.poster_url = fallback.poster_url;
        }
      }
    }

    const posterPaths = Array.from(new Set(rows.map((item) => item.poster_url).filter((p): p is string => Boolean(p))));
    const posterUrls = new Map<string, string>();
    const { b2Configured, presign, r2Head } = await import("./r2.server");
    for (const path of posterPaths) {
      if (/^https:\/\//i.test(path)) {
        posterUrls.set(path, path);
        continue;
      }
      try {
        if (/^(r2|b2)\//.test(path)) {
          posterUrls.set(path, await presign("GET", path, 60 * 60));
          continue;
        }

        // Legacy poster paths are unprefixed (for example posters/file.jpg).
        // Newer catalogue pages resolve these from B2 first, then Supabase.
        if (b2Configured()) {
          const exists = await r2Head(`b2/${path}`);
          if (exists) {
            posterUrls.set(path, await presign("GET", `b2/${path}`, 60 * 60));
            continue;
          }
        }

        const { data: signed, error: signingError } = await supabaseAdmin.storage.from("media").createSignedUrl(path, 60 * 60);
        if (signingError) console.warn("[getTitlePageData] Supabase poster fallback warning:", signingError.message);
        if (signed?.signedUrl) posterUrls.set(path, signed.signedUrl);
      } catch (posterError) {
        console.warn("[getTitlePageData] Poster signing warning:", posterError);
      }
    }

    const toTitle = (item: any): Title => ({
      id: item.id,
      name: item.kind === "series" ? item.series_name || item.name : item.name,
      year: item.year,
      kind: item.kind === "series" ? "series" : "movie",
      country: item.country ?? "",
      language: item.language ?? "",
      genres: item.genres ?? [],
      runtime: item.runtime ?? "",
      maturity: item.maturity ?? "",
      image: (item.poster_url && posterUrls.get(item.poster_url)) || "",
      trailerUrl: item.trailer_url ?? null,
      synopsis: item.synopsis ?? "",
      director: item.director ?? "",
      cast: item.cast_members ?? [],
      seriesName: item.series_name || item.name,
      season: item.season,
      episode: item.episode,
      episodeTitle: item.episode_title || (item.kind === "series" ? item.name : ""),
      hasVideo: mapCatalogStreamFields(item).hasVideo,
      canDownload: mapCatalogStreamFields(item).canDownload,
      streamStatus: mapCatalogStreamFields(item).streamStatus,
      tmdbId: item.tmdb_id ?? null,
      imdbId: item.imdb_id ?? null,
      translatedForUganda: Boolean(item.translated_for_uganda),
      addedAt: item.created_at,
      bytes: item.video_bytes ?? null,
    });
    const title = toTitle(row);
    const seriesEpisodes = row.kind === "series" ? rows.map(toTitle) : [];
    return { title, seriesEpisodes };
  });
