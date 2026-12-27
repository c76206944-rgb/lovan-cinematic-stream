import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AdminTabs, StaffGate } from "@/components/site/AdminTabs";
import {
  getUgandaTranslatedMovies,
  getUgandaTranslatedTitle,
  getUgandaTranslatedPlayback,
  getUgandaTranslatedArtwork,
  importUgandaTranslatedTitle,
} from "@/lib/yocinema.functions";

export const Route = createFileRoute("/_authenticated/admin_/yocinema")({
  head: () => ({ meta: [{ title: "YoCinema Library | LOVAN Studio" }, { name: "robots", content: "noindex" }] }),
  component: YoCinemaAdmin,
});

type Movie = { id: string; title: string; description: string; cover: string; vj: string; type: string; year: string; isSeries?: boolean };
type Episode = { season: number; episode: number; title: string };

function YoCinemaAdmin() {
  const listMovies = useServerFn(getUgandaTranslatedMovies);
  const getTitle = useServerFn(getUgandaTranslatedTitle);
  const getPlayback = useServerFn(getUgandaTranslatedPlayback);
  const getArtwork = useServerFn(getUgandaTranslatedArtwork);
  const importTitle = useServerFn(importUgandaTranslatedTitle);
  const [ready, setReady] = useState(false);
  const [staff, setStaff] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [kind, setKind] = useState<"movie" | "series">("movie");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Movie[]>([]);
  const [selected, setSelected] = useState<(Movie & { episodes: Episode[] }) | null>(null);
  const [art, setArt] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getSession();
      const user = auth.session?.user;
      let hasStaffAccess = false;
      if (user?.id) {
        const roleCheck = await supabase.rpc("is_staff", { _user_id: user.id });
        hasStaffAccess = !roleCheck.error && Boolean(roleCheck.data);
        if (!hasStaffAccess) {
          const roleFallback = await supabase.from("user_roles").select("role").eq("user_id", user.id).limit(1);
          hasStaffAccess = Boolean(roleFallback.data?.length);
        }
      }
      if (!alive) return;
      setToken(auth.session?.access_token ?? "");
      setEmail(user?.email ?? null);
      setStaff(hasStaffAccess);
      setReady(true);
    })();
    return () => { alive = false; };
  }, []);

  const searchMovies = useCallback(async (nextPage = 1, append = false) => {
    if (!token) { setError("Please sign in again."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await listMovies({ data: { accessToken: token, page: nextPage, search: search.trim() } });
      const rows = result.movies as Movie[];
      setItems(current => append ? [...current, ...rows] : rows);
      setPage(nextPage); setHasMore(result.hasMore);
      if (!rows.length) setMessage("No titles found. Try another search.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load YoCinema titles."); }
    finally { setBusy(false); }
  }, [token, search, listMovies]);

  useEffect(() => { if (ready && staff && token) void searchMovies(1); }, [ready, staff, token]); // initial load

  const openTitle = async (movie: Movie) => {
    setSelected(null); setError(""); setMessage("Loading title details…");
    try {
      const detail = await getTitle({ data: { accessToken: token, id: movie.id } });
      setSelected({ ...movie, ...detail, episodes: detail.episodes ?? [] });
      setMessage("");
      if (detail.cover) {
        try {
          const image = await getArtwork({ data: { accessToken: token, cover: detail.cover } });
          setArt(current => ({ ...current, [movie.id]: image.src }));
        } catch { /* artwork is optional; retain title details */ }
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load title details."); setMessage(""); }
  };

  const importSelected = async () => {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("Importing into LOVAN catalogue…");
    try {
      const result = await importTitle({ data: { accessToken: token, id: selected.id, publish: true } });
      setMessage(result.imported
        ? `Imported ${result.imported} ${result.kind === "series" ? "episode(s)" : "movie"} for ${result.title} into LOVAN. ${result.existing ? result.existing + " already existed." : ""}`
        : `${result.title} is already in the LOVAN catalogue.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not import this title."); setMessage(""); }
    finally { setBusy(false); }
  };

  const testPlayback = async (season?: number, episode?: number) => {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("Requesting translated stream…");
    try {
      const result = await getPlayback({ data: { accessToken: token, id: selected.id, ...(season ? { season, episode } : {}) } });
      window.open(result.url, "_blank", "noopener,noreferrer");
      setMessage("Stream URL returned. A new tab was opened for the playback check.");
    } catch (e) { setError(e instanceof Error ? e.message : "Playback request failed."); setMessage(""); }
    finally { setBusy(false); }
  };

  const visibleItems = useMemo(() => items.filter(item => {
    const series = item.isSeries === true || /series|tv|show|serial|episode/i.test(item.type);
    return kind === "series" ? series : !series;
  }), [items, kind]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
      <AdminTabs />
      <StaffGate ready={ready} staff={staff} email={email}>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-xs uppercase tracking-widest text-primary">Licensed translated catalogue</p><h1 className="mt-2 font-display text-2xl font-semibold text-foreground">YoCinema Library</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Find Luganda/VJ movies and series from your API. Select a title to inspect details, episodes and request its translated stream.</p></div>
          <button onClick={() => void searchMovies(1)} disabled={busy} className="rounded-md border border-border px-4 py-2 text-sm text-foreground disabled:opacity-50">{busy ? "Loading…" : "Refresh catalogue"}</button>
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <div className="flex rounded-md border border-border p-1">
            <button onClick={() => setKind("movie")} className={`rounded px-4 py-2 text-sm ${kind === "movie" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Movies</button>
            <button onClick={() => setKind("series")} className={`rounded px-4 py-2 text-sm ${kind === "series" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Series</button>
          </div>
          <form className="flex min-w-0 flex-1 gap-2" onSubmit={e => { e.preventDefault(); void searchMovies(1); }}>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search translated movies and series…" className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary" />
            <button disabled={busy} className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Search</button>
          </form>
        </div>
        {error ? <p role="alert" className="mt-4 rounded-md border border-destructive/30 p-3 text-sm text-destructive">{error}</p> : null}
        {message ? <p aria-live="polite" className="mt-4 text-sm text-muted-foreground">{message}</p> : null}
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {visibleItems.map(item => <button key={item.id} onClick={() => void openTitle(item)} className="overflow-hidden rounded-lg border border-border text-left transition-colors hover:border-primary">
            <div className="aspect-[2/3] bg-muted">{art[item.id] ? <img src={art[item.id]} alt="" className="h-full w-full object-cover" /> : item.cover ? <img src={item.cover} alt="" className="h-full w-full object-cover" onError={e => { e.currentTarget.style.display = "none"; }} /> : <div className="flex h-full items-center justify-center text-muted-foreground"><span className="text-sm">No poster</span></div>}</div>
            <div className="p-3"><p className="line-clamp-2 text-sm font-medium text-foreground">{item.title}</p><p className="mt-1 text-xs text-muted-foreground">{item.year || "Year unavailable"} {item.vj ? "· " + item.vj : ""}</p></div>
          </button>)}
        </div>
        {!busy && visibleItems.length === 0 && !error ? <p className="mt-8 text-sm text-muted-foreground">No matching {kind === "movie" ? "movies" : "series"} on this page.</p> : null}
        {hasMore ? <div className="mt-8 text-center"><button onClick={() => void searchMovies(page + 1, true)} disabled={busy} className="rounded-md border border-border px-5 py-2 text-sm text-foreground disabled:opacity-50">Load more</button></div> : null}
        {selected ? <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={() => setSelected(null)}>
          <section role="dialog" aria-modal="true" aria-label={selected.title} onClick={e => e.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-background p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4"><div><p className="text-xs uppercase tracking-widest text-primary">YoCinema title</p><h2 className="mt-1 text-xl font-semibold text-foreground">{selected.title}</h2><p className="mt-1 text-xs text-muted-foreground">{selected.year} {selected.vj ? "· " + selected.vj : ""}</p></div><button onClick={() => setSelected(null)} className="rounded-md border border-border px-3 py-1 text-sm text-foreground">Close</button></div>
            {selected.description ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted-foreground">{selected.description}</p> : null}
            {selected.episodes.length ? <div className="mt-5"><h3 className="text-sm font-semibold text-foreground">Episodes</h3><div className="mt-3 space-y-2">{selected.episodes.map(ep => <div key={ep.season + "-" + ep.episode} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"><span className="text-sm text-foreground">Season {ep.season} · Episode {ep.episode}{ep.title ? " — " + ep.title : ""}</span><button onClick={() => void testPlayback(ep.season, ep.episode)} disabled={busy} className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground">Test stream</button></div>)}</div></div> : <button onClick={() => void testPlayback()} disabled={busy} className="mt-5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Test movie stream</button>}
            <button onClick={() => void importSelected()} disabled={busy || (Boolean(selected.isSeries) && selected.episodes.length === 0)} className="mt-5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Import {selected.isSeries ? "all episodes" : "movie"} into LOVAN</button>
            <p className="mt-3 text-xs text-muted-foreground">Imported titles are published to the Uganda translated catalogue and play directly from YoCinema. No video file is copied to LOVAN storage.</p>
          </section>
        </div> : null}
      </StaffGate>
    </div>
  );
}
