import { queryOptions, useQuery } from "@tanstack/react-query";
import { getCatalog } from "@/lib/public-catalog.functions";
import { fallbackImage, type Title } from "@/data/titles";
import { isKidsTitle, useKidsMode } from "@/lib/kids-mode";

const CACHE_KEY = "lovan-public-catalog-v3";
const CACHE_MAX_AGE = 4 * 60 * 60 * 1000;

type CatalogCache = { savedAt: number; titles: Title[] };

function readCatalogCache(): Title[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const cache = JSON.parse(raw) as CatalogCache;
    if (!cache.savedAt || Date.now() - cache.savedAt > CACHE_MAX_AGE || !Array.isArray(cache.titles)) {
      window.localStorage.removeItem(CACHE_KEY);
      return [];
    }
    return cache.titles;
  } catch {
    return [];
  }
}

function writeCatalogCache(titles: Title[]): void {
  if (typeof window === "undefined" || titles.length === 0) return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), titles } satisfies CatalogCache));
  } catch {
    // Storage can be full or disabled; the live catalogue must still work.
  }
}

export const catalogQuery = queryOptions({
  queryKey: ["public-catalog"],
  queryFn: async () => {
    const cached = readCatalogCache();
    if (typeof navigator !== "undefined" && !navigator.onLine) return cached;
    const connection = typeof navigator !== "undefined"
      ? (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection
      : undefined;
    if (cached.length > 0 && (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? ""))) return cached;
    try {
      const fresh = (await getCatalog()).map((t) => ({ ...t, image: t.image || fallbackImage(t.id) }));
      // The server function safely returns an empty array on transient server failures.
      if (fresh.length > 0) writeCatalogCache(fresh);
      return fresh.length > 0 ? fresh : cached;
    } catch {
      return cached;
    }
  },
  staleTime: 3 * 60_000,
  gcTime: 30 * 60_000,
  retry: 1,
  retryDelay: 1200,
});

/** Published titles. In kids mode only family and animation titles are returned. */
export function useCatalog(): { titles: Title[]; loading: boolean } {
  const q = useQuery(catalogQuery);
  const kids = useKidsMode();
  const all = q.data ?? [];
  return { titles: kids ? all.filter(isKidsTitle) : all, loading: q.isLoading };
}
