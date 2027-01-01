import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_ORIGINS = new Set(["https://lovan.site", "https://www.lovan.site"]);
const ALLOWED_EVENTS = new Set(["video_start", "video_progress", "video_complete", "video_error"]);

export const Route = createFileRoute("/api/viewer-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const origin = request.headers.get("origin");
        if (!origin || !ALLOWED_ORIGINS.has(origin)) {
          return Response.json({ error: "Origin not allowed" }, { status: 403 });
        }

        try {
          const body = await request.json() as Record<string, unknown>;
          const visitorId = typeof body["visitor_id"] === "string" ? body["visitor_id"] : "";
          const eventName = typeof body["event_name"] === "string" ? body["event_name"] : "";
          const titleId = typeof body["title_id"] === "string" ? body["title_id"] : null;
          const viewerType = body["viewer_type"] === "registered" ? "registered" : body["viewer_type"] === "guest" ? "guest" : null;
          const titleName = typeof body["title_name"] === "string" ? body["title_name"].slice(0, 200) : "";
          const contentType = body["content_type"] === "episode" ? "episode" : body["content_type"] === "movie" ? "movie" : null;
          const episodeLabel = typeof body["episode_label"] === "string" ? body["episode_label"].slice(0, 80) : null;
          const percent = typeof body["percent_watched"] === "number" ? body["percent_watched"] : null;

          if (!UUID.test(visitorId) || !ALLOWED_EVENTS.has(eventName) || !viewerType || !contentType) {
            return Response.json({ error: "Invalid event" }, { status: 400 });
          }
          if (titleId && !UUID.test(titleId)) {
            return Response.json({ error: "Invalid title" }, { status: 400 });
          }
          if (percent !== null && (!Number.isInteger(percent) || percent < 0 || percent > 100)) {
            return Response.json({ error: "Invalid progress" }, { status: 400 });
          }

          const db = supabaseAdmin as any;
          const { error } = await db.from("viewer_events").insert({
            visitor_id: visitorId,
            viewer_type: viewerType,
            event_name: eventName,
            title_id: titleId,
            title_name: titleName,
            content_type: contentType,
            episode_label: episodeLabel,
            percent_watched: percent,
          });
          if (error) {
            console.error("[viewer-events] insert failed:", error.message);
            return Response.json({ error: "Could not record event" }, { status: 503 });
          }
          return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
        } catch {
          return Response.json({ error: "Invalid request" }, { status: 400 });
        }
      },
    },
  },
});
