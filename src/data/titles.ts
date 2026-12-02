import still01 from "@/assets/still-01.jpg";
import still02 from "@/assets/still-02.jpg";
import still03 from "@/assets/still-03.jpg";
import still04 from "@/assets/still-04.jpg";

export type TitleKind = "movie" | "series";

export type Title = {
  id: string;
  name: string;
  year: number;
  kind: TitleKind;
  country: string;
  language: string;
  genres: string[];
  runtime: string;
  maturity: string;
  image: string;
  trailerUrl?: string | null;
  synopsis: string;
  director: string;
  cast: string[];
  seriesName: string;
  season: number | null;
  episode: number | null;
  episodeTitle: string;
  hasVideo: boolean;
  canDownload: boolean;
  streamStatus?: "self_hosted" | "stream_only" | "coming_soon";
  tmdbId?: number | null;
  imdbId?: string | null;
  translatedForUganda?: boolean;
  addedAt: string;
  /** Size of the video file in bytes, when known. */
  bytes?: number | null;
};

export type Rail = { id: string; heading: string; items: Title[] };

const fallbacks = [still01, still02, still03, still04];
/** Artwork used when a title has no poster yet. */
export const fallbackImage = (id: string) => fallbacks[(id.charCodeAt(0) + id.charCodeAt(1)) % fallbacks.length] as string;

/** Stable grouping key: ignores case, spaces and punctuation without changing stored titles. */
export function normalizeTitleKey(value: string): string {
  return value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** One card per series (its first episode) plus every film. */
export function collapseSeries(items: Title[]): Title[] {
  const seen = new Set<string>();
  const sorted = [...items].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
  const out: Title[] = [];
  for (const t of sorted) {
    if (t.kind === "series") {
      const key = normalizeTitleKey(t.seriesName || t.name);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(t);
  }
  return out.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.addedAt.localeCompare(a.addedAt));
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** Search is typo-tolerant, including alternate spellings and an optional year suffix. */
export function matchesSearch(t: Title, q: string) {
  const trimmed = q.trim().toLowerCase();
  // Treat a trailing year as a separate filter, so "Ramayanam 2026"
  // can match the stored title "Ramayana" without comparing the year as title text.
  const yearMatch = trimmed.match(/^(.*?)\\s+(18|19|20|21)\\d{2}$/);
  const titleQuery = (yearMatch?.[1] ?? trimmed).trim();
  const requestedYear = yearMatch ? Number(trimmed.slice(-4)) : null;
  if (requestedYear !== null && Number(t.year) !== requestedYear) return false;

  const fields = [t.name, t.seriesName, t.episodeTitle, t.country, t.language, t.director, t.synopsis, String(t.year), ...t.genres, ...t.cast];
  const raw = fields.join(" ").toLowerCase();
  if (!yearMatch && raw.includes(trimmed)) return true;
  if (yearMatch && [t.name, t.seriesName, t.episodeTitle].some((field) => field.toLowerCase().includes(titleQuery))) return true;

  const needle = normalizeTitleKey(titleQuery);
  if (needle.length < 4) return false;
  const haystack = normalizeTitleKey(fields.join(" "));
  if (!yearMatch && haystack.includes(needle)) return true;
  // Compare title-like fields independently so alternate spellings and small typos work.
  return [t.name, t.seriesName, t.episodeTitle]
    .filter(Boolean)
    .some((field) => {
      const candidate = normalizeTitleKey(field);
      const limit = needle.length >= 12 ? 2 : needle.length >= 6 ? 1 : 0;
      return candidate.length >= needle.length - limit &&
        candidate.length <= needle.length + limit &&
        editDistance(candidate, needle) <= limit;
    });
}

export const uniq = (values: string[]) => Array.from(new Set(values.filter(Boolean))).sort();

export function buildRails(all: Title[]): Rail[] {
  const items = collapseSeries(all);
  const rails: Rail[] = [
    { id: "new", heading: "New on LOVAN", items: items.slice(0, 12) },
    { id: "movies", heading: "Movies", items: items.filter((t) => t.kind === "movie") },
    { id: "series", heading: "Series", items: items.filter((t) => t.kind === "series") },
  ];
  for (const g of uniq(items.flatMap((t) => t.genres))) {
    rails.push({ id: `genre-${g}`, heading: g, items: items.filter((t) => t.genres.includes(g)) });
  }
  return rails;
}
