import { queryOptions, useQuery } from "@tanstack/react-query";
import { getCatalog } from "@/lib/public-catalog.functions";
import { fallbackImage, type Title } from "@/data/titles";
import { isKidsTitle, useKidsMode } from "@/lib/kids-mode";
import { useAccount, type Account } from "@/lib/use-account";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "lovan-public-catalog-v4";

type CatalogCache = { savedAt: number; titles: Title[] };

function readCatalogCache(cacheKey = CACHE_KEY): Title[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(cacheKey);
    if (!raw) return [];
    const cache = JSON.parse(raw) as CatalogCache;
    if (!cache.savedAt || !Array.isArray(cache.titles)) {
      window.localStorage.removeItem(cacheKey);
      return [];
    }
    // Keep stale-but-valid data as a fallback; only a successful full refresh
    // should replace it. This is intentionally not a reason to hide titles.
    return cache.titles;
  } catch {
    return [];
  }
}

function writeCatalogCache(titles: Title[], cacheKey = CACHE_KEY): void {
  if (typeof window === "undefined" || titles.length === 0) return;
  try {
    window.localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), titles } satisfies CatalogCache));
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
      const fresh = (await getCatalog({ data: {} })).map((t) => ({ ...t, image: t.image || fallbackImage(t.id) }));
      // The server function safely returns an empty array on transient server failures.
      if (fresh.length > 0) writeCatalogCache(fresh);
      return fresh.length > 0 ? fresh : cached;
    } catch (error) {
      // A failed refresh must not replace or erase the last known-good list.
      if (cached.length > 0) return cached;
      throw error;
    }
  },
  staleTime: 3 * 60_000,
  gcTime: 30 * 60_000,
  retry: 1,
  retryDelay: 1200,
});

/** A viewer-scoped query prevents one account's regional catalogue being reused by another account. */
function viewerCatalogQuery(account: Account) {
  const cacheKey = `lovan-public-catalog-v5-${account.userId ?? "public"}-${account.countryCode}-${account.staff ? "staff" : "viewer"}`;
  return queryOptions({
    queryKey: ["public-catalog", account.userId, account.countryCode, account.staff],
    placeholderData: () => {
      const cached = readCatalogCache(cacheKey);
      return cached.length ? cached : undefined;
    },
    queryFn: async () => {
      const cached = readCatalogCache(cacheKey);
      if (typeof navigator !== "undefined" && !navigator.onLine) return cached;
      const connection = typeof navigator !== "undefined"
        ? (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection
        : undefined;
      if (cached.length > 0 && (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? ""))) return cached;
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const fresh = (await Promise.race([
          getCatalog({ data: { accessToken: sessionData.session?.access_token } }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Catalogue request timed out.")), 15000)),
        ])).map((t) => ({ ...t, image: t.image || fallbackImage(t.id) }));
        if (fresh.length > 0) writeCatalogCache(fresh, cacheKey);
        return fresh.length > 0 ? fresh : cached;
      } catch (error) {
        if (cached.length > 0) return cached;
        throw error;
      }
    },
    staleTime: 3 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
    retryDelay: 1200,
  });
}

/** Published titles. Uganda viewers and staff see translated titles alongside the regular catalogue. */
export function useCatalog() {
  const account = useAccount();
  const q = useQuery(viewerCatalogQuery(account));
  const kids = useKidsMode();
  const all = (q.data ?? []).filter((title) => account.staff || account.countryCode === "UG" || !title.translatedForUganda);
  return { titles: kids ? all.filter(isKidsTitle) : all, loading: q.isLoading, error: q.isError, retry: q.refetch };
}

/** Uganda-only translated collection; non-Ugandan accounts receive no titles. */
export function useTranslatedCatalog(): { titles: Title[]; loading: boolean } {
  const account = useAccount();
  const q = useQuery(viewerCatalogQuery(account));
  const kids = useKidsMode();
  const all = account.staff || account.countryCode === "UG"
    ? (q.data ?? []).filter((title) => title.translatedForUganda)
    : [];
  return { titles: kids ? all.filter(isKidsTitle) : all, loading: q.isLoading };
}
