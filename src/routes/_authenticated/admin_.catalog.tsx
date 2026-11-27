import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/lib/use-account";
import { AdminTabs, StaffGate } from "@/components/site/AdminTabs";
import { BulkEditBar } from "@/components/site/BulkEditBar";
import { PosterField } from "@/components/site/PosterField";
import { SubtitleManager } from "@/components/site/SubtitleManager";
import { Button } from "@/components/ui/button";

import { deleteTitle, postToTelegram, saveTitle, setTitleStatus } from "@/lib/catalog.functions";
import { backfillPublishedImdbIds, backfillPublishedTrailers, lookupTitleMetadata } from "@/lib/metadata-lookup.functions";
import { importPosterFromUrl } from "@/lib/subtitles.functions";
import { describeTitle } from "@/lib/metadata.functions";
import { MetadataHistory } from "@/components/site/MetadataHistory";
import { addHistory, snapshot, type HistoryFields } from "@/lib/ai-history";

export type StreamStatusOption = "self_hosted" | "stream_only" | "coming_soon";

export const STREAMING_MODE_OPTIONS: Array<{ value: StreamStatusOption; label: string }> = [
  { value: "stream_only", label: "Stream Online (temporary — no MP4 uploaded)" },
  { value: "self_hosted", label: "Uploaded MP4 (LOVAN player)" },
  { value: "coming_soon", label: "Coming Soon" },
];

export function resolveEditorStreamStatus(editing: {
  stream_status?: StreamStatusOption | null;
  video_path?: string | null;
}): StreamStatusOption {
  // An uploaded MP4 always wins over the temporary external-stream setting.
  if (editing.video_path) return "self_hosted";
  return editing.stream_status === "coming_soon" ? "coming_soon" : "stream_only";
}

export function StreamingModeSelector({
  value,
  onChange,
  className,
  hasVideo = false,
}: {
  value: StreamStatusOption;
  onChange?: (val: StreamStatusOption) => void;
  className?: string;
  hasVideo?: boolean;
}) {
  return (
    <div data-testid="streaming-mode-field">
      <label className="block text-xs font-semibold text-foreground mb-1.5">Streaming Mode</label>
      <select
        data-testid="streaming-mode-select"
        className={className}
        value={value}
        onChange={(e) => onChange?.(e.target.value as StreamStatusOption)}
      >
        {STREAMING_MODE_OPTIONS.filter((opt) => hasVideo ? opt.value === "self_hosted" : opt.value !== "self_hosted").map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-[11px] text-muted-foreground">
        LOVAN automatically plays your uploaded MP4 when one exists. Stream Online is only available as a temporary option while no MP4 is uploaded.
      </span>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/admin_/catalog")({
  validateSearch: (search: Record<string, unknown>): { edit?: string } =>
    typeof search["edit"] === "string" ? { edit: search["edit"] } : {},
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Catalogue editor | LOVAN" },
      { name: "description", content: "Edit, unpublish, archive and restore LOVAN titles." },
      { property: "og:title", content: "Catalogue editor | LOVAN" },
      { property: "og:description", content: "Edit, unpublish, archive and restore LOVAN titles." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CatalogPage,
});

type Row = {
  id: string;
  name: string;
  kind: string;
  series_name: string;
  season: number | null;
  episode: number | null;
  episode_title: string;
  synopsis: string;
  genres: string[];
  cast_members: string[];
  director: string;
  country: string;
  language: string;
  runtime: string;
  maturity: string;
  year: number;
  premium: boolean;
  published: boolean;
  offline_allowed: boolean;
  archived: boolean;
  ad_enabled: boolean;
  ad_placements: string[];
  ad_cues: string;
  ad_notes: string;
  video_path: string | null;
  poster_url: string | null;
  trailer_url: string | null;
  stream_status?: "self_hosted" | "stream_only" | "coming_soon" | null;
  tmdb_id?: number | null;
  imdb_id?: string | null;
  translated_for_uganda: boolean;
  updated_at: string;
};

type Filter = "all" | "published" | "draft" | "archived";
type MetadataMatch = {
  title: string;
  tmdbId?: number | null;
  imdbId?: string | null;
  releaseYear: string;
  runtimeMinutes: number | null;
  synopsis: string;
  genres: string[];
  director: string;
  cast: string;
  country: string;
  language: string;
  maturityRating: string;
  imdbRating: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  trailerUrl: string | null;
};

const inputClass =
  "mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary";
const labelClass = "text-xs uppercase tracking-wide text-muted-foreground";

function statusOf(r: Row) {
  if (r.archived) return "Archived";
  return r.published ? "Published" : "Draft";
}

function CatalogPage() {
  const account = useAccount();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const save = useServerFn(saveTitle);
  const setStatus = useServerFn(setTitleStatus);
  const tg = useServerFn(postToTelegram);
  const remove = useServerFn(deleteTitle);
  const enrich = useServerFn(describeTitle);
  const lookupMetadata = useServerFn(lookupTitleMetadata);
  const backfillTrailers = useServerFn(backfillPublishedTrailers);
  const importPoster = useServerFn(importPosterFromUrl);
  const [metadataQuery, setMetadataQuery] = useState("");
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [metadataApplying, setMetadataApplying] = useState(false);
  const [metadataMatches, setMetadataMatches] = useState<MetadataMatch[]>([]);
  const [metadataSelected, setMetadataSelected] = useState<MetadataMatch | null>(null);
  const [metadataPosterUrlImported, setMetadataPosterUrlImported] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const [applySeriesPoster, setApplySeriesPoster] = useState(true);


  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [catalogGroup, setCatalogGroup] = useState<"all" | "regular" | "translated">("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [seriesRows, setSeriesRows] = useState<Row[]>([]);
  useEffect(() => { const timer = setTimeout(() => { setSearchQuery(query.trim()); setPage(0); }, 350); return () => clearTimeout(timer); }, [query]);
  const [editing, setEditing] = useState<Row | null>(null);
  useEffect(() => {
    setMetadataQuery("");
    setMetadataMatches([]);
    setMetadataSelected(null);
    setMetadataPosterUrlImported(null);
  }, [editing?.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [trailersBusy, setTrailersBusy] = useState(false);
  const [imdbBusy, setImdbBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    let request = supabase.from("catalog_titles").select("*", { count: "exact" })
      .order("updated_at", { ascending: false }).order("id", { ascending: true });
    if (filter === "published") request = request.eq("published", true).eq("archived", false);
    if (filter === "draft") request = request.eq("published", false).eq("archived", false);
    if (filter === "archived") request = request.eq("archived", true);
    if (catalogGroup === "regular") request = request.eq("translated_for_uganda", false);
    if (catalogGroup === "translated") request = request.eq("translated_for_uganda", true);
    if (searchQuery) {
      const pattern = searchQuery.replace(/[%,()\\_]/g, " ");
      request = request.or(`name.ilike.%${pattern}%,series_name.ilike.%${pattern}%`);
    }
    const { data, error, count } = await request.range(page * 50, page * 50 + 49);
    if (error) setMessage({ text: error.message, error: true });
    else { setRows((data ?? []) as Row[]); setTotal(count ?? 0); }
    setLoading(false);
  }, [page, filter, searchQuery, catalogGroup]);

  const loadSeries = useCallback(async () => {
    const all: Row[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await supabase.from("catalog_titles")
        .select("id,name,kind,series_name,published,archived").eq("kind", "series")
        .order("id").range(from, from + 999);
      if (error) return;
      all.push(...(data as Row[]));
      if (data.length < 1000) break;
    }
    setSeriesRows(all);
  }, []);
  useEffect(() => { if (account.staff) void loadSeries(); }, [account.staff, loadSeries]);

  useEffect(() => {
    if (account.staff) void load();
  }, [account.staff, load]);

  useEffect(() => {
    if (!search.edit || editing) return;
    const requested = rows.find((row) => row.id === search.edit);
    if (requested) setEditing(requested);
    else if (account.staff) {
      let alive = true;
      void supabase.from("catalog_titles").select("*").eq("id", search.edit).maybeSingle().then(({ data }) => { if (alive && data) setEditing(data as Row); });
      return () => { alive = false; };
    }
    return undefined;
  }, [account.staff, editing, rows, search.edit]);

  const visible = useMemo(() => rows, [rows]);

  const run = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusy(id);
    setMessage(null);
    try {
      await work();
      setMessage({ text: done, error: false });
      await load();
      void loadSeries();
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : "Something went wrong.", error: true });
    } finally {
      setBusy(null);
    }
  };

  const submitEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const e = editing;
    const saved = rows.find((r) => r.id === e.id);
    if (saved) {
      addHistory(
        e.id,
        "Saved changes",
        snapshot(saved as unknown as Record<string, unknown>),
        snapshot(e as unknown as Record<string, unknown>),
      );
      setHistoryKey((v) => v + 1);
    }
    await run(
      e.id,
      () =>
        save({
          data: {
            id: e.id,
            name: e.name,
            kind: e.kind === "series" ? "series" : "movie",
            series_name: e.series_name,
            season: e.season,
            episode: e.episode,
            episode_title: e.episode_title,
            synopsis: e.synopsis,
            genres: e.genres,
            cast_members: e.cast_members,
            director: e.director,
            country: e.country,
            language: e.language,
            runtime: e.runtime,
            maturity: e.maturity,
            year: e.year,
            premium: e.premium,
            published: e.published,
            offline_allowed: e.offline_allowed,
            ad_enabled: e.ad_enabled,
            ad_placements: e.ad_placements as ("pre_roll" | "mid_roll" | "post_roll" | "banner" | "sponsored_card")[],
            ad_cues: e.ad_cues,
            ad_notes: e.ad_notes,
            poster_url: e.poster_url,
            trailer_url: e.trailer_url,
            video_path: e.video_path,
            stream_status: e.video_path ? "self_hosted" : (e.stream_status === "coming_soon" ? "coming_soon" : "stream_only"),
            tmdb_id: e.tmdb_id ?? undefined,
            imdb_id: e.imdb_id ?? undefined,
            translated_for_uganda: Boolean(e.translated_for_uganda),
            apply_series_poster: e.kind === "series" && applySeriesPoster,
          },
        }).then(() => closeEdit()),
      "Changes saved.",
    );
  };

  const patch = (fields: Partial<Row>) => setEditing((cur) => (cur ? { ...cur, ...fields } : cur));
  const splitList = (value: string) => value.split(",").map((v) => v.trim()).filter(Boolean);

  const applyHistory = (fields: HistoryFields) => {
    setEditing((cur) => {
      if (!cur) return cur;
      const before = snapshot(cur as unknown as Record<string, unknown>);
      const next: Row = {
        ...cur,
        name: fields["name"] ?? cur.name,
        series_name: fields["series_name"] ?? cur.series_name,
        episode_title: fields["episode_title"] ?? cur.episode_title,
        synopsis: fields["synopsis"] ?? cur.synopsis,
        genres: fields["genres"] !== undefined ? splitList(fields["genres"]) : cur.genres,
        cast_members: fields["cast_members"] !== undefined ? splitList(fields["cast_members"]) : cur.cast_members,
        director: fields["director"] ?? cur.director,
        country: fields["country"] ?? cur.country,
        language: fields["language"] ?? cur.language,
        runtime: fields["runtime"] ?? cur.runtime,
        maturity: fields["maturity"] ?? cur.maturity,
        year: fields["year"] !== undefined ? Number(fields["year"]) || cur.year : cur.year,
      };
      addHistory(cur.id, "Reverted from history", before, snapshot(next as unknown as Record<string, unknown>));
      return next;
    });
    setHistoryKey((v) => v + 1);
    setAiNote("Restored. Press Save changes to keep it.");
  };

  const closeEdit = useCallback(() => {
    setEditing(null);
    setAiNote(null);
    if (search.edit) void navigate({ to: "/admin/catalog", search: {}, replace: true });
  }, [navigate, search.edit]);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeEdit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, closeEdit]);

  const findMetadata = async () => {
    if (!editing) return;
    const query = (metadataQuery.trim() || editing.series_name || editing.name).trim();
    if (!query) {
      setAiNote("Enter a title name before searching.");
      return;
    }
    setMetadataBusy(true);
    setMetadataMatches([]);
    setMetadataSelected(null);
    setMetadataPosterUrlImported(null);
    setAiNote(null);
    try {
      const matches = await lookupMetadata({ data: { query, kind: editing.kind === "series" ? "series" : "movie" } });
      setMetadataMatches(matches);
      setAiNote(matches.length ? `Found ${matches.length} metadata matches. Select the correct title to preview it.` : "No matches found.");
    } catch (cause) {
      setAiNote(cause instanceof Error ? cause.message : "Metadata lookup failed. Check the title and try again.");
    } finally {
      setMetadataBusy(false);
    }
  };

  const selectMetadataMatch = async (item: MetadataMatch) => {
    setMetadataSelected(item);
    setMetadataPosterUrlImported(null);
    if (!item.posterUrl) {
      setAiNote("This TMDB match has no poster. Try another match.");
      return;
    }
    setMetadataApplying(true);
    setAiNote("Poster found. Automatically importing it into LOVAN storage…");
    try {
      const imported = await importPoster({ data: { url: item.posterUrl } });
      patch({ poster_url: imported.path });
      setMetadataPosterUrlImported(item.posterUrl);
      setAiNote("Poster imported automatically. It will appear in the Poster preview; apply the title details and save.");
    } catch (cause) {
      setAiNote(cause instanceof Error ? `Automatic poster import failed: ${cause.message}` : "Automatic poster import failed. Use Fetch poster to retry.");
    } finally {
      setMetadataApplying(false);
    }
  };

  const fetchSelectedPoster = async () => {
    if (metadataApplying) return;
    if (!metadataSelected) {
      setAiNote("Select a metadata match first, then fetch its poster.");
      return;
    }
    if (!metadataSelected.posterUrl) {
      setAiNote("No poster image link was found for this match. Search again with the exact title and release year, or choose another match.");
      return;
    }
    setMetadataApplying(true);
    setAiNote("Downloading the selected poster into LOVAN storage. Please wait…");
    try {
      const imported = await importPoster({ data: { url: metadataSelected.posterUrl } });
      patch({ poster_url: imported.path });
      setAiNote("Poster imported successfully. Review the poster preview, then press Save changes.");
    } catch (cause) {
      setAiNote(cause instanceof Error ? cause.message : "Poster import failed. Try another metadata match.");
    } finally {
      setMetadataApplying(false);
    }
  };

  const applyMetadataToEdit = async () => {
    if (!editing || !metadataSelected || metadataApplying) return;
    const item = metadataSelected;
    setMetadataApplying(true);
    setAiNote("Applying metadata and importing the TMDB poster…");
    const fields: Partial<Row> = {
      name: item.title,
      ...(editing.kind === "series" ? { series_name: item.title } : {}),
      year: Number(item.releaseYear) || editing.year,
      synopsis: item.synopsis || editing.synopsis,
      genres: item.genres.length ? item.genres : editing.genres,
      director: item.director || editing.director,
      cast_members: item.cast ? splitList(item.cast) : editing.cast_members,
      country: item.country || editing.country,
      language: item.language || editing.language,
      runtime: item.runtimeMinutes ? `${item.runtimeMinutes} min` : editing.runtime,
      maturity: item.maturityRating || editing.maturity,
      trailer_url: item.trailerUrl || editing.trailer_url || null,
      tmdb_id: item.tmdbId ?? editing.tmdb_id ?? null,
      imdb_id: item.imdbId ?? editing.imdb_id ?? null,
    };
    let posterMessage = "No TMDB poster was available; the existing poster was kept.";
    if (item.posterUrl && metadataPosterUrlImported === item.posterUrl && editing.poster_url) {
      fields.poster_url = editing.poster_url;
      posterMessage = "TMDB poster was already imported automatically.";
    } else if (item.posterUrl) {
      try {
        const imported = await importPoster({ data: { url: item.posterUrl } });
        fields.poster_url = imported.path;
        posterMessage = "TMDB poster imported into LOVAN storage.";
      } catch (cause) {
        posterMessage = cause instanceof Error ? `Poster import failed: ${cause.message}` : "Poster import failed; the existing poster was kept.";
      }
    }
    const before = snapshot(editing as unknown as Record<string, unknown>);
    const after = snapshot({ ...editing, ...fields } as unknown as Record<string, unknown>);
    addHistory(editing.id, "Applied metadata lookup", before, after);
    setHistoryKey((v) => v + 1);
    patch(fields);
    setMetadataMatches([]);
    setMetadataSelected(null);
    setMetadataQuery("");
    setAiNote(`Metadata copied into the edit form. ${posterMessage} Review the fields and press Save changes.`);
    setMetadataApplying(false);
  };

  const addMissingTrailers = async () => {
    if (trailersBusy) return;
    setTrailersBusy(true);
    setMessage({ text: "Checking published titles and searching TMDB for matching YouTube trailers…", error: false });
    try {
      const result = await backfillTrailers({ data: {} });
      setMessage({
        text: `Trailer backfill finished: ${result.updated} added, ${result.noMatch} had no exact trailer match, ${result.errors} lookup errors (checked ${result.checked} published titles without trailers).`,
        error: result.errors > 0,
      });
      await load();
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : "Could not add trailers.", error: true });
    } finally {
      setTrailersBusy(false);
    }
  };

  const backfillImdbIds = async () => {
    if (imdbBusy || !account.staff) return;
    setImdbBusy(true);
    setMessage({ text: "Finding exact IMDb IDs for active catalogue titles with missing IDs. Same-name titles are matched by year; ambiguous matches are skipped.", error: false });
    try {
      const result = await backfillPublishedImdbIds({ data: {} });
      setMessage({
        text: `IMDb ID backfill finished: ${result.updated} added, ${result.noMatch} had no safe exact match, ${result.errors} lookup errors (checked ${result.checked} active titles).`,
        error: result.errors > 0,
      });
      await load();
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : "Could not backfill IMDb IDs.", error: true });
    } finally {
      setImdbBusy(false);
    }
  };

  const fillWithAi = async () => {
    if (!editing) return;
    setAiBusy(true);
    setAiNote(null);
    try {
      const notes = [editing.synopsis, editing.series_name, editing.episode_title, editing.country, editing.language]
        .filter(Boolean)
        .join("\n")
        .slice(0, 3900);
      const cleanName =
        (editing.name ?? "")
          .replace(/downloaded from.*$/i, "")
          .replace(/[([][^)\]]*[)\]]/g, " ")
          .replace(/\b(web[- ]?rip|web[- ]?dl|bluray|brrip|hdrip|dvdrip|hdtv|x26[45]|h\.?26[45]|hevc|aac|\d{3,4}p|yts|rarbg)\b.*$/i, "")
          .replace(/[._]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 200) || (editing.name ?? "Untitled").slice(0, 200);
      const res = await enrich({
        data: {
          name: cleanName,
          kind: editing.kind === "series" ? "series" : "movie",
          notes,
          outputLanguage: "English",
        },
      });
      const pick = (key: string) => res.suggestions.find((s) => s.key === key && s.value.trim());
      const fields: Partial<Row> = {};
      if (cleanName !== editing.name) fields.name = cleanName;
      const synopsis = pick("synopsis");
      if (synopsis && !(editing.synopsis ?? "").trim()) fields.synopsis = synopsis.value;
      const genres = pick("genres");
      if (genres) fields.genres = splitList(genres.value);
      const cast = pick("cast");
      if (cast) fields.cast_members = splitList(cast.value);
      const director = pick("director");
      if (director) fields.director = director.value;
      const country = pick("country");
      if (country) fields.country = country.value;
      const language = pick("language");
      if (language) fields.language = language.value;
      const runtime = pick("runtime");
      if (runtime) fields.runtime = runtime.value;
      const maturity = pick("maturity");
      if (maturity) fields.maturity = maturity.value;
      const year = pick("year");
      if (year) fields.year = Number(year.value) || editing.year;
      const before = snapshot(editing as unknown as Record<string, unknown>);
      const after = snapshot({ ...editing, ...fields } as unknown as Record<string, unknown>);
      addHistory(editing.id, "Filled in with AI", before, after);
      setHistoryKey((v) => v + 1);
      patch(fields);
      const filled = Object.keys(fields).length;
      setAiNote(
        filled
          ? `${filled} fields filled in${res.recognized && res.matchedTitle ? `, matched to ${res.matchedTitle}` : ""}. Check them, then save.`
          : "The AI could not confirm anything new. Add a short summary and try again.",
      );
    } catch (cause) {
      setAiNote(cause instanceof Error ? cause.message : "The AI could not be reached.");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <StaffGate ready={account.ready} staff={account.staff} email={account.email}>
      <div className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold text-foreground">Studio</h1>
        <div className="mt-4">
          <AdminTabs />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <label className="text-xs text-muted-foreground">Catalogue:</label>
          <select value={catalogGroup} onChange={(e) => { setCatalogGroup(e.target.value as "all" | "regular" | "translated"); setPage(0); }} className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"><option value="all">All titles</option><option value="regular">International / original</option><option value="translated">Uganda translated</option></select>
          <input
            className="w-64 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            placeholder="Search by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="flex gap-1 rounded-md border border-border p-1">
            {(["all", "published", "draft", "archived"] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => { setFilter(f); setPage(0); }}
                className={`rounded px-3 py-1 text-sm capitalize ${filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {f}
              </button>
            ))}
          </div>
          <span className="text-sm text-muted-foreground">{total} titles{loading ? " · Loading" : ""}</span>
          <button type="button" onClick={() => void backfillImdbIds()} disabled={imdbBusy || !account.staff}
            className="rounded-md border border-primary px-3 py-2 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50">
            {imdbBusy ? "Finding IMDb IDs…" : "Fill missing IMDb IDs"}
          </button>
          <button type="button" onClick={() => void addMissingTrailers()} disabled={trailersBusy || !account.staff}
            className="rounded-md border border-primary px-3 py-2 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50">
            {trailersBusy ? "Finding trailers…" : "Add missing trailers to published titles"}
          </button>
        </div>

        {message ? (
          <p className={`mt-4 text-sm ${message.error ? "text-primary" : "text-muted-foreground"}`}>{message.text}</p>
        ) : null}

        <BulkEditBar rows={[...rows.filter((r) => r.kind !== "series"), ...seriesRows]} selected={selected} setSelected={setSelected} onDone={(text, error) => { setMessage({ text, error }); void load(); void loadSeries(); }} onDelete={() => {
          if (busy) return;
          if (!window.confirm(`Archive ${selected.size} selected titles? Their video files will be kept and can be restored later.`)) return;
          void run("bulk-delete", async () => {
            for (const id of selected) {
              await remove({ data: { id } });
              setSelected((cur) => { const next = new Set(cur); next.delete(id); return next; });
            }
          }, "Selected titles archived. Their video files were kept.");
        }} />

        <div className="mt-4 hidden overflow-x-auto rounded-lg border border-border md:block">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3"><input type="checkbox" aria-label="Select all shown" checked={visible.length > 0 && visible.every((r) => selected.has(r.id))} onChange={(e) => setSelected(e.target.checked ? new Set([...selected, ...visible.map((r) => r.id)]) : new Set())} /></th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Genres</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-muted-foreground">No titles match.</td>
                </tr>
              ) : (
                visible.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <td className="px-4 py-3 text-foreground">{r.name} {r.translated_for_uganda ? <span className="ml-2 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-500">UG · Translated</span> : null}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {r.kind === "series" ? `${r.series_name || "Series"} S${r.season ?? "?"} E${r.episode ?? "?"}` : "Film"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{r.genres.join(", ") || "Not set"}</td>
                    <td className={`px-4 py-3 ${statusOf(r) === "Published" ? "text-primary" : "text-muted-foreground"}`}>{statusOf(r)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{new Date(r.updated_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        <ActionButton disabled={busy === r.id} onClick={() => setEditing(r)}>Edit</ActionButton>
                        {r.archived ? (
                          <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "restore" } }), "Restored as a draft.")}>Restore</ActionButton>
                        ) : (
                          <>
                            {r.published ? (
                              <>
                                <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "unpublish" } }), "Unpublished.")}>Unpublish</ActionButton>
                                <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => tg({ data: { id: r.id } }), "Posted to Telegram.")}>Post to Telegram</ActionButton>
                              </>
                            ) : (
                              <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "publish" } }), "Published.")}>Publish</ActionButton>
                            )}
                            <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "archive" } }), "Archived.")}>Archive</ActionButton>
                          </>
                        )}
                        <ActionButton
                          danger
                          disabled={busy === r.id}
                          onClick={() => {
                            if (window.confirm(`Permanently delete "${r.name}" from the catalogue? This cannot be undone. The video and poster files will remain in storage.`)) {
                              void run(r.id, () => remove({ data: { id: r.id } }), "Title permanently deleted from the catalogue. Media files were kept.");
                            }
                          }}
                        >
                          Delete
                        </ActionButton>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-3 md:hidden">
          {visible.length === 0 ? <p className="text-sm text-muted-foreground">No titles match.</p> : null}
          {visible.map((r) => (
            <article key={r.id} className="rounded-lg border border-border p-4">
              <div className="flex min-w-0 items-start justify-between gap-3">
                <input type="checkbox" className="mt-1 shrink-0" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                <div className="min-w-0 flex-1">
                  <h2 className="break-words text-sm font-medium text-foreground">{r.name}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.kind === "series" ? `${r.series_name || "Series"} S${r.season ?? "?"} E${r.episode ?? "?"}` : "Film"}
                  </p>
                </div>
                <span className={`shrink-0 text-xs ${statusOf(r) === "Published" ? "text-primary" : "text-muted-foreground"}`}>{statusOf(r)}</span>
              </div>
              <p className="mt-2 break-words text-xs text-muted-foreground">{r.genres.join(", ") || "Genres not set"}</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <ActionButton disabled={busy === r.id} onClick={() => setEditing(r)}>Edit</ActionButton>
                {r.archived ? (
                  <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "restore" } }), "Restored as a draft.")}>Restore</ActionButton>
                ) : r.published ? (
                  <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "unpublish" } }), "Unpublished.")}>Unpublish</ActionButton>
                ) : (
                  <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => setStatus({ data: { id: r.id, action: "publish" } }), "Published.")}>Publish</ActionButton>
                )}
                {r.published && !r.archived ? (
                  <ActionButton disabled={busy === r.id} onClick={() => run(r.id, () => tg({ data: { id: r.id } }), "Posted to Telegram.")}>Post to Telegram</ActionButton>
                ) : null}
                <ActionButton danger disabled={busy === r.id} onClick={() => { if (window.confirm(`Permanently delete "${r.name}" from the catalogue? This cannot be undone. The video and poster files will remain in storage.`)) void run(r.id, () => remove({ data: { id: r.id } }), "Title permanently deleted from the catalogue. Media files were kept."); }}>Delete</ActionButton>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-xs text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil(total / 50))}</span>
          <Button variant="outline" size="sm" disabled={(page + 1) * 50 >= total || loading} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
        {editing ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-background/80" onClick={closeEdit}>
            <form
              onSubmit={submitEdit}
              onClick={(e) => e.stopPropagation()}
              className="h-full w-full max-w-xl overflow-y-auto border-l border-border bg-background p-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-foreground">Edit title</h2>
                <button type="button" onClick={closeEdit} className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Close</button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void fillWithAi()}
                  className="rounded-md border border-primary px-3 py-1.5 text-sm text-primary disabled:opacity-50"
                >
                  {aiBusy ? "Looking up details" : "Fill in details with AI"}
                </button>
                {aiNote ? <span className="text-xs text-muted-foreground">{aiNote}</span> : null}
              </div>
              <div className="mt-4 rounded-lg border border-border bg-surface/40 p-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">Streaming & Publishing</p>
                <StreamingModeSelector
                  className={inputClass}
                  value={resolveEditorStreamStatus(editing)}
                  hasVideo={Boolean(editing.video_path)}
                  onChange={(val) => patch({ stream_status: val })}
                />
                <p className="mt-2 text-xs text-muted-foreground">
                  {editing.video_path
                    ? "MP4 uploaded: LOVAN will play your own video. The external Stream Online option is automatically disabled."
                    : "No MP4 uploaded: Stream Online can be used temporarily. Uploading an MP4 automatically switches this title to your own video."}
                </p>
                <div className="mt-4 space-y-3 text-sm text-foreground">
                  <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={editing.premium} onChange={(e) => patch({ premium: e.target.checked })} />Premium only</label>
                  <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={editing.ad_enabled} onChange={(e) => patch({ ad_enabled: e.target.checked })} />Show adverts to free viewers</label>
                  <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={editing.published} onChange={(e) => patch({ published: e.target.checked })} />Published</label>
                  <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={editing.offline_allowed} onChange={(e) => patch({ offline_allowed: e.target.checked })} />Approved for offline viewing</label>
                </div>
              </div>
              <section className="mt-5 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Find official metadata</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Search OMDb and TMDB, compare matches, then copy details into this edit form.</p>
                  </div>
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Does not save automatically</span>
                </div>
                <div className="mt-3 flex gap-2">
                  <input className={inputClass} value={metadataQuery} onChange={(e) => setMetadataQuery(e.target.value)} placeholder={editing.series_name || editing.name || "Film or series title"} />
                  <button type="button" disabled={metadataBusy} onClick={() => void findMetadata()} className="shrink-0 rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50">
                    {metadataBusy ? "Searching…" : "Search"}
                  </button>
                </div>
                {metadataMatches.length ? (
                  <div className="mt-3 grid gap-2">
                    {metadataMatches.map((item, index) => (
                      <button key={`${item.title}-${item.releaseYear}-${index}`} type="button" onClick={() => void selectMetadataMatch(item)} className={`rounded-md border p-3 text-left transition-colors ${metadataSelected === item ? "border-primary bg-primary/5" : "border-border hover:border-primary/60"}`}>
                        <span className="block text-sm font-medium text-foreground">{item.title} {item.releaseYear ? `(${item.releaseYear})` : ""}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{item.genres.slice(0, 3).join(" · ") || "Genres unavailable"}{item.runtimeMinutes ? ` · ${item.runtimeMinutes} min` : ""}{item.imdbRating ? ` · IMDb ${item.imdbRating}` : ""}</span>
                        <span className="mt-1 block line-clamp-2 text-xs text-muted-foreground">{item.synopsis || "No synopsis available."}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                {metadataSelected ? (
                  <div className="mt-3 rounded-md border border-primary/40 p-3">
                    <p className="text-xs font-medium text-foreground">Selected: {metadataSelected.title} {metadataSelected.releaseYear ? `(${metadataSelected.releaseYear})` : ""}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Preview the artwork here first. Fetch poster imports it into the Poster field below; it is not saved to the catalogue until you press Save changes.</p>
                    {metadataSelected.posterUrl ? (
                      <div className="mt-3 flex items-start gap-3 rounded-md border border-border bg-surface/50 p-2">
                        <div className="h-40 w-28 shrink-0 overflow-hidden rounded border border-border bg-background">
                          <img src={metadataSelected.posterUrl} alt={`${metadataSelected.title} poster preview`} className="h-full w-full object-cover" loading="lazy" />
                        </div>
                        <div className="min-w-0 pt-1">
                          <p className="text-xs font-medium text-foreground">Poster preview</p>
                          <p className="mt-1 text-xs text-muted-foreground">This is where the selected artwork will appear. After fetching, the Poster field below will also show the imported copy.</p>
                          {metadataPosterUrlImported === metadataSelected.posterUrl ? <p className="mt-2 text-xs font-medium text-emerald-600">Imported into LOVAN storage</p> : null}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex h-24 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">No poster preview is available for this match.</div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" disabled={metadataApplying} onClick={() => void fetchSelectedPoster()} className="rounded-md border border-primary px-3 py-2 text-xs font-medium text-primary disabled:opacity-50">{metadataApplying ? "Importing…" : "Fetch poster"}</button>
                      <button type="button" disabled={metadataApplying} onClick={() => void applyMetadataToEdit()} className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50">{metadataApplying ? "Applying…" : "Apply details to form"}</button>
                    </div>
                    {!metadataSelected.posterUrl ? <p className="mt-2 text-xs text-muted-foreground">TMDB did not provide a poster for this match.</p> : null}
                  </div>
                ) : null}
              </section>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">

                <L label="Name" wide><input className={inputClass} value={editing.name} onChange={(e) => patch({ name: e.target.value })} /></L>
                {editing.kind === "series" ? (
                  <>
                    <L label="Series name" wide><input className={inputClass} value={editing.series_name} onChange={(e) => patch({ series_name: e.target.value })} /></L>
                    <L label="Season"><input className={inputClass} inputMode="numeric" value={editing.season ?? ""} onChange={(e) => patch({ season: e.target.value ? Number(e.target.value) : null })} /></L>
                    <L label="Episode"><input className={inputClass} inputMode="numeric" value={editing.episode ?? ""} onChange={(e) => patch({ episode: e.target.value ? Number(e.target.value) : null })} /></L>
                    <L label="Episode title" wide><input className={inputClass} value={editing.episode_title} onChange={(e) => patch({ episode_title: e.target.value })} /></L>
                  </>
                ) : null}
                <L label="Synopsis" wide><textarea className={`${inputClass} min-h-28`} value={editing.synopsis} onChange={(e) => patch({ synopsis: e.target.value })} /></L>
                <L label="Genres, comma separated"><input className={inputClass} defaultValue={editing.genres.join(", ")} onBlur={(e) => patch({ genres: splitList(e.target.value) })} /></L>
                <L label="Cast, comma separated"><input className={inputClass} defaultValue={editing.cast_members.join(", ")} onBlur={(e) => patch({ cast_members: splitList(e.target.value) })} /></L>
                <L label="Director"><input className={inputClass} value={editing.director} onChange={(e) => patch({ director: e.target.value })} /></L>
                <L label="Year"><input className={inputClass} inputMode="numeric" value={editing.year} onChange={(e) => patch({ year: Number(e.target.value) || 0 })} /></L>
                <label className="flex items-center gap-3 rounded-md border border-border bg-surface p-3 text-sm text-foreground sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={editing.translated_for_uganda} onChange={(e) => patch({ translated_for_uganda: e.target.checked })} /><span><strong className="block">Translated catalogue — Uganda</strong><span className="text-xs text-muted-foreground">Keep this title in the separate Uganda translated-movies collection.</span></span></label>
                <L label="Country"><input className={inputClass} value={editing.country} onChange={(e) => patch({ country: e.target.value })} /></L>
                <L label="Language"><input className={inputClass} value={editing.language} onChange={(e) => patch({ language: e.target.value })} /></L>
                <L label="Runtime"><input className={inputClass} value={editing.runtime} onChange={(e) => patch({ runtime: e.target.value })} /></L>
                <L label="Maturity"><input className={inputClass} value={editing.maturity} onChange={(e) => patch({ maturity: e.target.value })} /></L>

                <L label="YouTube trailer URL" wide><input className={inputClass} type="url" value={editing.trailer_url ?? ""} onChange={(e) => patch({ trailer_url: e.target.value || null })} placeholder="https://www.youtube.com/watch?v=…" /><span className="mt-1 block text-[11px] text-muted-foreground">Automatically filled when TMDB has an official trailer. You can change or clear it.</span></L>
                <L label="Mid roll cue points" wide><input className={inputClass} value={editing.ad_cues} onChange={(e) => patch({ ad_cues: e.target.value })} /></L>
                <PosterField posterPath={editing.poster_url} onChange={(path) => patch({ poster_url: path })} titleName={editing.series_name || editing.name} />
                {editing.kind === "series" ? (
                  <label className="flex items-center gap-3 text-sm text-foreground sm:col-span-2">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={applySeriesPoster} onChange={(ev) => setApplySeriesPoster(ev.target.checked)} />
                    Use this poster for other episodes that have no poster of their own
                  </label>
                ) : null}
                <SubtitleManager
                  titleId={editing.id}
                  search={{
                    query: (editing.kind === "series" && editing.series_name) || editing.name,
                    year: editing.year || null,
                    season: editing.kind === "series" ? editing.season : null,
                    episode: editing.kind === "series" ? editing.episode : null,
                  }}
                />

              </div>
              <MetadataHistory titleId={editing.id} refreshKey={historyKey} onApply={applyHistory} />
              <button type="submit" disabled={busy === editing.id} className="mt-6 w-full rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
                {busy === editing.id ? "Saving" : "Save changes"}
              </button>
              {message?.error ? <p className="mt-3 text-sm text-primary">{message.text}</p> : null}
            </form>
          </div>
        ) : null}
      </div>
    </StaffGate>
  );
}

function L(props: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block ${props.wide ? "sm:col-span-2" : ""}`}>
      <span className={labelClass}>{props.label}</span>
      {props.children}
    </label>
  );
}

function ActionButton(props: { children: React.ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      className={`rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${
        props.danger ? "border-primary/60 text-primary hover:bg-primary/10" : "border-border text-muted-foreground hover:text-foreground"
      }`}
    >
      {props.children}
    </button>
  );
}
