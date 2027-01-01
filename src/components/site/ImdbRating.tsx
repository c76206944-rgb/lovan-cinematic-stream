import { createServerFn, useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

const cache = new Map<string, { value: number | null; until: number }>();
export const fetchImdbRatings = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ ids: z.array(z.string().regex(/^tt\\d+$/)).max(500) }).parse(input))
  .handler(async ({ data }) => {
    const key = process.env["OMDB_API_KEY"];
    const result: Record<string, number | null> = {};
    if (!key) return result;
    const ids = [...new Set(data.ids)];
    for (let start = 0; start < ids.length; start += 20) {
      await Promise.all(ids.slice(start, start + 20).map(async (id) => {
      const old = cache.get(id);
      if (old && old.until > Date.now()) { result[id] = old.value; return; }
      try {
        const url = new URL("https://www.omdbapi.com/");
        url.searchParams.set("apikey", key);
        url.searchParams.set("i", id);
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) return;
        const payload = await response.json() as { imdbID?: string; imdbRating?: string; Response?: string };
        if (payload.Response !== "True" || payload.imdbID !== id) return;
        const value = Number(payload.imdbRating);
        const rating = payload.imdbRating && payload.imdbRating !== "N/A" && Number.isFinite(value) && value >= 0 && value <= 10 ? value : null;
        result[id] = rating;
        cache.set(id, { value: rating, until: Date.now() + 24 * 60 * 60 * 1000 });
        if (cache.size > 1000) cache.delete(cache.keys().next().value!);
      } catch { /* Ratings are optional; playback and catalogue remain usable. */ }
      }));
    }
    return result;
  });

export function useImdbRatings(ids: (string | null | undefined)[]) {
  const fetchRatings = useServerFn(fetchImdbRatings);
  const valid = [...new Set(ids.filter((id): id is string => typeof id === "string" && /^tt\d+$/.test(id)))].slice(0, 500);
  return useQuery({
    queryKey: ["imdb-ratings", ...valid],
    queryFn: () => fetchRatings({ data: { ids: valid } }),
    enabled: valid.length > 0,
    staleTime: 24 * 60 * 60 * 1000,
    retry: false,
  }).data ?? {};
}

export function ImdbRating({ id, ratings }: { id?: string | null | undefined; ratings: Record<string, number | null> }) {
  const rating = id ? ratings[id] : null;
  if (rating == null) return null;
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5C518]" aria-label={`IMDb rating ${rating.toFixed(1)} out of 10`}>★ IMDb {rating.toFixed(1)}</span>;
}
