import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Download, Play, Plus, Share2 } from "lucide-react";
import { collapseSeries, fallbackImage, type Title } from "@/data/titles";
import { TitleCard } from "@/components/site/TitleCard";
import { PosterImage } from "@/components/site/PosterImage";
import { Comments } from "@/components/site/Comments";
import { AdSlot } from "@/components/site/AdSlot";
import { Player } from "@/components/site/Player";
import { EmbedPlayer } from "@/components/site/EmbedPlayer";
import { getOfflineVideoUrl } from "@/lib/offline.functions";
import { getSubtitleTracks } from "@/lib/subtitles.functions";
import { getCatalog, getPlaybackUrl } from "@/lib/public-catalog.functions";

import { getOffline } from "@/lib/offline-store";
import { downloadPercent, onDownloadDone, startDownload, useActiveDownloads } from "@/lib/download-manager";
import { useAccount } from "@/lib/use-account";
import { loadProgress, saveProgress, useWatchlist } from "@/lib/viewer";
import { catalogQuery, useCatalog } from "@/lib/use-catalog";
import { slugify, titleSlug } from "@/lib/slug";
import { TitleRating } from "@/components/site/TitleRating";
import { isKidsTitle, useKidsMode } from "@/lib/kids-mode";
import { Button } from "@/components/ui/button";

function formatSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

type ViewTitle = Title;

export function resolvePlaybackAction(title: {
  hasVideo?: boolean;
  streamStatus?: "self_hosted" | "stream_only" | "coming_soon" | null;
}) {
  const isSelfHosted = Boolean(title.hasVideo && title.streamStatus === "self_hosted");
  return {
    isSelfHosted,
    primaryButtonText: "Play",
  };
}

export function TitlePlaybackButtons({
  title,
  onPlay,
  onStreamOnline,
}: {
  title: {
    hasVideo?: boolean;
    streamStatus?: "self_hosted" | "stream_only" | "coming_soon" | null;
  };
  onPlay?: () => void;
  onStreamOnline?: () => void;
}) {
  const action = resolvePlaybackAction(title);
  return (
    <>
      <button
        type="button"
        data-testid="primary-playback-button"
        onClick={() => {
          if (action.isSelfHosted) {
            onPlay?.();
          } else {
            onStreamOnline?.();
          }
        }}
        className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
      >
        <Play className="size-4" strokeWidth={1.5} />
        {action.primaryButtonText}
      </button>
    </>
  );
}

export const Route = createFileRoute("/title/$titleId")({
  loader: async ({ params, context }): Promise<{ title: ViewTitle; seriesEpisodes: ViewTitle[] }> => {
    const all = await context.queryClient.ensureQueryData(catalogQuery);
    const key = params.titleId.toLowerCase();
    const byOrder = (a: ViewTitle, b: ViewTitle) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0);
    // A shared series link (by name) opens the first episode.
    const title = all.find((t) => t.id === params.titleId) ?? all.filter((t) => slugify(t.name) === key).sort(byOrder)[0];
    if (!title) throw notFound();
    // Episodes travel with the page so the full list shows even before the catalogue reloads on the phone.
    const seriesEpisodes = title.kind === "series"
      ? all.filter((t) => t.kind === "series" && t.seriesName.toLowerCase() === title.seriesName.toLowerCase()).sort(byOrder)
      : [];
    return { title, seriesEpisodes };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Not found | LOVAN" }, { name: "robots", content: "noindex" }] };
    }
    const { title } = loaderData;
    return {
      meta: [
        { title: `${title.name} | LOVAN` },
        { name: "description", content: title.synopsis },
        { property: "og:title", content: `${title.name} | LOVAN` },
        { property: "og:description", content: title.synopsis },
        { property: "og:type", content: "video.other" },
        { name: "twitter:card", content: "summary_large_image" },
        ...(/^https:\/\//.test(title.image || "") ? [{ property: "og:image", content: title.image }, { name: "twitter:image", content: title.image }] : []),
      ],
    };
  },
  component: TitleDetails,
});

function DownloadButton({ title }: { title: ViewTitle }) {
  const account = useAccount();
  const getUrl = useServerFn(getOfflineVideoUrl);
  const [saved, setSaved] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const job = useActiveDownloads().find((j) => j.id === title.id);

  useEffect(() => {
    let active = true;
    setSaved(false); setMsg(null);
    if (!title.canDownload) return;
    void getOffline(title.id).then((item) => { if (active && item) setSaved(true); }).catch(() => {});
    const off = onDownloadDone((id) => { if (active && id === title.id) setSaved(true); });
    return () => { active = false; off(); };
  }, [title.id, title.canDownload]);

  const cls =
    "inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface disabled:opacity-50";

  if (title.streamStatus === "stream_only" || title.streamStatus === "coming_soon") {
    return (
      <Button variant="outline" type="button" disabled className={cls} title="Offline downloads are not available yet">
        <Download className="size-4" strokeWidth={1.5} />
        Downloads coming soon
      </Button>
    );
  }

  if (!title.canDownload) {
    return (
      <Button variant="outline" type="button" disabled className={cls} title="This video has not been uploaded yet">
        <Download className="size-4" strokeWidth={1.5} />
        Video not uploaded yet
      </Button>
    );
  }
  if (saved) {
    return (
      <Link to="/downloads" className={cls}>
        <Download className="size-4" strokeWidth={1.5} />
        Saved for offline
      </Link>
    );
  }

  const start = () => {
    setMsg(null);
    if (!account.userId) return setMsg("Sign in to watch offline.");
    const name = title.kind === "series" ? `${title.name} · S${title.season ?? 1} E${title.episode ?? 1}${title.episodeTitle && title.episodeTitle !== title.name ? ` · ${title.episodeTitle}` : ""}` : title.name;
    startDownload(title.id, name, async () => (await getUrl({ data: { id: title.id } })).url);
  };

  if (job && job.status !== "failed") {
    return (
      <Link to="/downloads" className={cls}>
        <Download className="size-4" strokeWidth={1.5} />
        {job.status === "saving" ? "Finishing" : `Downloading ${downloadPercent(job)}%`}
      </Link>
    );
  }

  return (
    <div>
      <Button variant="outline" type="button" onClick={start} className={cls}>
        <Download className="size-4" strokeWidth={1.5} />
        Watch offline
      </Button>
      {msg || job?.error ? <p className="mt-1 text-xs text-destructive">{msg ?? job?.error}</p> : null}
      <p className="mt-1 text-xs text-muted-foreground">Keeps downloading while you browse or watch other titles.</p>
    </div>
  );
}

function TitleDetails() {
  const { title, seriesEpisodes } = Route.useLoaderData();
  const { titles: liveTitles } = useCatalog();
  const titles = liveTitles.length ? liveTitles : seriesEpisodes;
  const play = useServerFn(getPlaybackUrl);
  const refreshCatalog = useServerFn(getCatalog);
  const [posterImage, setPosterImage] = useState(title.image || fallbackImage(title.id));
  const posterRefreshAttempted = useRef(false);
  const loadTracks = useServerFn(getSubtitleTracks);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);
  const [tracks, setTracks] = useState<{ lang: string; label: string; url: string }[]>([]);
  const [playMsg, setPlayMsg] = useState<string | null>(null);
  const [startAt, setStartAt] = useState(0);
  const lastRefresh = useRef(0);
  const account = useAccount();
  const list = useWatchlist();
  const saved = list.ids.includes(title.id);

  useEffect(() => {
    posterRefreshAttempted.current = false;
    setPosterImage(title.image || fallbackImage(title.id));
    setVideoUrl(null);
    setShowEmbed(false);
    setPlayMsg(null);
    setTracks([]);
  }, [title.id]);

  const liveEpisodes = title.kind === "series"
    ? titles.filter((t) => t.kind === "series" && t.seriesName.toLowerCase() === title.seriesName.toLowerCase())
        .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
    : [];
  const episodes = liveEpisodes.length >= seriesEpisodes.length ? liveEpisodes : seriesEpisodes;
  const seriesImage = title.image || episodes.find((e) => e.image)?.image || "";
  const seasons = [...new Set(episodes.map((e) => e.season ?? 1))].sort((a, b) => a - b);
  const [season, setSeason] = useState<number>(title.season ?? 1);
  useEffect(() => { setSeason(title.season ?? 1); }, [title.id, title.season]);
  const activeSeason = seasons.includes(season) ? season : (seasons[0] ?? 1);
  const seasonEpisodes = episodes.filter((e) => (e.season ?? 1) === activeSeason);
  const related = collapseSeries(titles)
    .filter((t) => t.id !== title.id && t.seriesName !== title.seriesName && t.genres.some((g) => title.genres.includes(g)))
    .slice(0, 8);

  const startPlay = async () => {
    setPlayMsg(null);
    try {
      const { url } = await play({ data: { id: title.id } });
      setStartAt(account.userId ? await loadProgress(title.id).catch(() => 0) : 0);
      setVideoUrl(url);
      window.scrollTo({ top: 0, behavior: "smooth" });
      void loadTracks({ data: { id: title.id } }).then(setTracks).catch(() => setTracks([]));
    } catch (e) {
      setPlayMsg(e instanceof Error ? e.message : "Could not start playback.");
    }
  };

  const progressUserId = account.userId;
  const kids = useKidsMode();
  const idx = episodes.findIndex((e) => e.id === title.id);
  const nextEp = idx >= 0 ? episodes[idx + 1] : undefined;
  const navigate = Route.useNavigate();
  const next = nextEp
    ? {
        label: `S${nextEp.season ?? 1} E${nextEp.episode ?? 1}`,
        play: () => void navigate({ to: "/title/$titleId", params: { titleId: nextEp.id }, search: { play: 1 } as never }),
      }
    : undefined;
  const autoPlay = (Route.useSearch() as { play?: number }).play === 1;

  useEffect(() => {
    if (autoPlay && title.hasVideo) void startPlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title.id, autoPlay]);

  if (kids && !isKidsTitle(title)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-2xl font-semibold text-foreground">Not available in Kids Mode</h1>
        <p className="mt-3 text-sm text-muted-foreground">A parent can unlock everything with the Kids button at the top.</p>
        <Link to="/home" className="mt-6 inline-block rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground">Back to kids titles</Link>
      </div>
    );
  }

  return (
    <div className="pb-16">
      {showEmbed ? (
        <section className="bg-background">
          <EmbedPlayer
            tmdbId={title.tmdbId}
            imdbId={title.imdbId}
            titleName={title.name}
            year={title.year}
            kind={title.kind}
            season={title.season ?? 1}
            episode={title.episode ?? 1}
            onClose={() => setShowEmbed(false)}
            onExit={() => setShowEmbed(false)}
          />
        </section>
      ) : videoUrl ? (
        <section className="bg-background">
          <Player title={title.seriesName || title.name} episodeLabel={title.kind === "series" ? `Season ${title.season ?? 1} · Episode ${title.episode ?? 1}` : undefined} src={videoUrl} tracks={tracks} onExit={() => setVideoUrl(null)} onLinkExpired={(pos) => {
            if (Date.now() - lastRefresh.current < 15000) return;
            lastRefresh.current = Date.now();
            void play({ data: { id: title.id } }).then(({ url }) => { setStartAt(pos); setVideoUrl(url); }).catch(() => null);
          }} startAt={startAt} next={next} onProgress={progressUserId ? (p, d) => void saveProgress(progressUserId, title.id, p, d) : undefined} />
        </section>
      ) : (
      <section className="relative">
        <img
          src={posterImage}
          onError={() => {
            if (posterRefreshAttempted.current) {
              setPosterImage(fallbackImage(title.id));
              return;
            }
            posterRefreshAttempted.current = true;
            void refreshCatalog()
              .then((fresh) => {
                const match = fresh.find((item) => item.id === title.id);
                setPosterImage(match?.image || fallbackImage(title.id));
              })
              .catch(() => setPosterImage(fallbackImage(title.id)));
          }}
          alt=""
          loading="eager"
          fetchPriority="high"
          decoding="async"
          width={1536}
          height={864}
          className="h-[58vh] min-h-[340px] w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
        <Link
          to="/home"
          className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-md border border-border bg-background/80 px-3 py-1.5 text-xs text-foreground"
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          Back
        </Link>
      </section>
      )}

      <div className={`mx-auto ${videoUrl || showEmbed ? "mt-8" : "-mt-28"} max-w-[1600px] px-4 sm:px-6`}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div>
            {title.streamStatus === "coming_soon" ? <span className="inline-flex rounded-full border border-primary/50 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">Arriving Soon on LOVAN</span> : null}
            <h1 className="mt-3 break-words text-3xl font-semibold text-foreground sm:text-5xl">{title.name}</h1>
            {title.kind === "series" ? (
              <p className="mt-2 text-sm text-foreground">Season {title.season ?? 1}, Episode {title.episode ?? 1}{title.episodeTitle && title.episodeTitle !== title.name ? `: ${title.episodeTitle}` : ""}</p>
            ) : null}
            <p className="mt-3 text-xs text-muted-foreground">
              {[title.year, title.runtime, title.maturity, title.bytes ? `Uses about ${formatSize(title.bytes)} of data` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{title.synopsis}</p>
            <TitleRating titleId={title.id} />

            <div className="mt-7 flex flex-wrap gap-3">
              <TitlePlaybackButtons
                title={title}
                onPlay={() => {
                  setShowEmbed(false);
                  void startPlay();
                }}
                onStreamOnline={() => {
                  setVideoUrl(null);
                  setShowEmbed(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
              <button
                type="button"
                onClick={async () => { const ok = await list.toggle(title.id); if (!ok) setPlayMsg("Sign in to save titles to My List."); }}
                className="inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
              >
                <Plus className="size-4" strokeWidth={1.5} />
                {saved ? "In My List" : "Add to My List"}
              </button>
              <DownloadButton title={title} />
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Watching ${title.name}${title.kind === "series" ? ` Ep ${title.episode ?? 1}` : ""} on LOVAN. Stream free, no subscription: https://www.lovan.site/title/${titleSlug(title.name, title.id)}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
              >
                <Share2 className="size-4" strokeWidth={1.5} />
                Share on WhatsApp
              </a>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(`https://www.lovan.site/title/${titleSlug(title.name, title.id)}`);
                    setPlayMsg("Link copied.");
                  } catch {
                    setPlayMsg("Could not copy the link.");
                  }
                }}
                className="inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
              >
                Copy link
              </button>
            </div>

            {title.trailerUrl ? (
              <section className="mt-10 max-w-4xl" aria-label="Official trailer">
                <h2 className="mb-3 text-xl font-semibold text-foreground">Official trailer</h2>
                <div className="relative aspect-video overflow-hidden rounded-lg border border-border bg-black">
                  <iframe
                    src={(() => {
                      const match = title.trailerUrl?.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
                      return match ? "https://www.youtube-nocookie.com/embed/" + match[1] + "?rel=0" : "";
                    })()}
                    title={title.name + " trailer"}
                    className="absolute inset-0 h-full w-full"
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
                <a href={title.trailerUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">Watch on YouTube</a>
              </section>
            ) : null}

            {title.streamStatus === "stream_only" ? <p className="mt-3 rounded-md border border-border bg-surface p-3 text-sm text-muted-foreground">A licensed streaming provider has not been connected for this title yet. You can still add it to My List.</p> : null}
            {playMsg ? <p className="mt-2 text-xs text-destructive">{playMsg}</p> : null}
            <div className="mt-8 flex flex-wrap gap-2">
              {title.genres.map((genre) => (
                <span key={genre} className="rounded-sm border border-border px-2.5 py-1 text-xs text-muted-foreground">
                  {genre}
                </span>
              ))}
            </div>
          </div>

          <dl className="space-y-4 rounded-lg border border-border bg-surface p-6 text-sm">
            <Detail label="Type" value={title.kind} />
            <Detail label="Country" value={title.country} />
            <Detail label="Original language" value={title.language} />
            <Detail label="Director" value={title.director} />
            <Detail label="Cast" value={title.cast.join(", ")} />
          </dl>
        </div>

        {episodes.length > 1 ? (
          <section className="mt-12">
            <h2 className="text-lg font-semibold text-foreground">Episodes</h2>
            {seasons.length > 1 ? (
              <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Seasons">
                {seasons.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="tab"
                    aria-selected={s === activeSeason}
                    onClick={() => setSeason(s)}
                    className={`shrink-0 rounded-full border px-4 py-1.5 text-sm ${s === activeSeason ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    Season {s}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="mt-3 text-xs text-muted-foreground">Season {activeSeason} · {seasonEpisodes.length} episode{seasonEpisodes.length === 1 ? "" : "s"}</p>
            <ol className="mt-3 divide-y divide-border rounded-lg border border-border">
              {seasonEpisodes.map((ep) => (
                <li key={ep.id} className="flex flex-wrap items-center justify-between gap-3 pr-4 pb-3 sm:pb-0">
                  <Link
                    to="/title/$titleId"
                    params={{ titleId: ep.id }}
                    className={`flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-sm ${ep.id === title.id ? "text-primary" : "text-foreground hover:bg-surface"}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <PosterImage
                        src={ep.image || seriesImage || fallbackImage(ep.id)}
                        titleId={ep.id}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        width={40}
                        height={60}
                        className="h-15 w-10 shrink-0 rounded-sm border border-border object-cover"
                      />
                      <span className="min-w-0"><span className="block whitespace-nowrap font-semibold">EP {ep.episode ?? 1}</span>{ep.episodeTitle && ep.episodeTitle !== ep.name ? <span className="block break-words text-xs text-muted-foreground">{ep.episodeTitle}</span> : null}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ep.runtime}</span>
                  </Link>
                  <div className="ml-4"><DownloadButton key={ep.id} title={ep} /></div>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <AdSlot placement="banner" />

        <Comments titleId={title.id} />

        {related.length > 0 ? (
          <section className="mt-14">
            <h2 className="text-lg font-semibold text-foreground">More like this</h2>
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((item: Title) => (
                <TitleCard key={item.id} title={item} />
              ))}
            </div>
          </section>
        ) : null}

        <p className="mt-10 text-xs text-muted-foreground">
          Own this title and want it removed?{" "}
          <Link to="/removal-request" className="text-primary">
            Request removal
          </Link>
        </p>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-foreground">{value}</dd>
    </div>
  );
}
