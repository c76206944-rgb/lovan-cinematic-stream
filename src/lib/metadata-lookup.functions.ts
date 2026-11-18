import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const LookupInput = z.object({ query: z.string().trim().min(1).max(300), kind: z.enum(["movie", "series"]).optional() });

export interface OmdbTitle {
  Response?: string;
  Error?: string;
  Title?: string;
  Year?: string;
  Runtime?: string;
  Plot?: string;
  Genre?: string;
  Director?: string;
  Actors?: string;
  Country?: string;
  Language?: string;
  Rated?: string;
  imdbRating?: string;
  imdbID?: string;
  Poster?: string;
  Type?: string;
}

export interface TmdbVideo {
  key: string;
  site: string;
  type: string;
  official?: boolean;
  iso_639_1?: string;
}

export interface TmdbGenre {
  id: number;
  name: string;
}

export interface TmdbMovie {
  id: number;
  title?: string;
  overview?: string;
  release_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genre_ids?: number[];
  imdb_id?: string | null;
  media_type?: string;
}

export interface TmdbTv {
  id: number;
  name?: string;
  overview?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genre_ids?: number[];
  media_type?: string;
}

export interface TmdbDetails {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: TmdbGenre[];
  videos?: { results?: TmdbVideo[] };
}

export interface Candidate {
  imdbID?: string | undefined;
  Title?: string | undefined;
  Year?: string | undefined;
  Type?: string | undefined;
  tmdbID?: number | undefined;
}

export interface MetadataMatch {
  title: string;
  tmdbId: number | null;
  imdbId: string | null;
  existing_title_id: string | null;
  has_video: boolean;
  releaseYear: string;
  runtimeMinutes: number | null;
  synopsis: string;
  genres: string[];
  director: string;
  cast: string;
  country: string;
  language: string;
  maturityRating: string;
  imdbRating: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  trailerUrl: string | null;
}

function splitTitleAndYear(raw: string): { title: string; year: string | null } {
  const value = raw.trim();
  const match = value.match(/^(.*?)\s*(?:\(\s*((?:18|19|20|21)\d{2})\s*\)|\[\s*((?:18|19|20|21)\d{2})\s*\]|\s+((?:18|19|20|21)\d{2}))$/);
  const year = match?.[2] ?? match?.[3] ?? match?.[4] ?? null;
  const title = (match?.[1] ?? value).trim();
  return { title: title || value, year };
}

const TMDB_IMAGE = "https://image.tmdb.org/t/p";
const tmdbBase = "https://api.themoviedb.org/3";
const omdbBase = "https://www.omdbapi.com/";

function imdbIdFromQuery(query: string): string | null {
  const trimmed = query.trim();
  const match = trimmed.match(/(?:^|\/)(tt\d{7,10})(?:\b|\/|\?|$)/i);
  return match?.[1]?.toLowerCase() ?? null;
}

async function readJson<T>(url: string, label: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (response.status === 429) throw new Error(`${label} rate limit reached. Wait a moment and try again.`);
  if (!response.ok) throw new Error(`${label} returned an error (${response.status}). Try again later.`);
  return response.json() as Promise<T>;
}

export const lookupTitleMetadata = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => LookupInput.parse(input))
  .handler(async ({ data, context }): Promise<MetadataMatch[]> => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can look up title metadata.");

    const omdbKey = process.env["OMDB_API_KEY"];
    const tmdbKey = process.env["TMDB_API_KEY"];
    if (!omdbKey || !tmdbKey) {
      throw new Error("Metadata lookup is not configured. Add OMDB_API_KEY and TMDB_API_KEY to the server environment.");
    }

    const query = data.query.trim();
    const parsed = splitTitleAndYear(query);
    const searchTitle = parsed.title;
    const yearHint = parsed.year;
    const imdbId = imdbIdFromQuery(query);
    const candidates: Candidate[] = [];

    const tmdbId = /^\d{1,12}$/.test(query) ? Number(query) : null;
    if (imdbId) {
      candidates.push({ imdbID: imdbId });
    } else if (tmdbId) {
      const detail = await readJson<TmdbDetails>(`${tmdbBase}/movie/${tmdbId}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB").catch(async () =>
        readJson<TmdbDetails>(`${tmdbBase}/tv/${tmdbId}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB"));
      candidates.push({
        Title: detail.title ?? detail.name,
        Year: (detail.release_date ?? detail.first_air_date ?? "").slice(0, 4),
        Type: detail.title ? "movie" : "series",
        tmdbID: tmdbId,
      });
    } else {
      // OMDb's search endpoint returns multiple matches and is case-insensitive.
      const omdbSearch = new URL(omdbBase);
      omdbSearch.searchParams.set("apikey", omdbKey);
      omdbSearch.searchParams.set("s", searchTitle);
      if (data.kind) omdbSearch.searchParams.set("type", data.kind === "series" ? "series" : "movie");
      const omdbResults = await readJson<{ Search?: Candidate[]; Response?: string; Error?: string }>(omdbSearch.toString(), "OMDb");
      candidates.push(...(omdbResults.Search ?? []));

      // TMDB's multi-search broadens results and often recovers titles when the input
      // contains a minor spelling error or the title is indexed under another type.
      const tmdbPath = data.kind ? (data.kind === "series" ? "tv" : "movie") : "multi";
      const tmdbSearch = await readJson<{ results?: (TmdbMovie & TmdbTv & { media_type?: string })[] }>(
        `${tmdbBase}/search/${tmdbPath}?query=${encodeURIComponent(searchTitle)}&include_adult=false&api_key=${encodeURIComponent(tmdbKey)}`,
        "TMDB",
      );
      for (const item of (tmdbSearch.results ?? []).filter((x) => data.kind ? true : x.media_type === "movie" || x.media_type === "tv").slice(0, 12)) {
        const mediaType = data.kind ?? (item.media_type === "tv" ? "series" : "movie");
        const itemTitle = item.title ?? item.name ?? "";
        const itemYear = (item.release_date ?? item.first_air_date ?? "").slice(0, 4);
        const existing = candidates.some((x) => (x.Title ?? "").toLocaleLowerCase() === itemTitle.toLocaleLowerCase() && (x.Year ?? "").slice(0, 4) === itemYear && (x.Type ?? "") === mediaType);
        if (!existing) candidates.push({ Title: itemTitle, Year: itemYear, Type: mediaType });
      }
    }

    if (yearHint) {
      const yearMatches = candidates.filter((candidate) => (candidate.Year ?? "").slice(0, 4) === yearHint);
      if (!yearMatches.length) throw new Error(`No exact match was found for ${searchTitle} (${yearHint}). Try checking the release year.`);
      candidates.splice(0, candidates.length, ...yearMatches);
    }
    if (data.kind) {
      const typed = candidates.filter((candidate) => candidate.Type === data.kind || !candidate.Type);
      if (typed.length) candidates.splice(0, candidates.length, ...typed);
    }
    if (!candidates.length) throw new Error("No close matches found. Try another spelling, add the release year, or use an IMDb ID/URL.");

    const results = await Promise.all(candidates.slice(0, 12).map(async (candidate): Promise<MetadataMatch | null> => {
      let omdb: OmdbTitle | null = null;
      if (candidate.imdbID) {
        const detailUrl = new URL(omdbBase);
        detailUrl.searchParams.set("apikey", omdbKey);
        detailUrl.searchParams.set("i", candidate.imdbID);
        detailUrl.searchParams.set("plot", "full");
        omdb = await readJson<OmdbTitle>(detailUrl.toString(), "OMDb").catch(() => null);
      } else if (candidate.Title) {
        const detailUrl = new URL(omdbBase);
        detailUrl.searchParams.set("apikey", omdbKey);
        detailUrl.searchParams.set("t", candidate.Title);
        if (candidate.Year) detailUrl.searchParams.set("y", candidate.Year.slice(0, 4));
        detailUrl.searchParams.set("plot", "full");
        omdb = await readJson<OmdbTitle>(detailUrl.toString(), "OMDb").catch(() => null);
      }
      if (!omdb || omdb.Response !== "True" || !omdb.Title) return null;

      const type = omdb.Type === "series" ? "tv" : "movie";
      let tmdbMatch: (TmdbMovie & TmdbTv) | undefined;
      if (candidate.tmdbID) {
        tmdbMatch = await readJson<TmdbMovie & TmdbTv>(`${tmdbBase}/${type}/${candidate.tmdbID}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB").catch(() => undefined);
      }
      if (!tmdbMatch && omdb.imdbID) {
        const found = await readJson<{ movie_results?: TmdbMovie[]; tv_results?: TmdbTv[] }>(
          `${tmdbBase}/find/${encodeURIComponent(omdb.imdbID)}?external_source=imdb_id&api_key=${encodeURIComponent(tmdbKey)}`,
          "TMDB",
        ).catch(() => ({ movie_results: [], tv_results: [] }));
        const match = (type === "tv" ? found.tv_results : found.movie_results)?.[0];
        if (match) tmdbMatch = match as TmdbMovie & TmdbTv;
      }
      if (!tmdbMatch) {
        const search = await readJson<{ results?: (TmdbMovie & TmdbTv)[] }>(
          `${tmdbBase}/search/${type}?query=${encodeURIComponent(omdb.Title)}&include_adult=false&api_key=${encodeURIComponent(tmdbKey)}`,
          "TMDB",
        ).catch(() => ({ results: [] }));
        const omdbYear = (omdb.Year ?? "").slice(0, 4);
        tmdbMatch = search.results?.find((item) => {
          const date = type === "tv" ? item.first_air_date : item.release_date;
          return !omdbYear || !date || date.startsWith(omdbYear);
        }) ?? search.results?.[0];
      }

      let posterUrl: string | null = null;
      let backdropUrl: string | null = tmdbMatch?.backdrop_path ? TMDB_IMAGE + "/w1280" + tmdbMatch.backdrop_path : null;
      let trailerUrl: string | null = null;
      let genres = (omdb.Genre ?? "").split(",").map((value) => value.trim()).filter(Boolean);
      let tmdbDetail: TmdbDetails | null = null;

      if (tmdbMatch) {
        tmdbDetail = await readJson<TmdbDetails>(
          `${tmdbBase}/${type}/${tmdbMatch.id}?append_to_response=videos&api_key=${encodeURIComponent(tmdbKey)}`,
          "TMDB",
        ).catch(() => null);
      }

      if (!tmdbDetail?.poster_path && !tmdbMatch?.poster_path) {
        const alternative = await readJson<{ results?: (TmdbMovie & TmdbTv)[] }>(
          `${tmdbBase}/search/${type}?query=${encodeURIComponent(omdb.Title)}&include_adult=false&api_key=${encodeURIComponent(tmdbKey)}`,
          "TMDB",
        ).catch(() => ({ results: [] }));
        const omdbYear = (omdb.Year ?? "").slice(0, 4);
        const posterMatches = (alternative.results ?? []).filter((item) => item.poster_path);
        const bestAlternative = posterMatches.find((item) => {
          const date = type === "tv" ? item.first_air_date : item.release_date;
          return omdbYear && date?.startsWith(omdbYear);
        }) ?? posterMatches[0];
        if (bestAlternative) {
          tmdbMatch = bestAlternative;
          tmdbDetail = await readJson<TmdbDetails>(
            `${tmdbBase}/${type}/${bestAlternative.id}?append_to_response=videos&api_key=${encodeURIComponent(tmdbKey)}`,
            "TMDB",
          ).catch(() => null);
        }
      }

      const tmdbPosterPath = tmdbDetail?.poster_path ?? tmdbMatch?.poster_path;
      posterUrl = tmdbPosterPath
        ? TMDB_IMAGE + "/w780" + tmdbPosterPath
        : omdb.Poster && omdb.Poster !== "N/A" && /^https:\/\//i.test(omdb.Poster)
          ? omdb.Poster
          : null;

      if (tmdbDetail?.backdrop_path) backdropUrl = TMDB_IMAGE + "/w1280" + tmdbDetail.backdrop_path;
      if (tmdbDetail?.genres?.length) genres = tmdbDetail.genres.map((genre) => genre.name);
      const videos = (tmdbDetail?.videos?.results ?? []).filter((video) =>
        video.site === "YouTube" && video.type === "Trailer" && /^[A-Za-z0-9_-]{6,}$/.test(video.key),
      );
      const selectedTrailer = videos.find((video) => video.official && video.iso_639_1 === "en")
        ?? videos.find((video) => video.official)
        ?? videos.find((video) => video.iso_639_1 === "en")
        ?? videos[0];
      if (selectedTrailer) trailerUrl = "https://www.youtube.com/watch?v=" + selectedTrailer.key;

      const runtimeMatch = (omdb.Runtime ?? "").match(/(\d+)\s*min/i);
      const resolvedTmdbId = tmdbMatch?.id ?? candidate.tmdbID ?? null;
      const resolvedImdbId = omdb.imdbID ?? null;
      let duplicate: { id: string; video_path: string | null } | null = null;
      if (resolvedTmdbId) {
        const found = await context.supabase.from("catalog_titles").select("id,video_path").eq("tmdb_id", resolvedTmdbId).limit(1).maybeSingle();
        duplicate = found.data ?? null;
      }
      if (!duplicate && resolvedImdbId) {
        const found = await context.supabase.from("catalog_titles").select("id,video_path").eq("imdb_id", resolvedImdbId).limit(1).maybeSingle();
        duplicate = found.data ?? null;
      }
      if (!duplicate) {
        const found = await context.supabase.from("catalog_titles").select("id,video_path")
          .ilike("name", omdb.Title)
          .eq("year", Number((omdb.Year ?? "").slice(0, 4)) || 0)
          .eq("kind", omdb.Type === "series" ? "series" : "movie")
          .limit(1).maybeSingle();
        duplicate = found.data ?? null;
      }

      return {
        title: omdb.Title,
        tmdbId: resolvedTmdbId,
        imdbId: resolvedImdbId,
        existing_title_id: duplicate?.id ?? null,
        has_video: Boolean(duplicate?.video_path),
        releaseYear: (omdb.Year ?? "").match(/\d{4}/)?.[0] ?? "",
        runtimeMinutes: runtimeMatch ? Number(runtimeMatch[1]) : null,
        synopsis: omdb.Plot && omdb.Plot !== "N/A" ? omdb.Plot : (tmdbMatch?.overview ?? ""),
        genres,
        director: omdb.Director === "N/A" ? "" : (omdb.Director ?? ""),
        cast: omdb.Actors === "N/A" ? "" : (omdb.Actors ?? ""),
        country: omdb.Country === "N/A" ? "" : (omdb.Country ?? ""),
        language: omdb.Language === "N/A" ? "" : (omdb.Language ?? ""),
        maturityRating: omdb.Rated === "N/A" ? "" : (omdb.Rated ?? ""),
        imdbRating: omdb.imdbRating === "N/A" ? "" : (omdb.imdbRating ?? ""),
        posterUrl,
        backdropUrl,
        trailerUrl,
      };
    }));

    const unique = new Map<string, MetadataMatch>();
    for (const item of results) {
      if (!item) continue;
      const key = `${item.title.toLocaleLowerCase()}|${item.releaseYear}|${item.imdbId ?? ""}|${item.tmdbId ?? ""}`;
      if (!unique.has(key)) unique.set(key, item);
    }
    const matches = [...unique.values()].slice(0, 8);
    if (!matches.length) throw new Error("No matching metadata could be retrieved. Try a different spelling or an IMDb ID/URL.");
    return matches;
  });

/** Backfill missing IMDb IDs for active catalogue titles without guessing between same-name releases. */
export const backfillPublishedImdbIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({}).parse(input ?? {}))
  .handler(async ({ context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can backfill IMDb IDs.");
    const tmdbKey = process.env["TMDB_API_KEY"];
    if (!tmdbKey) throw new Error("IMDb ID lookup is not configured. Add TMDB_API_KEY to the server environment.");

    const titles: Array<{ id: string; name: string; kind: string; series_name: string | null; year: number | null; tmdb_id: number | null }> = [];
    for (let from = 0; from < 20000; from += 500) {
      const { data, error } = await context.supabase.from("catalog_titles")
        .select("id,name,kind,series_name,year,tmdb_id")
        .eq("archived", false).is("imdb_id", null)
        .order("id").range(from, from + 499);
      if (error) throw new Error("Could not load catalogue titles: " + error.message);
      titles.push(...(data ?? []));
      if (!data || data.length < 500) break;
    }

    const cache = new Map<string, { tmdbId: number; imdbId: string | null } | null>();
    let updated = 0;
    let noMatch = 0;
    let errors = 0;
    const resolve = async (row: typeof titles[number]) => {
      const type = row.kind === "series" ? "tv" : "movie";
      const parsed = splitTitleAndYear(row.kind === "series" ? (row.series_name || row.name) : row.name);
      const title = parsed.title;
      const year = parsed.year ? Number(parsed.year) : row.year;
      const key = type + "|" + title.toLocaleLowerCase() + "|" + (year ?? "") + "|" + (row.tmdb_id ?? "");
      if (cache.has(key)) return cache.get(key) ?? null;

      const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      type Detail = { id: number; title?: string; name?: string; release_date?: string; first_air_date?: string; imdb_id?: string | null; external_ids?: { imdb_id?: string | null } };
      let tmdbId = row.tmdb_id ?? null;
      let detail: Detail | null = null;

      if (tmdbId) {
        detail = await readJson<Detail>(
          tmdbBase + "/" + type + "/" + tmdbId + "?append_to_response=external_ids&api_key=" + encodeURIComponent(tmdbKey),
          "TMDB",
        ).catch(() => null);
        const detailTitle = type === "tv" ? detail?.name : detail?.title;
        const detailDate = type === "tv" ? detail?.first_air_date : detail?.release_date;
        if (!detail || normalize(detailTitle ?? "") !== normalize(title) || (year && detailDate && !detailDate.startsWith(String(year)))) {
          tmdbId = null;
          detail = null;
        }
      }

      if (!tmdbId) {
        const searchUrl = new URL(tmdbBase + "/search/" + type);
        searchUrl.searchParams.set("query", title);
        if (year) searchUrl.searchParams.set(type === "tv" ? "first_air_date_year" : "year", String(year));
        searchUrl.searchParams.set("include_adult", "false");
        searchUrl.searchParams.set("api_key", tmdbKey);
        const search = await readJson<{ results?: Array<{ id: number; title?: string; name?: string; release_date?: string; first_air_date?: string }> }>(searchUrl.toString(), "TMDB");
        const exact = (search.results ?? []).filter((item) =>
          normalize(type === "tv" ? item.name ?? "" : item.title ?? "") === normalize(title));
        const yearMatch = exact.find((item) => {
          const date = type === "tv" ? item.first_air_date : item.release_date;
          return year && date?.slice(0, 4) === String(year);
        });
        const match = yearMatch ?? (exact.length === 1 ? exact[0] : undefined);
        if (!match) { cache.set(key, null); return null; }
        tmdbId = match.id;
        detail = await readJson<Detail>(
          tmdbBase + "/" + type + "/" + tmdbId + "?append_to_response=external_ids&api_key=" + encodeURIComponent(tmdbKey),
          "TMDB",
        );
      }

      if (!detail) return null;
      const result = { tmdbId: detail.id, imdbId: detail.imdb_id ?? detail.external_ids?.imdb_id ?? null };
      cache.set(key, result);
      return result;
    };

    for (let index = 0; index < titles.length; index += 4) {
      const batch = await Promise.all(titles.slice(index, index + 4).map(async (row) => {
        try {
          const ids = await resolve(row);
          if (!ids?.imdbId) return "missing" as const;
          const update: { imdb_id: string; tmdb_id?: number } = { imdb_id: ids.imdbId };
          if (row.tmdb_id !== ids.tmdbId) update.tmdb_id = ids.tmdbId;
          const { error } = await context.supabase.from("catalog_titles")
            .update(update).eq("id", row.id).is("imdb_id", null);
          if (error) return "error" as const;
          return "updated" as const;
        } catch {
          return "error" as const;
        }
      }));
      for (const result of batch) {
        if (result === "updated") updated++;
        else if (result === "missing") noMatch++;
        else errors++;
      }
    }
    return { checked: titles.length, updated, noMatch, errors };
  });

export const downloadMetadataPoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    posterUrl: z.string().url().refine((value) => {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === "image.tmdb.org" && url.pathname.startsWith("/t/p/");
    }, "Only official TMDB poster URLs are allowed."),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can download poster artwork.");
    const response = await fetch(data.posterUrl, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("The high-resolution poster could not be downloaded. You can still use the metadata and upload artwork manually.");
    const type = response.headers.get("content-type") ?? "";
    if (!/^image\/(jpeg|png|webp)$/i.test(type)) throw new Error("TMDB returned an unsupported poster image.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 12 * 1024 * 1024) throw new Error("The poster is larger than 12 MB. Upload a smaller image manually.");
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return { dataUrl: `data:${type};base64,${btoa(binary)}`, contentType: type };
  });

/** Backfill trailers for published titles only; never overwrite an existing trailer. */
export const backfillPublishedTrailers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({}).parse(input ?? {}))
  .handler(async ({ context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can add catalogue trailers.");
    const tmdbKey = process.env["TMDB_API_KEY"];
    if (!tmdbKey) throw new Error("Trailer lookup is not configured. Add TMDB_API_KEY to the server environment.");

    const titles: { id: string; name: string; kind: string; series_name: string | null; year: number | null }[] = [];
    for (let from = 0; from < 20000; from += 500) {
      const { data, error } = await context.supabase.from("catalog_titles")
        .select("id,name,kind,series_name,year").eq("published", true).eq("archived", false)
        .is("trailer_url", null).order("id").range(from, from + 499);
      if (error) throw new Error("Could not load published titles: " + error.message);
      titles.push(...(data ?? []));
      if (!data || data.length < 500) break;
    }

    const cache = new Map<string, string | null>();
    let updated = 0, noMatch = 0, errors = 0;
    const findTrailer = async (title: typeof titles[number]): Promise<string | null> => {
      const kind = title.kind === "series" ? "tv" : "movie";
      const rawName = (title.series_name || title.name || "").trim();
      const cleanName = rawName.replace(/downloaded from.*$/i, "")
        .replace(/[([][^)\]]*[)\]]/g, " ")
        .replace(/\b(web[- ]?rip|web[- ]?dl|bluray|brrip|hdrip|dvdrip|hdtv|x26[45]|h\.?26[45]|hevc|aac|\d{3,4}p|yts|rarbg)\b.*$/i, "")
        .replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
      if (!cleanName) return null;
      const cacheKey = kind + "|" + cleanName.toLocaleLowerCase() + "|" + (title.year ?? "");
      if (cache.has(cacheKey)) return cache.get(cacheKey) ?? null;

      const search = await readJson<{ results?: (TmdbMovie & TmdbTv)[] }>(
        tmdbBase + "/search/" + kind + "?query=" + encodeURIComponent(cleanName) + "&include_adult=false&api_key=" + encodeURIComponent(tmdbKey), "TMDB",
      );
      const normalized = cleanName.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const candidates = (search.results ?? []).filter((item) => {
        const candidateName = (kind === "tv" ? item.name : item.title) ?? "";
        return candidateName.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === normalized;
      });
      const matching = candidates.find((item) => {
        const date = kind === "tv" ? item.first_air_date : item.release_date;
        return title.year && date?.slice(0, 4) === String(title.year);
      }) ?? candidates[0];
      if (!matching) { cache.set(cacheKey, null); return null; }

      const detail = await readJson<TmdbDetails>(
        tmdbBase + "/" + kind + "/" + matching.id + "?append_to_response=videos&api_key=" + encodeURIComponent(tmdbKey), "TMDB",
      );
      const videos = (detail.videos?.results ?? []).filter((video) =>
        video.site === "YouTube" && video.type === "Trailer" && /^[A-Za-z0-9_-]{6,}$/.test(video.key));
      const selected = videos.find((video) => video.official && video.iso_639_1 === "en")
        ?? videos.find((video) => video.official)
        ?? videos.find((video) => video.iso_639_1 === "en")
        ?? videos[0];
      const url = selected ? "https://www.youtube.com/watch?v=" + selected.key : null;
      cache.set(cacheKey, url);
      return url;
    };

    for (let index = 0; index < titles.length; index += 4) {
      const results = await Promise.all(titles.slice(index, index + 4).map(async (title) => {
        try {
          const trailerUrl = await findTrailer(title);
          if (!trailerUrl) return "missing" as const;
          const { data, error } = await context.supabase.from("catalog_titles")
            .update({ trailer_url: trailerUrl }).eq("id", title.id).eq("published", true)
            .eq("archived", false).is("trailer_url", null).select("id").maybeSingle();
          if (error) throw error;
          return data ? "updated" as const : "missing" as const;
        } catch { return "error" as const; }
      }));
      for (const result of results) {
        if (result === "updated") updated++;
        else if (result === "error") errors++;
        else noMatch++;
      }
    }
    return { checked: titles.length, updated, noMatch, errors };
  });
