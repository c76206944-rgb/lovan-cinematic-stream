import { createFileRoute } from "@tanstack/react-router";

const SITE_URL = "https://lovan.site";
const PUBLIC_PATHS = [
  "/",
  "/home",
  "/explore",
  "/movies",
  "/series",
  "/genres",
  "/new-releases",
  "/trending",
  "/help",
  "/contact",
  "/terms",
  "/privacy",
  "/cookie-policy",
  "/removal-request",
];

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSitemap(titles: { id: string; updated_at: string }[]): string {
  const staticUrls = PUBLIC_PATHS.map(
    (path) => `  <url><loc>${SITE_URL}${xmlEscape(path)}</loc></url>`,
  );
  const titleUrls = titles.map((title) => {
    const lastmod = new Date(title.updated_at).toISOString().slice(0, 10);
    return `  <url><loc>${SITE_URL}/title/${encodeURIComponent(title.id)}</loc><lastmod>${lastmod}</lastmod></url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...staticUrls,
    ...titleUrls,
    "</urlset>",
    "",
  ].join("\n");
}

/**
 * Keep the sitemap current with the public catalogue. Only published,
 * non-archived titles are exposed; private account/admin routes are excluded.
 */
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const titles: { id: string; updated_at: string }[] = [];
          const pageSize = 1000;
          const maxUrls = 50000;

          // Supabase REST APIs commonly cap a response at 1,000 rows. Page
          // explicitly so large catalogues are not silently truncated.
          for (let offset = 0; offset < maxUrls; offset += pageSize) {
            const { data, error } = await supabaseAdmin
              .from("catalog_titles")
              .select("id, updated_at")
              .eq("published", true)
              .eq("archived", false)
              .order("id", { ascending: true })
              .range(offset, Math.min(offset + pageSize, maxUrls) - 1);

            if (error) {
              console.error("[sitemap] Catalogue query failed:", error);
              return new Response("Sitemap temporarily unavailable", {
                status: 503,
                headers: { "Cache-Control": "no-store" },
              });
            }

            const pageIds = (data ?? [])
              .map((row) => ({ id: row.id, updated_at: row.updated_at }))
              .filter((row) => typeof row.id === "string" && row.id.length > 0 && typeof row.updated_at === "string");
            titles.push(...pageIds);
            if (pageIds.length < pageSize) break;
          }

          const xml = buildSitemap(titles);

          return new Response(xml, {
            status: 200,
            headers: {
              "Content-Type": "application/xml; charset=utf-8",
              "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=3600",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch (error) {
          console.error("[sitemap] Failed to generate sitemap:", error);
          return new Response("Sitemap temporarily unavailable", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }
      },
    },
  },
});
