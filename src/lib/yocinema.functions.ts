import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const base = "https://api.yocinema.cc.cd/api/v1";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const auth = z.object({ accessToken: z.string().min(1).max(8192) });
const text = (v: unknown) => typeof v === "string" ? v : "";
const num = (v: unknown) => Number.isInteger(Number(v)) ? Number(v) : 0;
const obj = (v: unknown): Record<string, any> => v && typeof v === "object" ? v as Record<string, any> : {};

async function authorize(token: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) throw new Error("Sign in to access Uganda translated movies and series.");

  // Staff/admin accounts need to manage the licensed catalogue even when
  // their personal country preference is not Uganda. Query roles with the
  // service-role client: is_staff() is SECURITY INVOKER and depends on
  // auth.uid(), which is absent in a service-role RPC call.
  const { data: staffRole, error: staffError } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("user_id", data.user.id)
    .limit(1)
    .maybeSingle();
  if (staffError) throw new Error("Could not verify LOVAN staff permissions.");
  if (staffRole?.user_id === data.user.id) return data.user.id;

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("country_code")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (profileError || !profile || String(profile.country_code).toUpperCase() !== "UG") {
    throw new Error("This collection is available only to signed-in users who selected Uganda as their country.");
  }
  return data.user.id;
}

async function request(path: string, init: RequestInit = {}) {
  const key = process.env.YOCINEMA_API_KEY;
  if (!key) throw new Error("Translated streaming is not configured yet.");
  const response = await fetch(base + path, { ...init, headers: { "X-API-Key": key, Accept: "application/json", ...init.headers }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Translated streaming is temporarily unavailable.");
  const json = obj(await response.json());
  if (json.success === false) throw new Error("Translated streaming is temporarily unavailable.");
  return obj(json.data ?? json);
}

function safeImage(v: unknown) {
  try { const u = new URL(text(v)); return u.protocol === "https:" ? u.href : ""; } catch { return ""; }
}
function movie(v: unknown) {
  const m = obj(v);
  return { id: text(m._id ?? m.id), title: text(m.title), description: text(m.description), cover: text(m.cover ?? m.poster ?? m.image), vj: text(m.vjName), type: text(m.type), year: text(m.releaseDate).slice(0,4) };
}
function episode(v: unknown) {
  const e = obj(v);
  return { season: num(e.season), episode: num(e.episode), title: text(e.title) };
}

export const getUgandaTranslatedMovies = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ page: z.number().int().min(1).max(100).default(1), search: z.string().trim().max(100).default("") }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const q = new URLSearchParams({ page: String(data.page), limit: "24" });
    if (data.search) q.set("search", data.search);
    const result = await request("/movies?" + q);
    return { movies: (Array.isArray(result.movies) ? result.movies : []).map(movie).filter((m: any) => m.id && m.title), page: data.page, hasMore: (Array.isArray(result.movies) ? result.movies.length : 0) === 24 };
  });

export const getUgandaTranslatedTitle = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ id }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const result = await request("/movies/" + encodeURIComponent(data.id));
    const m = obj(result.movie ?? result);
    let episodes: unknown[] = Array.isArray(m.episodes) ? m.episodes : [];
    if (Array.isArray(m.seasons)) episodes = m.seasons.flatMap((s: any) => (Array.isArray(s.episodes) ? s.episodes : []).map((e: any) => ({ ...e, season: e.season ?? s.season ?? s.number })));
    if (!episodes.length && /series|tv/i.test(text(m.type))) {
      const e = await request("/movies/" + encodeURIComponent(data.id) + "/episodes");
      episodes = Array.isArray(e.episodes) ? e.episodes : Array.isArray(e.seasons) ? e.seasons.flatMap((s: any) => (s.episodes ?? []).map((ep: any) => ({ ...ep, season: ep.season ?? s.season ?? s.number }))) : [];
    }
    return { ...movie(m), episodes: episodes.map(episode).filter(e => e.season > 0 && e.episode > 0).sort((a,b) => a.season-b.season || a.episode-b.episode) };
  });

export const getUgandaTranslatedPlayback = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ id, season: z.number().int().min(1).max(999).optional(), episode: z.number().int().min(1).max(9999).optional() }).refine(v => (v.season === undefined) === (v.episode === undefined)).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const root = "/movies/" + encodeURIComponent(data.id);
    const path = data.season !== undefined ? root + "/episodes/" + data.season + "/" + data.episode + "/stream" : root + "/stream";
    const result = await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "translated" }) });
    let url: URL;
    try { url = new URL(text(result.streamUrl), base + "/"); } catch { throw new Error("Unable to start translated playback."); }
    if (url.protocol !== "https:" || url.hostname !== new URL(base).hostname) throw new Error("Invalid translated playback URL.");
    return { url: url.href };
  });

export const getUgandaTranslatedArtwork = createServerFn({ method: "POST" })
  .inputValidator((v: unknown) => auth.extend({ cover: z.string().min(1).max(2048) }).parse(v))
  .handler(async ({ data }) => {
    await authorize(data.accessToken);
    const u = new URL(data.cover, base + "/");
    if (u.protocol !== "https:" || u.hostname !== new URL(base).hostname) throw new Error("Invalid artwork URL.");
    const response = await fetch(u, { headers: { "X-API-Key": process.env.YOCINEMA_API_KEY!, Accept: "image/*" }, signal: AbortSignal.timeout(10000), redirect: "error" });
    const type = response.headers.get("content-type")?.split(";")[0] ?? "";
    if (!response.ok || !["image/jpeg","image/png","image/webp"].includes(type)) throw new Error("Artwork unavailable.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 2000000) throw new Error("Artwork too large.");
    return { src: "data:" + type + ";base64," + Buffer.from(bytes).toString("base64") };
  });
