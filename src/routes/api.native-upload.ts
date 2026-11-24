import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/native-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const authorization = request.headers.get("authorization") || "";
          const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
          if (!token || token.split(".").length !== 3) {
            return Response.json({ error: "Unauthorized" }, { status: 401 });
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: auth, error: authError } = await supabaseAdmin.auth.getUser(token);
          if (authError || !auth.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
          const { data: staff, error: staffError } = await supabaseAdmin.rpc("is_staff", { _user_id: auth.user.id });
          if (staffError || !staff) return Response.json({ error: "Studio access required" }, { status: 403 });

          const body = await request.json() as {
            action?: string;
            path?: string;
            uploadId?: string;
            partNumbers?: number[];
            parts?: { partNumber: number; etag: string }[];
          };
          const path = body.path || "";
          if (!/^(r2|b2)\/videos\/[A-Za-z0-9._-]+$/.test(path)) {
            return Response.json({ error: "Invalid upload path" }, { status: 400 });
          }
          if (!body.uploadId || body.uploadId.length > 1024) {
            return Response.json({ error: "Invalid multipart upload ID" }, { status: 400 });
          }
          const storage = await import("@/lib/r2.server");

          if (body.action === "sign") {
            const numbers = body.partNumbers || [];
            if (!numbers.length || numbers.length > 50 || numbers.some((n) => !Number.isInteger(n) || n < 1 || n > 10000)) {
              return Response.json({ error: "Invalid part numbers" }, { status: 400 });
            }
            const urls = await Promise.all(numbers.map(async (partNumber) => ({
              partNumber,
              url: await storage.presign("PUT", path, 7 * 24 * 60 * 60, {
                partNumber: String(partNumber),
                uploadId: body.uploadId!,
              }),
            })));
            return Response.json({ urls }, { headers: { "Cache-Control": "no-store" } });
          }

          if (body.action === "complete") {
            const parts = body.parts || [];
            if (!parts.length || parts.length > 10000 || parts.some((p) =>
              !Number.isInteger(p.partNumber) || p.partNumber < 1 || p.partNumber > 10000 ||
              typeof p.etag !== "string" || !p.etag.length || p.etag.length > 200
            )) {
              return Response.json({ error: "Invalid completed parts" }, { status: 400 });
            }
            await storage.r2CompleteMultipart(path, body.uploadId, parts);
            return Response.json({ ok: true });
          }

          return Response.json({ error: "Unknown action" }, { status: 400 });
        } catch (error) {
          console.error("[native-upload] Request failed:", error);
          return Response.json({ error: error instanceof Error ? error.message : "Upload request failed" }, { status: 500 });
        }
      },
    },
  },
});
