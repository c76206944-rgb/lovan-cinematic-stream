import { createFileRoute } from "@tanstack/react-router";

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
          const { data: title } = await supabaseAdmin
            .from("catalog_titles")
            .select("poster_url, kind, series_name, name")
            .eq("id", params.titleId)
            .eq("published", true)
            .eq("archived", false)
            .maybeSingle();

          if (!title) return new Response("Not found", { status: 404 });

          let posterPath = title.poster_url;
          if (!posterPath && title.kind === "series") {
            const seriesKey = title.series_name || title.name;
            const { data: episode } = await supabaseAdmin
              .from("catalog_titles")
              .select("poster_url")
              .eq("published", true)
              .eq("archived", false)
              .eq("kind", "series")
              .eq("series_name", seriesKey)
              .not("poster_url", "is", null)
              .order("season", { ascending: true })
              .order("episode", { ascending: true })
              .limit(1)
              .maybeSingle();
            posterPath = episode?.poster_url ?? null;
          }

          if (!posterPath) return new Response("Poster not found", { status: 404 });

          let image: Blob;
          if (/^https:\/\//i.test(posterPath)) {
            const upstream = await fetch(posterPath, { signal: AbortSignal.timeout(12000) });
            if (!upstream.ok) return new Response("Poster unavailable", { status: 404 });
            image = await upstream.blob();
          } else if (/^(r2|b2)\//.test(posterPath)) {
            const { presign } = await import("@/lib/r2.server");
            const signedUrl = await presign("GET", posterPath, 120);
            const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(12000) });
            if (!upstream.ok) return new Response("Poster unavailable", { status: 404 });
            image = await upstream.blob();
          } else {
            const { data, error } = await supabaseAdmin.storage.from("media").download(posterPath);
            if (error || !data) return new Response("Poster unavailable", { status: 404 });
            image = data;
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
              "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
              "X-Content-Type-Options": "nosniff",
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
