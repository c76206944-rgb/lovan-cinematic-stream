import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const base = "https://api.yocinema.cc.cd/api/v1";
const id = z.string().trim().min(1).max(200).refine(value => !/[/?#\\\\]/.test(value) && ![...value].some(char => char.charCodeAt(0) < 32), "Invalid provider title ID");
const auth = z.object({ accessToken: z.string().min(1).max(8192) });
const obj = (v: unknown): Record<string, any> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, any> : {};
const str = (...values: unknown[]) => {
  const value = values.find(v => typeof v === "string" || typeof v === "number");
  return value == null ? "" : String(value);
};
const num = (v: unknown) => Number.isInteger(Number(v)) ? Number(v) : 0;

async function authorize(token: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) throw new Error("Sign in to access Uganda translated movies and series.");
  const { data: staffRole, error: staffError } = await supabaseAdmin
    .from("user_roles").select("user_id").eq("user_id", data.user.id).limit(1).maybeSingle();
  if (staffError) throw new Error("Could not verify LOVAN staff permissions.");
  if (staffRole?.user_id === data.user.id) return data.user.id;
  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles").select("country_code").eq("user_id", data.user.id).maybeSingle();
  if (profileError || !profile || String(profile.country_code).toUpperCase() !== "UG") {
    throw new Error("This collection is available only to signed-in users who selected Uganda as their country.");
  }
  return data.user.id;
}

// Warm-instance protection; provider headers remain the source of truth across instances.
let limitedUntil = 0;
const pending = new Map<string, Promise<any>>();
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
function retryDelay(response: Response) {
  const h = response.headers.get("retry-after");
  if (!h) return 60000;
  const seconds = Number(h);
  return Math.max(1000, Number.isFinite(seconds) ? seconds * 1000 : (Date.parse(h) || Date.now() + 60000) - Date.now());
}
function busy() {
  const seconds = Math.max(1, Math.ceil((limitedUntil - Date.now()) / 1000));
  return new Error("YoCinema is temporarily busy. Please try again in about " + seconds + " seconds.");
}
async function request(path: string, init: RequestInit = {}) {
  if (Date.now() < limitedUntil) throw busy();
  const method = (init.method || "GET").toUpperCase();
  if (method !== "GET" || init.signal || init.headers || init.body) return requestOnce(path, init);
  const existing = pending.get(path);
  if (existing) return existing;
  const task = requestOnce(path, init);
  pending.set(path, task);
  try { return await task; } finally { if (pending.get(path) === task) pending.delete(path); }
}
async function requestOnce(path: string, init: RequestInit = {}) {
  // Vercel secrets are sometimes pasted with surrounding whitespace or a
  // "Bearer " prefix. Normalize once, then send both documented auth forms.
  const key = (process.env["YOCINEMA_API_KEY"] ?? "").trim().replace(/^Bearer\\s+/i, "").replace(/^["']|["']$/g, "");
  if (!key) throw new Error("YoCinema API key is missing from the production environment.");
  let response: Response;
  try {
    response = await fetch(base + path, {
      ...init,
      headers: { "X-API-Key": key, Authorization: "Bearer " + key, Accept: "application/json", ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error("Could not reach YoCinema API. Check the API host and network connection.");
  }
  if (response.status === 429) {
    let delay = retryDelay(response);
    limitedUntil = Math.max(limitedUntil, Date.now() + delay);
    // Retry once only for an explicitly short wait; otherwise fail fast.
    if (delay <= 3000) {
      await response.body?.cancel();
      await sleep(delay);
      try {
        response = await fetch(base + path, {
          ...init,
          headers: { "X-API-Key": key, Authorization: "Bearer " + key, Accept: "application/json", ...init.headers },
          cache: "no-store",
          signal: init.signal ?? AbortSignal.timeout(20000),
        });
      } catch {
        throw new Error("Could not reach YoCinema API. Check the API host and network connection.");
      }
      if (response.status === 429) {
        delay = retryDelay(response);
        limitedUntil = Math.max(limitedUntil, Date.now() + delay);
        throw busy();
      }
      if (response.ok && Date.now() >= limitedUntil) limitedUntil = 0;
    } else {
      await response.body?.cancel();
      throw busy();
    }
  }
  const raw = await response.text();
  let payload: any = {};
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { message: raw.slice(0, 180) }; }
  if (!response.ok) {
    const detail = str(obj(payload)["message"], obj(payload)["error"], obj(obj(payload)["error"])["message"]);
    throw new Error("YoCinema API returned HTTP " + response.status + (detail ? ": " + detail.slice(0, 180) : "."));
  }
  if (obj(payload)["success"] === false || obj(payload)["status"] === "error") {
    const detail = str(obj(payload)["message"], obj(payload)["error"], obj(obj(payload)["error"])["message"]);
    throw new Error("YoCinema API: " + (detail || "The request was rejected."));
  }
  return payload;
}

function findArray(value: unknown, keys: string[], depth = 0): any[] {
  if (Array.isArray(value)) return value;
  if (depth > 5) return [];
  const record = obj(value);
  for (const key of keys) if (Array.isArray(record[key])) return record[key];
  for (const key of ["data", "result", "results", "catalog", "payload"]) {
    if (record[key] && typeof record[key] === "object") {
      const found = findArray(record[key], keys, depth + 1);
      if (found.length) return found;
    }
  }
  return [];
}

function findTitleRows(value: unknown, depth = 0): any[] {
  if (depth > 5) return [];
  if (Array.isArray(value)) return value;
  const record = obj(value);
  const keys = ["movies", "series", "shows", "tvShows", "tv_shows", "titles", "items"];
  const direct = keys.flatMap(key => Array.isArray(record[key]) ? record[key] : []);
  if (direct.length) return direct;
  for (const key of ["data", "result", "results", "catalog", "payload"]) {
    if (record[key] && typeof record[key] === "object") {
      const nested = findTitleRows(record[key], depth + 1);
      if (nested.length) return nested;
    }
  }
  return [];
}

function findTitleRecord(value: unknown, depth = 0): Record<string, any> {
  if (depth > 7) return {};
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTitleRecord(item, depth + 1);
      if (Object.keys(found).length) return found;
    }
    return {};
  }
  const record = obj(value);
  const hasTitle = ["title", "name", "originalTitle", "original_title"].some(key =>
    typeof record[key] === "string" && record[key].trim().length > 0
  );
  if (hasTitle) return record;
  // Providers may wrap detail records in data/result/details or a typed object.
  const preferred = ["movie", "series", "show", "title", "item", "details", "metadata", "data", "result", "results", "payload"];
  for (const key of preferred) {
    if (record[key] && typeof record[key] === "object") {
      const found = findTitleRecord(record[key], depth + 1);
      if (Object.keys(found).length) return found;
    }
  }
  for (const [key, child] of Object.entries(record)) {
    if (preferred.includes(key) || !child || typeof child !== "object") continue;
    const found = findTitleRecord(child, depth + 1);
    if (Object.keys(found).length) return found;
  }
  return {};
}

function normalizeTitle(value: unknown) {
  const m = obj(value);
  const rawType = str(m["type"], m["mediaType"], m["media_type"], m["category"], m["contentType"], m["content_type"]).toLowerCase();
  const isSeries = /series|tv|show|serial|episode/.test(rawType)
    || m["isSeries"] === true || m["is_series"] === true || m["isTV"] === true || m["is_tv"] === true
    || m["kind"] === "series" || m["kind"] === "tv"
    || Array.isArray(m["seasons"]) || Array.isArray(m["episodes"]);
  const release = str(m["releaseDate"], m["release_date"], m["year"], m["releaseYear"]);
  return {
    id: str(m["_id"], m["id"], m["movieId"], m["movie_id"], m["seriesId"], m["series_id"]),
    title: str(m["title"], m["name"], m["originalTitle"], m["original_title"]),
    description: str(m["description"], m["overview"], m["plot"], m["synopsis"]),
    cover: str(m["cover"], m["poster"], m["posterUrl"], m["poster_url"], m["image"], m["thumbnail"], m["backdrop"]),
    vj: str(m["vjName"], m["vj_name"], m["vj"], m["translator"], m["translatedBy"]),
    type: isSeries ? "series" : (rawType || "movie"),
    year: release.slice(0, 4),
    isSeries,
  };
}
function normalizeEpisode(value: unknown, parentSeason?: unknown) {
  const e = obj(value);
  const episode = num(e["episode"] ?? e["episodeNumber"] ?? e["episode_number"] ?? e["number"] ?? e["ep"]);
  let title = str(e["title"], e["name"], e["episodeTitle"]).trim();
  // The LOVAN UI already prints "Episode N"; remove duplicated provider prefixes
  // while retaining meaningful suffixes such as "Part 1".
  for (let i = 0; i < 3; i++) {
    const next = title.replace(/^episode\s*\d+\s*[-:–—]?\s*/i, "").trim();
    if (next === title) break;
    title = next;
  }
  return {
    season: num(e["season"] ?? e["seasonNumber"] ?? e["season_number"] ?? parentSeason),
    episode,
    title,
  };
}
function getEpisodes(value: unknown): any[] {
  const m = obj(value);
  const direct = findArray(m, ["episodes", "items", "results"]);
  if (direct.length) return direct;
  const seasons = findArray(m, ["seasons"]);
  return seasons.flatMap(season => {
    const s = obj(season);
    return findArray(s, ["episodes", "items", "results"]).map(ep => ({ ...obj(ep), season: obj(ep)["season"] ?? s["season"] ?? s["number"] ?? s["seasonNumber"] }));
  });
}

export const getUgandaTranslatedMovies = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ page: z.number().int().min(1).max(100).default(1), search: z.string().trim().max(100).default("") }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const q = new URLSearchParams({ page: String(data.page), limit: "24" });
    if (data.search) q.set("search", data.search);
    const payload = await request("/movies?" + q);
    const rows = findTitleRows(payload).map(normalizeTitle).filter((m: any) => m["id"] && m["title"]).filter((m: any, index: number, all: any[]) => all.findIndex(other => other.id === m["id"]) === index);
    const total = num(obj(obj(payload)["pagination"])["total"] ?? obj(obj(payload)["meta"])["total"] ?? obj(payload)["total"]);
    return { movies: rows, page: data.page, hasMore: rows.length === 24 || (total > data.page * 24) };
  });

export const getUgandaTranslatedTitle = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ id }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const payload = await request("/movies/" + encodeURIComponent(data.id));
    const root = obj(payload);
    const detail = findTitleRecord(root) || {};
    let episodes = getEpisodes(detail);
    if (!episodes.length && normalizeTitle(detail).isSeries) {
      const episodePayload = await request("/movies/" + encodeURIComponent(data.id) + "/episodes");
      episodes = getEpisodes(episodePayload);
    }
    return {
      ...normalizeTitle(detail),
      id: normalizeTitle(detail).id || data.id,
      episodes: episodes.map(e => normalizeEpisode(e)).filter(e => e["season"] > 0 && e["episode"] > 0)
        .sort((a,b) => a.season-b.season || a.episode-b.episode),
    };
  });

export const getUgandaTranslatedPlayback = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ id, season: z.number().int().min(1).max(999).optional(), episode: z.number().int().min(1).max(9999).optional() }).refine(v => (v.season === undefined) === (v.episode === undefined)).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const root = "/movies/" + encodeURIComponent(data.id);
    const path = data.season !== undefined ? root + "/episodes/" + data.season + "/" + data.episode + "/stream" : root + "/stream";
    const payload = await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "translated" }) });
    const result = obj(obj(payload)["data"] ?? payload);
    const stream = str(result["streamUrl"], result["stream_url"], result["url"], result["playbackUrl"], result["playback_url"]);
    let url: URL;
    try { url = new URL(stream, base + "/"); } catch { throw new Error("YoCinema did not return a valid stream URL."); }
    if (url.protocol !== "https:" || ![new URL(base).hostname, "cdn.yocinema.cc.cd"].includes(url.hostname)) throw new Error("YoCinema returned an unsupported playback host.");
    return { url: url.href };
  });

export const getUgandaTranslatedArtwork = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ cover: z.string().min(1).max(2048) }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const u = new URL(data.cover, base + "/");
    if (u.protocol !== "https:" || u.hostname !== new URL(base).hostname) throw new Error("Invalid artwork URL.");
    const response = await fetch(u, { headers: { "X-API-Key": process.env["YOCINEMA_API_KEY"]!, Accept: "image/*" }, signal: AbortSignal.timeout(10000), redirect: "error" });
    const type = response.headers.get("content-type")?.split(";")[0] ?? "";
    if (!response.ok || !["image/jpeg","image/png","image/webp"].includes(type)) throw new Error("Artwork unavailable.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 2000000) throw new Error("Artwork too large.");
    return { src: "data:" + type + ";base64," + Buffer.from(bytes).toString("base64") };
  });


/** Import a provider title (or every episode in a series) into the LOVAN catalogue. */
export const importUgandaTranslatedTitle = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ id, publish: z.boolean().default(true) }).parse(v))
  .handler(async ({ data }) => {
    const userId = await authorize(data.accessToken);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: role } = await supabaseAdmin.from("user_roles").select("user_id").eq("user_id", userId).limit(1).maybeSingle();
    if (!role) throw new Error("Only LOVAN staff can import titles.");
    const payload = await request("/movies/" + encodeURIComponent(data.id));
    const root = obj(payload);
    const detail = findTitleRecord(root) || {};
    const title = normalizeTitle(detail);
    title.id = title.id || data.id;
    if (!title.title) throw new Error("YoCinema detail response did not include a readable title name. The provider response may be wrapped in an unsupported format.");
    const isSeries = title.isSeries;
    let episodes = getEpisodes(detail);
    if (isSeries && !episodes.length) {
      const episodePayload = await request("/movies/" + encodeURIComponent(data.id) + "/episodes");
      episodes = getEpisodes(episodePayload);
    }
    const normalizedEpisodes = episodes.map(e => normalizeEpisode(e))
      .filter(e => e["season"] > 0 && e["episode"] > 0)
      .sort((a,b) => a.season-b.season || a.episode-b.episode);
    if (isSeries && !normalizedEpisodes.length) {
      throw new Error("This series has no readable episode list yet, so it was not imported.");
    }
    const poster = title.cover ? new URL(title.cover, base + "/").href : null;
    const year = Number(title.year) || new Date().getFullYear();
    const common = {
      country: "Uganda",
      language: "Luganda",
      genres: [],
      runtime: "",
      maturity: "",
      synopsis: title.description || "",
      director: "",
      cast_members: [],
      poster_url: poster,
      trailer_url: null,
      published: data.publish,
      archived: false,
      premium: false,
      ad_enabled: true,
      ad_placements: [],
      ad_cues: "",
      ad_notes: "",
      offline_allowed: false,
      stream_status: "stream_only",
      translated_for_uganda: true,
      created_by: userId,
    };
    // Deduplicate the provider payload itself before writing. Some APIs repeat
    // an episode in both the season and top-level episode collections.
    const uniqueEpisodes = normalizedEpisodes.filter((ep, index, all) =>
      all.findIndex(other => other.season === ep.season && other.episode === ep.episode) === index
    );
    const rows = isSeries
      ? uniqueEpisodes.map(ep => ({
          ...common,
          name: ep.title || title.title,
          kind: "series",
          year,
          series_name: title.title,
          season: ep.season,
          episode: ep.episode,
          episode_title: ep.title || title.title,
          video_path: "yocinema|" + title.id + "|" + ep.season + "|" + ep.episode,
        }))
      : [{
          ...common,
          name: title.title,
          kind: "movie",
          year,
          series_name: "",
          season: null,
          episode: null,
          episode_title: "",
          video_path: "yocinema|" + title.id + "|movie",
        }];

    // The database's canonical uniqueness rule is (case-insensitive
    // series_name, season, episode), not provider video_path. Respect it so
    // an existing manually uploaded/imported episode is never overwritten.
    const occupiedEpisodeKeys = new Set<string>();
    if (isSeries) {
      const { data: existingEpisodes, error: episodeLookupError } = await supabaseAdmin
        .from("catalog_titles")
        .select("series_name,season,episode")
        .eq("kind", "series")
        .ilike("series_name", title.title);
      if (episodeLookupError) throw new Error("Could not check existing series episodes: " + episodeLookupError.message);
      for (const row of existingEpisodes ?? []) {
        occupiedEpisodeKeys.add(String(row.season) + ":" + String(row.episode));
      }
    }

    const paths = rows.map(row => row.video_path);
    const { data: existing, error: lookupError } = await supabaseAdmin
      .from("catalog_titles").select("video_path").in("video_path", paths);
    if (lookupError) throw new Error("Could not check existing imported titles: " + lookupError.message);
    const existingPaths = new Set((existing ?? []).map((r: any) => r.video_path));
    const fresh = rows.filter(row => {
      if (existingPaths.has(row.video_path)) return false;
      if (isSeries) {
        const key = String(row.season) + ":" + String(row.episode);
        if (occupiedEpisodeKeys.has(key)) return false;
        occupiedEpisodeKeys.add(key);
      }
      return true;
    });
    if (!fresh.length) return { imported: 0, existing: rows.length, title: title.title, kind: isSeries ? "series" : "movie" };
    const { error: insertError } = await supabaseAdmin.from("catalog_titles").insert(fresh as any[]);
    if (insertError) throw new Error("Could not import title: " + insertError.message);
    return { imported: fresh.length, existing: rows.length - fresh.length, title: title.title, kind: isSeries ? "series" : "movie" };
  });
