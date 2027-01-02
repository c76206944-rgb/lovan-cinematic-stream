import { createFileRoute } from "@tanstack/react-router";
import { normalizeTitleKey } from "@/data/titles";
import { posterContentType } from "@/lib/poster-url";

/**
 * Stable public image endpoint for social crawlers.
 * The media bucket and object-storage buckets remain private; this route reads
 * the poster server-side and returns only the image bytes for published titles.
 */
export const Route = createFileRoute("/api/share-poster/$titleId")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: title, error: titleError } = await supabaseAdmin
            .from("catalog_titles")
            .select("poster_url, kind, series_name, name, tmdb_id")
            .eq("id", params.titleId)
            .eq("published", true)
            .eq("archived", false)
            .maybeSingle();

          if (titleError) {
            console.error("[share-poster] Catalogue lookup failed:", titleError);
            return new Response("Poster temporarily unavailable", { status: 503 });
          }
          if (!title) return new Response("Not found", { status: 404 });

          // Try the title's own poster first, then other published episodes in
          // the same series. This also recovers when an assigned poster object
          // has gone missing from its original storage location.
          const candidates: string[] = [];
          if (title.poster_url) candidates.push(title.poster_url);

          if (title.kind === "series") {
            const seriesKey = title.series_name || title.name;
            const { data: episodes, error: episodesError } = await supabaseAdmin
              .from("catalog_titles")
              .select("poster_url")
              .eq("published", true)
              .eq("archived", false)
              .eq("kind", "series")
              .eq("series_name", seriesKey)
              .not("poster_url", "is", null)
              .order("season", { ascending: true })
              .order("episode", { ascending: true })
              .limit(20);
            if (episodesError) {
              console.warn("[share-poster] Could not load series poster fallbacks:", episodesError);
            }
            for (const episode of episodes ?? []) {
              if (episode.poster_url && !candidates.includes(episode.poster_url)) {
                candidates.push(episode.poster_url);
              }
            }

            // Imported seasons sometimes differ only by punctuation in their
            // series name. Match normalized names if the exact lookup has no poster.
            if (!candidates.length) {
              const { data: posterRows, error: posterRowsError } = await supabaseAdmin
                .from("catalog_titles")
                .select("name, series_name, poster_url, season, episode")
                .eq("published", true)
                .eq("archived", false)
                .eq("kind", "series")
                .not("poster_url", "is", null)
                .order("season", { ascending: true })
                .order("episode", { ascending: true })
                .limit(2000);
              if (posterRowsError) {
                console.warn("[share-poster] Normalized poster lookup failed:", posterRowsError);
              } else {
                const wanted = normalizeTitleKey(seriesKey);
                for (const item of posterRows ?? []) {
                  if (normalizeTitleKey(item.series_name || item.name) === wanted
                    && item.poster_url && !candidates.includes(item.poster_url)) {
                    candidates.push(item.poster_url);
                  }
                }
              }
            }
          }

          const cacheHeaders = {
            "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
            "X-Content-Type-Options": "nosniff",
          };
          const tmdbImageUrl = async (): Promise<string | null> => {
            const tmdbId = Number(title.tmdb_id);
            const apiKey = process.env["TMDB_API_KEY"];
            if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !apiKey) return null;
            try {
              const mediaType = title.kind === "series" ? "tv" : "movie";
              const detailsUrl = new URL(`https://api.themoviedb.org/3/${mediaType}/${tmdbId}`);
              detailsUrl.searchParams.set("api_key", apiKey);
              const response = await fetch(detailsUrl, {
                headers: { accept: "application/json" },
                signal: AbortSignal.timeout(8000),
              });
              if (!response.ok) return null;
              const details = await response.json() as { poster_path?: string | null };
              return details.poster_path
                ? `https://image.tmdb.org/t/p/w500${details.poster_path}`
                : null;
            } catch {
              return null;
            }
          };
          const asTmdbThumbnail = (url: string): string | null => {
            try {
              const parsed = new URL(url);
              if (parsed.hostname !== "image.tmdb.org") return null;
              const match = parsed.pathname.match(/^\/t\/p\/(?:original|w[0-9]+)\/(.+)$/i);
              return match ? `https://image.tmdb.org/t/p/w500/${match[1]}` : null;
            } catch {
              return null;
            }
          };
          const redirectToThumbnail = (url: string) => new Response(null, {
            status: 302,
            headers: { Location: url, ...cacheHeaders },
          });

          // Titles without an uploaded poster can still use their TMDB artwork.
          if (!candidates.length) {
            const thumbnail = await tmdbImageUrl();
            if (thumbnail) return redirectToThumbnail(thumbnail);
            return new Response("Poster not found", { status: 404 });
          }

          const { b2Configured, presign } = await import("@/lib/r2.server");
          let image: Blob | null = null;

          for (const posterPath of candidates) {
            try {
              if (/^https:\/\//i.test(posterPath)) {
                const upstream = await fetch(posterPath, { signal: AbortSignal.timeout(12000) });
                if (upstream.ok) image = await upstream.blob();
              } else if (/^(r2|b2)\//.test(posterPath)) {
                const signedUrl = await presign("GET", posterPath, 120);
                const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(12000) });
                if (upstream.ok) image = await upstream.blob();
              } else {
                // Older catalogue rows store plain object keys. Newer deployments
                // may have moved those objects to B2 without changing the DB path.
                if (b2Configured()) {
                  try {
                    const signedUrl = await presign("GET", `b2/${posterPath}`, 120);
                    const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(8000) });
                    if (upstream.ok) image = await upstream.blob();
                  } catch {
                    // Still try the original media bucket when B2 is unavailable.
                  }
                }

                // Preserve compatibility with posters that still live in Supabase Storage.
                if (!image) {
                  const { data, error } = await supabaseAdmin.storage.from("media").download(posterPath);
                  if (!error && data) image = data;
                }
              }

              if (image) {
                const type = posterContentType(new Uint8Array(await image.slice(0, 16).arrayBuffer()), image.type);
                if (type) {
                  image = image.slice(0, image.size, type);
                  break;
                }
              }
              image = null;
            } catch (posterError) {
              console.warn("[share-poster] Poster candidate unavailable:", posterError);
              image = null;
            }
          }

          if (!image) {
            const thumbnail = await tmdbImageUrl();
            if (thumbnail) return redirectToThumbnail(thumbnail);
            return new Response("Poster unavailable", { status: 404, headers: { "Cache-Control": "no-store" } });
          }

          // WhatsApp rejects large Open Graph images. If the stored original is
          // over 300 KB, prefer the title's lightweight TMDB w500 poster.
          if (image.size > 300 * 1024 && title.tmdb_id) {
            const thumbnail = await tmdbImageUrl();
            if (thumbnail) return redirectToThumbnail(thumbnail);
          }

          const contentType = image.type || "image/jpeg";
          if (!contentType.startsWith("image/")) {
            return new Response("Invalid poster", { status: 415 });
          }

          return new Response(image, {
            status: 200,
            headers: {
              "Content-Type": contentType,
              "Content-Length": String(image.size),
              "Content-Disposition": "inline",
              ...cacheHeaders,
            },
          });
        } catch (error) {
          console.error("[share-poster] Failed to serve poster:", error);
          return new Response("Poster temporarily unavailable", {
            status: 503,
            headers: { "Cache-Control": "public, max-age=60" },
          });
        }
      },
    },
  },
});
