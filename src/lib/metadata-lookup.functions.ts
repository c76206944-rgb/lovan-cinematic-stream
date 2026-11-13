import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const LookupInput = z.object({ query: z.string().trim().min(1).max(300) });

type OmdbTitle = {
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
};

type TmdbTitle = {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genre_ids?: number[];
  imdb_id?: string | null;
};

const TMDB_IMAGE = "https://image.tmdb.org/t/p";
const TMDB_GENRES: Record<number, string> = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
  27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
  878: "Science Fiction", 10770: "TV Movie", 53: "Thriller", 10752: "War",
  37: "Western", 10759: "Action & Adventure", 10762: "Kids", 10763: "News",
  10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk",
  10768: "War & Politics",
};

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
  .handler(async ({ data, context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can look up title metadata.");

    const omdbKey = process.env.OMDB_API_KEY;
    const tmdbKey = process.env.TMDB_API_KEY;
    if (!omdbKey || !tmdbKey) {
      throw new Error("Metadata lookup is not configured. Add OMDB_API_KEY and TMDB_API_KEY to the server environment.");
    }

    const query = data.query.trim();
    const imdbId = imdbIdFromQuery(query);
    const omdbBase = "https://www.omdbapi.com/";
    const tmdbBase = "https://api.themoviedb.org/3";
    const candidates: { imdbID?: string; Title?: string; Year?: string; Type?: string; tmdbID?: number }[] = [];

    const tmdbId = /^\d{1,12}$/.test(query) ? Number(query) : null;
    if (imdbId) {
      candidates.push({ imdbID: imdbId });
    } else if (tmdbId) {
      const detail = await readJson<TmdbTitle>(`${tmdbBase}/movie/${tmdbId}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB").catch(async () =>
        readJson<TmdbTitle>(`${tmdbBase}/tv/${tmdbId}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB"));
      candidates.push({ Title: detail.title ?? detail.name, Year: (detail.release_date ?? detail.first_air_date ?? "").slice(0, 4), Type: detail.title ? "movie" : "series", tmdbID: tmdbId });
    } else {
      // OMDb's search endpoint returns multiple matches and is case-insensitive.
      const omdbSearch = new URL(omdbBase);
      omdbSearch.searchParams.set("apikey", omdbKey);
      omdbSearch.searchParams.set("s", query);
      const omdbResults = await readJson<{ Search?: typeof candidates; Response?: string; Error?: string }>(omdbSearch.toString(), "OMDb");
      candidates.push(...(omdbResults.Search ?? []));

      // TMDB's multi-search broadens results and often recovers titles when the input
      // contains a minor spelling error or the title is indexed under another type.
      const tmdbSearch = await readJson<{ results?: (TmdbTitle & { media_type?: string })[] }>(
        `${tmdbBase}/search/multi?query=${encodeURIComponent(query)}&include_adult=false&api_key=${encodeURIComponent(tmdbKey)}`,
        "TMDB",
      );
      for (const item of (tmdbSearch.results ?? []).filter((x) => x.media_type === "movie" || x.media_type === "tv").slice(0, 8)) {
        const mediaType = item.media_type === "tv" ? "series" : "movie";
        const existing = candidates.some((x) => (x.Title ?? "").toLocaleLowerCase() === (item.title ?? item.name ?? "").toLocaleLowerCase());
        if (!existing) candidates.push({ Title: item.title ?? item.name, Year: (item.release_date ?? item.first_air_date ?? "").slice(0, 4), Type: mediaType });
      }
    }

    if (!candidates.length) throw new Error("No close matches found. Try another spelling, add the release year, or use an IMDb ID/URL.");

    const results = await Promise.all(candidates.slice(0, 10).map(async (candidate) => {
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
      let tmdbMatch: TmdbTitle | undefined;
      if (candidate.tmdbID) {
        const type = candidate.Type === "series" ? "tv" : "movie";
        tmdbMatch = await readJson<TmdbTitle>(`${tmdbBase}/${type}/${candidate.tmdbID}?api_key=${encodeURIComponent(tmdbKey)}`, "TMDB").catch(() => undefined);
      }
      if (!tmdbMatch && omdb.imdbID) {
        const found = await readJson<{ movie_results?: TmdbTitle[]; tv_results?: TmdbTitle[] }>(
          `${tmdbBase}/find/${encodeURIComponent(omdb.imdbID)}?external_source=imdb_id&api_key=${encodeURIComponent(tmdbKey)}`,
          "TMDB",
        ).catch(() => ({ movie_results: [], tv_results: [] }));
        tmdbMatch = (type === "tv" ? found.tv_results : found.movie_results)?.[0];
      }
      if (!tmdbMatch) {
        const search = await readJson<{ results?: TmdbTitle[] }>(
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
      let tmdbDetail: {
        genres?: { id: number; name: string }[];
        poster_path?: string | null;
        backdrop_path?: string | null;
        videos?: { results?: { key: string; site: string; type: string; official?: boolean; iso_639_1?: string }[] };
      } | null = null;

      if (tmdbMatch) {
        tmdbDetail = await readJson<NonNullable<typeof tmdbDetail>>(
          tmdbBase + "/" + type + "/" + tmdbMatch.id + "?append_to_response=videos&api_key=" + encodeURIComponent(tmdbKey),
          "TMDB",
        ).catch(() => null);
      }

      // If the IMDb-linked TMDB record has no poster, search other same-title
      // TMDB results and prefer a result with official poster artwork. Match the
      // release year where possible to avoid borrowing art from a remake.
      if (!tmdbDetail?.poster_path && !tmdbMatch?.poster_path) {
        const alternative = await readJson<{ results?: TmdbTitle[] }>(
          tmdbBase + "/search/" + type + "?query=" + encodeURIComponent(omdb.Title) + "&include_adult=false&api_key=" + encodeURIComponent(tmdbKey),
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
          tmdbDetail = await readJson<NonNullable<typeof tmdbDetail>>(
            tmdbBase + "/" + type + "/" + bestAlternative.id + "?append_to_response=videos&api_key=" + encodeURIComponent(tmdbKey),
            "TMDB",
          ).catch(() => null);
        }
      }

      // Prefer TMDB's poster endpoint at a high-resolution size. OMDb's
      // IMDb-associated poster is the fallback when TMDB has no usable artwork.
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

      const runtimeMatch = (omdb.Runtime ?? "").match(/(\\d+)\\s*min/i);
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
        const found = await context.supabase.from("catalog_titles").select("id,video_path").ilike("name", omdb.Title).eq("year", Number((omdb.Year ?? "").slice(0, 4)) || 0).limit(1).maybeSingle();
        duplicate = found.data ?? null;
      }
      return {
        title: omdb.Title,
        tmdbId: resolvedTmdbId,
        imdbId: resolvedImdbId,
        existing_title_id: duplicate?.id ?? null,
        has_video: Boolean(duplicate?.video_path),
        releaseYear: (omdb.Year ?? "").match(/\\d{4}/)?.[0] ?? "",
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

    const unique = new Map<string, NonNullable<(typeof results)[number]>>();
    for (const item of results) {
      if (!item) continue;
      const key = `${item.title.toLocaleLowerCase()}|${item.releaseYear}`;
      if (!unique.has(key)) unique.set(key, item);
    }
    const matches = [...unique.values()].slice(0, 8);
    if (!matches.length) throw new Error("No matching metadata could be retrieved. Try a different spelling or an IMDb ID/URL.");
    return matches;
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


/**
 * Backfill YouTube trailers for already-published catalogue titles.
 * Only exact title matches are accepted; existing trailer URLs are never overwritten.
 */


/** Backfill trailers for published titles only; never overwrite an existing trailer. */
export const backfillPublishedTrailers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({}).parse(input ?? {}))
  .handler(async ({ context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Only studio staff can add catalogue trailers.");
    const tmdbKey = process.env.TMDB_API_KEY;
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

      const search = await readJson<{ results?: TmdbTitle[] }>(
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

      const detail = await readJson<{
        videos?: { results?: { key: string; site: string; type: string; official?: boolean; iso_639_1?: string }[] };
      }>(tmdbBase + "/" + kind + "/" + matching.id + "?append_to_response=videos&api_key=" + encodeURIComponent(tmdbKey), "TMDB");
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
