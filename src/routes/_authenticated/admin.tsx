import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { describeTitle, type Suggestion, type FieldKey } from "@/lib/metadata.functions";
import { lookupTitleMetadata, downloadMetadataPoster } from "@/lib/metadata-lookup.functions";
import { saveTitle } from "@/lib/catalog.functions";
import { AdminTabs } from "@/components/site/AdminTabs";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Upload studio | LOVAN" },
      { name: "description", content: "LOVAN admin upload studio." },
      { property: "og:title", content: "Upload studio | LOVAN" },
      { property: "og:description", content: "LOVAN admin upload studio." },
      { name: "robots", content: "noindex" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

type Kind = "movie" | "series";

type CatalogRow = {
  id: string;
  name: string;
  kind: string;
  season: number | null;
  episode: number | null;
  published: boolean;
  genres: string[];
  created_at: string;
};

type StageState = { state: "idle" | "active" | "complete" | "failed"; progress: number; detail: string };
type SaveStage = "video" | "poster" | "validation" | "catalogue";
type ExistingRecord = { id: string; name: string; kind: Kind; seriesName: string; season: number | null; episode: number | null; year: number; published: boolean; archived: boolean };
type MetadataResult = { title: string; releaseYear: string; runtimeMinutes: number | null; synopsis: string; genres: string[]; director: string; cast: string; country: string; language: string; maturityRating: string; imdbRating: string; posterUrl: string | null; backdropUrl: string | null; tmdbId?: number | null; imdbId?: string | null; existing_title_id?: string | null; has_video?: boolean };

const initialStages: Record<SaveStage, StageState> = {
  video: { state: "idle", progress: 0, detail: "Waiting" },
  poster: { state: "idle", progress: 0, detail: "Waiting" },
  validation: { state: "idle", progress: 0, detail: "Waiting" },
  catalogue: { state: "idle", progress: 0, detail: "Waiting" },
};

function AdminPage() {
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [kind, setKind] = useState<Kind>("movie");
  const [seriesName, setSeriesName] = useState("");
  const [existingSeriesNames, setExistingSeriesNames] = useState<string[]>([]);
  const [selectedSeriesChoice, setSelectedSeriesChoice] = useState("");
  const [season, setSeason] = useState("");
  const [episode, setEpisode] = useState("");
  const [episodeTitle, setEpisodeTitle] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [runtime, setRuntime] = useState("");
  const [maturity, setMaturity] = useState("PG-13");
  const [country, setCountry] = useState("");
  const [language, setLanguage] = useState("");
  const [genres, setGenres] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [director, setDirector] = useState("");
  const [castMembers, setCastMembers] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [posterFileSource, setPosterFileSource] = useState<"manual" | "metadata">("manual");
  const [posterUnavailableMessage, setPosterUnavailableMessage] = useState<string | null>(null);
  const [published, setPublished] = useState(true);
  const [streamStatus, setStreamStatus] = useState<"self_hosted" | "stream_only" | "coming_soon">("self_hosted");
  const [applySeriesPoster, setApplySeriesPoster] = useState(false);
  const [offlineAllowed, setOfflineAllowed] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stages, setStages] = useState<Record<SaveStage, StageState>>(initialStages);
  const [failedStage, setFailedStage] = useState<SaveStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metadataLookupQuery, setMetadataLookupQuery] = useState("");
  const [metadataLookupResults, setMetadataLookupResults] = useState<MetadataResult[]>([]);
  const [metadataLookupLoading, setMetadataLookupLoading] = useState(false);
  const [metadataLookupApplied, setMetadataLookupApplied] = useState<string | null>(null);
  const [selectedResult, setSelectedResult] = useState<MetadataResult | null>(null);
  const [attachExistingId, setAttachExistingId] = useState<string | null>(null);
  const [appliedTmdbId, setAppliedTmdbId] = useState<number | null>(null);
  const [appliedImdbId, setAppliedImdbId] = useState<string | null>(null);
  const [existingRecord, setExistingRecord] = useState<ExistingRecord | null>(null);
  const [review, setReview] = useState<{ query: string; items: Suggestion[] } | null>(null);
  const [accepted, setAccepted] = useState<Record<FieldKey, boolean>>({
    name: true,
    kind: true,
    seriesName: true,
    season: true,
    episode: true,
    year: true,
    runtime: true,
    maturity: true,
    country: true,
    language: true,
    genres: true,
    synopsis: true,
    director: true,
    castMembers: true,
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [recent, setRecent] = useState<CatalogRow[]>([]);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const uploaded = useRef<{ sig: string; video: string | null; poster: string | null } | null>(null);
  const uploadKeyRef = useRef<string>(crypto.randomUUID());

  const persist = useServerFn(saveTitle);
  const aiDescribe = useServerFn(describeTitle);
  const lookupMetadata = useServerFn(lookupTitleMetadata);
  const downloadPoster = useServerFn(downloadMetadataPoster);

  const loadRecent = useCallback(async () => {
    const { data } = await supabase
      .from("catalog_titles")
      .select("id, name, kind, season, episode, published, genres, created_at")
      .order("created_at", { ascending: false })
      .limit(8);
    setRecent((data as CatalogRow[]) || []);
  }, []);

  const loadSeriesNames = useCallback(async () => {
    const { data } = await supabase
      .from("catalog_titles")
      .select("series_name")
      .eq("kind", "series")
      .not("series_name", "is", null);
    const names = Array.from(
      new Set(
        (data || [])
          .map((row) => (row.series_name || "").trim())
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b));
    setExistingSeriesNames(names);
  }, []);

  useEffect(() => {
    void loadRecent();
    void loadSeriesNames();
  }, [loadRecent, loadSeriesNames]);

  const setters: Record<FieldKey, (value: string) => void> = useMemo(
    () => ({
      name: setName,
      kind: (v) => setKind(v === "series" ? "series" : "movie"),
      seriesName: setSeriesName,
      season: setSeason,
      episode: setEpisode,
      year: setYear,
      runtime: setRuntime,
      maturity: setMaturity,
      country: setCountry,
      language: setLanguage,
      genres: setGenres,
      synopsis: setSynopsis,
      director: setDirector,
      castMembers: setCastMembers,
    }),
    [],
  );

  const handleMetadataLookup = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    const query = metadataLookupQuery.trim() || name.trim();
    if (!query) {
      setError("Enter a title or IMDb ID/link to look up metadata.");
      return;
    }
    setError(null);
    setStatus(null);
    setMetadataLookupLoading(true);
    try {
      const results = await lookupMetadata({ data: { query } });
      const result = results.filter((item): item is MetadataResult => item !== null);
      if (!result.length) {
        throw new Error("No close matches found. Try another spelling or use an IMDb ID.");
      }
      setMetadataLookupResults(result);
      setStatus(`Found ${result.length} possible match(es). Choose the correct title below.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Metadata lookup failed.");
      setMetadataLookupResults([]);
    } finally {
      setMetadataLookupLoading(false);
    }
  };

  const applyMetadataResult = async (item: MetadataResult) => {
    setSelectedResult(item);
    setAttachExistingId(item.existing_title_id ?? null);
    setAppliedTmdbId(item.tmdbId ?? null);
    setAppliedImdbId(item.imdbId ?? null);
    if (item.existing_title_id) {
      setStatus(`This title already exists in your catalogue${item.has_video ? " and already has a video." : " without a video."} Select Attach to Existing Title before saving if you intend to update that record.`);
    }
    setName(item.title);
    if (item.releaseYear) setYear(item.releaseYear);
    if (item.runtimeMinutes) setRuntime(`${item.runtimeMinutes} min`);
    if (item.synopsis) setSynopsis(item.synopsis);
    if (item.genres?.length) setGenres(item.genres.join(", "));
    if (item.director) setDirector(item.director);
    if (item.cast) setCastMembers(item.cast);
    if (item.country) setCountry(item.country);
    if (item.language) setLanguage(item.language);
    if (item.maturityRating) setMaturity(item.maturityRating);
    setMetadataLookupApplied(item.title);

    let posterUnavailable: string | null = null;
    if (item.posterUrl) {
      try {
        const { blob, contentType } = await downloadPoster({ data: { posterUrl: item.posterUrl } });
        const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
        const file = new File([blob], `${item.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.${ext}`, { type: contentType });
        setPosterFile(file);
        setPosterFileSource("metadata");
      } catch (err) {
        console.warn("Could not download metadata poster:", err);
        posterUnavailable = "Official artwork could not be loaded automatically. You can upload artwork manually below.";
      }
    } else {
      posterUnavailable = "No poster artwork was found for this title. You can upload artwork manually below.";
    }

    setPosterUnavailableMessage(posterUnavailable);
    if (item.existing_title_id && !attachExistingId) {
      setStatus("Metadata filled in. This title already exists. Select Attach to Existing Title above, then save; its current video and poster will be kept.");
    } else if (item.existing_title_id && attachExistingId) {
      setStatus("Existing title selected. Saving will update its metadata without uploading its existing video or replacing its poster.");
    } else {
      setStatus(posterUnavailable
        ? `Applied metadata for "${item.title}". ${posterUnavailable}`
        : `Applied metadata for "${item.title}".`);
    }
  };

  const handleAiDescribe = async () => {
    if (!name.trim()) return;
    setError(null);
    setStatus(null);
    setAiLoading(true);
    try {
      const response = await aiDescribe({ data: { name, kind, seriesName, season, episode } });
      const defaults = response.suggestions.reduce(
        (acc, item) => ({ ...acc, [item.key]: true }),
        {} as Record<FieldKey, boolean>,
      );
      setAccepted(defaults);
      setReview({ query: name, items: response.suggestions });
      setStatus("Review the suggestions below. Nothing is used until you apply it.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI suggestion failed.");
    } finally {
      setAiLoading(false);
    }
  };

  const applyReview = () => {
    if (!review) return;
    for (const item of review.items) if (accepted[item.key] && item.value) setters[item.key](item.value);
    setReview(null);
    setStatus("Applied the selected suggestions. You can still edit every field.");
  };

  const updateStage = (stage: SaveStage, patch: Partial<StageState>) => {
    setStages((current) => ({ ...current, [stage]: { ...current[stage], ...patch } }));
  };

  const uploadFile = async (file: File, folder: string, stage: "video" | "poster") => {
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${folder}/${Date.now()}-${safe}`;
    updateStage(stage, { state: "active", progress: 20, detail: "Uploading" });
    const { error: uploadError } = await supabase.storage.from("media").upload(path, file, {
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadError) {
      updateStage(stage, { state: "failed", detail: uploadError.message });
      throw Object.assign(new Error(uploadError.message), { uploadStage: stage });
    }
    updateStage(stage, { state: "complete", progress: 100, detail: "Uploaded" });
    return path;
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setError(null);
    setStatus(null);
    setExistingRecord(null);
    setFailedStage(null);
    if (!name.trim()) {
      setError("Enter the title name.");
      return;
    }
    setSaving(true);
    try {
      let videoPath: string | null = null;
      let posterPath: string | null = null;
      const shouldUploadPoster = Boolean(posterFile && (!attachExistingId || posterFileSource === "manual"));
      if (videoFile || shouldUploadPoster) {
        setUploading(true);
        const sig = `${videoFile?.name}:${videoFile?.size}|${shouldUploadPoster && posterFile ? posterFile.name + ":" + posterFile.size : ""}`;
        if (uploaded.current?.sig === sig) {
          ({ video: videoPath, poster: posterPath } = uploaded.current);
        } else {
          const videoPromise = videoFile
            ? uploadFile(videoFile, "videos", "video").then((path) => { videoPath = path; uploaded.current = { sig, video: path, poster: uploaded.current?.sig === sig ? uploaded.current.poster : null }; })
            : Promise.resolve();
          const posterPromise = shouldUploadPoster && posterFile
            ? uploadFile(posterFile, "posters", "poster").then((path) => { posterPath = path; uploaded.current = { sig, video: uploaded.current?.sig === sig ? uploaded.current.video : null, poster: path }; })
            : Promise.resolve();
          const results = await Promise.allSettled([videoPromise, posterPromise]);
          const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
          if (rejected) throw rejected.reason;
          videoPath = uploaded.current?.video ?? videoPath;
          posterPath = uploaded.current?.poster ?? posterPath;
        }
        setUploading(false);
      }

      updateStage("validation", { state: "active", progress: 50, detail: "Checking files and details" });
      updateStage("catalogue", { state: "active", progress: 10, detail: "Saving record" });
      const saved = await persist({
        data: {
          ...(attachExistingId ? { id: attachExistingId } : {}),
          name: displayName.trim() || name.trim(),
          kind,
          series_name: kind === "series" ? seriesName.trim() || name.trim() : "",
          season: kind === "series" && season ? Number(season) : null,
          episode: kind === "series" && episode ? Number(episode) : null,
          episode_title: kind === "series" ? episodeTitle.trim() : "",
          synopsis: synopsis.trim(),
          genres: genres.split(",").map((item) => item.trim()).filter(Boolean),
          cast_members: castMembers.split(",").map((item) => item.trim()).filter(Boolean),
          director: director.trim(),
          country: country.trim(),
          language: language.trim(),
          maturity: maturity.trim() || "PG-13",
          year: Number(year) || new Date().getFullYear(),
          runtime: runtime.trim() || "120 min",
          published,
          video_path: videoPath,
          poster_url: posterPath,
          offline_allowed: offlineAllowed,
          expected_bytes: videoFile?.size,
          upload_key: uploadKeyRef.current,
          apply_series_poster: applySeriesPoster,
          tmdb_id: appliedTmdbId,
          imdb_id: appliedImdbId,
          ...(!attachExistingId || videoPath ? { stream_status: videoPath ? "self_hosted" : streamStatus } : {}),
        },
      });

      updateStage("catalogue", { state: "complete", progress: 100, detail: "Saved" });
      uploaded.current = null;
      uploadKeyRef.current = crypto.randomUUID();
      setStatus(saved.duplicate ? "A matching title already exists. No copy was made." : published ? "Saved and published." : "Saved as a draft.");
      if (saved.duplicate && saved.existing) setExistingRecord(saved.existing as ExistingRecord);
      setName("");
      setDisplayName("");
      setSynopsis("");
      setDirector("");
      setCastMembers("");
      setRuntime("");
      setVideoFile(null);
      setPosterFile(null);
      setPosterFileSource("manual");
      setPosterUnavailableMessage(null);
      setMetadataLookupResults([]);
      setMetadataLookupApplied(null);
      setSelectedResult(null);
      setAttachExistingId(null);
      setAppliedTmdbId(null);
      setAppliedImdbId(null);
      if (videoInputRef.current) videoInputRef.current.value = "";
      if (posterInputRef.current) posterInputRef.current.value = "";
      if (kind === "series" && episode) {
        const next = Number(episode) + 1;
        setEpisode(String(next));
        setEpisodeTitle("");
      }
      await loadRecent();
    } catch (e) {
      const err = e as { message?: string; uploadStage?: SaveStage };
      setError(err.message || "Failed to save title.");
      if (err.uploadStage) {
        setFailedStage(err.uploadStage);
        updateStage(err.uploadStage, { state: "failed", detail: "Failed" });
      }
    } finally {
      setUploading(false);
      setSaving(false);
    }
  };

  const inputClass = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none";

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <AdminTabs />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Upload Studio</h1>
          <p className="text-sm text-muted-foreground">Add new titles, seasons, and episodes to the catalogue.</p>
        </div>
        <Link to="/admin/bulk" className="text-sm text-primary hover:underline">Bulk Upload Episodes</Link>
      </div>

      <div className="mt-8 rounded-lg border border-border bg-surface p-6">
        <h2 className="text-base font-semibold text-foreground">TMDB / OMDb Auto-Fill</h2>
        <p className="mt-1 text-xs text-muted-foreground">Search by title or paste an IMDb ID/link to fill in details and download official artwork.</p>
        <form onSubmit={handleMetadataLookup} className="mt-4 flex gap-2">
          <input
            type="text"
            value={metadataLookupQuery}
            onChange={(e) => setMetadataLookupQuery(e.target.value)}
            placeholder="e.g. Dune: Part Two or tt15239678"
            className={inputClass}
          />
          <Button type="submit" disabled={metadataLookupLoading} className="shrink-0">
            {metadataLookupLoading ? "Searching..." : "Look up"}
          </Button>
        </form>

        {metadataLookupResults.length > 0 ? (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-medium text-foreground">Select a match:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {metadataLookupResults.map((item, idx) => (
                <button
                  key={`${item.title}-${item.releaseYear}-${idx}`}
                  type="button"
                  onClick={() => void applyMetadataResult(item)}
                  className={`flex items-start gap-3 rounded-md border p-3 text-left transition-colors ${selectedResult === item ? "border-primary bg-primary/5" : "border-border hover:bg-background"}`}
                >
                  {item.posterUrl ? (
                    <img src={item.posterUrl} alt="" className="h-16 w-11 rounded object-cover" />
                  ) : (
                    <div className="flex h-16 w-11 items-center justify-center rounded bg-muted text-xs text-muted-foreground">No art</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                    <p className="text-xs text-muted-foreground">{item.releaseYear} · {item.genres?.slice(0, 2).join(", ")}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.synopsis}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {metadataLookupApplied ? (
          <p className="mt-3 text-xs text-primary font-medium">Applied details for: {metadataLookupApplied}</p>
        ) : null}
      </div>

      <form onSubmit={save} className="mt-8 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Type</label>
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={inputClass}>
              <option value="movie">Movie</option>
              <option value="series">Series Episode</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Title Name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Title name" className={inputClass} required />
          </div>
        </div>

        {kind === "series" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Series Name</label>
              <input type="text" value={seriesName} onChange={(e) => setSeriesName(e.target.value)} placeholder="Series name" className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Season</label>
              <input type="number" min="1" value={season} onChange={(e) => setSeason(e.target.value)} placeholder="1" className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground">Episode</label>
              <input type="number" min="1" value={episode} onChange={(e) => setEpisode(e.target.value)} placeholder="1" className={inputClass} />
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Release Year</label>
            <input type="number" value={year} onChange={(e) => setYear(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Runtime</label>
            <input type="text" value={runtime} onChange={(e) => setRuntime(e.target.value)} placeholder="e.g. 115 min" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Maturity Rating</label>
            <input type="text" value={maturity} onChange={(e) => setMaturity(e.target.value)} placeholder="PG-13" className={inputClass} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-foreground">Synopsis</label>
          <textarea rows={3} value={synopsis} onChange={(e) => setSynopsis(e.target.value)} className={inputClass} placeholder="Short overview..." />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Genres (comma-separated)</label>
            <input type="text" value={genres} onChange={(e) => setGenres(e.target.value)} placeholder="Action, Thriller" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Cast (comma-separated)</label>
            <input type="text" value={castMembers} onChange={(e) => setCastMembers(e.target.value)} placeholder="Actor 1, Actor 2" className={inputClass} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Director</label>
            <input type="text" value={director} onChange={(e) => setDirector(e.target.value)} placeholder="Director name" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Country</label>
            <input type="text" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. United States" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Language</label>
            <input type="text" value={language} onChange={(e) => setLanguage(e.target.value)} placeholder="e.g. English" className={inputClass} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Video File (Optional for Stream Online)</label>
            <input type="file" accept="video/*" ref={videoInputRef} onChange={(e) => setVideoFile(e.target.files?.[0] || null)} className={inputClass} />
            <p className="mt-1 text-xs text-muted-foreground">Leave empty if you will use the online stream backup.</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Poster Image</label>
            <input type="file" accept="image/*" ref={posterInputRef} onChange={(e) => { setPosterFile(e.target.files?.[0] || null); setPosterFileSource("manual"); }} className={inputClass} />
            {posterUnavailableMessage ? (
              <p className="mt-1 text-xs text-destructive">{posterUnavailableMessage}</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="rounded border-border" />
            Publish immediately
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={offlineAllowed} onChange={(e) => setOfflineAllowed(e.target.checked)} className="rounded border-border" />
            Allow offline downloads
          </label>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {status ? <p className="text-sm text-primary">{status}</p> : null}

        <Button type="submit" disabled={saving || uploading} className="w-full sm:w-auto">
          {saving || uploading ? "Saving..." : "Save and Publish"}
        </Button>
      </form>
    </div>
  );
}
