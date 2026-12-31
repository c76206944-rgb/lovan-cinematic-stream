import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Download, Play, Plus, Share2 } from "lucide-react";
import { collapseSeries, normalizeTitleKey, type Title } from "@/data/titles";
import { TitleCard } from "@/components/site/TitleCard";
import { PosterImage } from "@/components/site/PosterImage";
import { Comments } from "@/components/site/Comments";
import { Player } from "@/components/site/Player";
import { EmbedPlayer } from "@/components/site/EmbedPlayer";
import { getOfflineVideoUrl } from "@/lib/offline.functions";
import { getSubtitleTracks, searchViewerSubtitles, downloadViewerSubtitle, type SubtitleMatch } from "@/lib/subtitles.functions";
import { getPlaybackUrl, getTitlePageData } from "@/lib/public-catalog.functions";

import { getOffline } from "@/lib/offline-store";
import { downloadPercent, onDownloadDone, startDownload, useActiveDownloads } from "@/lib/download-manager";
import { useAccount } from "@/lib/use-account";
import { loadProgress, saveProgress, useWatchlist } from "@/lib/viewer";
import { catalogQuery, useCatalog } from "@/lib/use-catalog";
import { slugify, titleSlug } from "@/lib/slug";
import { ImdbRating, useImdbRatings } from "@/components/site/ImdbRating";
import { TitleRating } from "@/components/site/TitleRating";
import { isKidsTitle, useKidsMode } from "@/lib/kids-mode";
import { Button } from "@/components/ui/button";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { enterPlayback } from "@/lib/ads";
import { supabase } from "@/integrations/supabase/client";

function formatSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

type ViewTitle = Title;

export function resolvePlaybackAction(title: {
  hasVideo?: boolean;
  streamStatus?: "self_hosted" | "stream_only" | "coming_soon" | null;
}) {
  const isSelfHosted = Boolean(title.hasVideo);
  return {
    isSelfHosted,
    primaryButtonText: "Play",
  };
}

export function TitlePlaybackButtons({
  title,
  onPlay,
  onStreamOnline,
  busy = false,
}: {
  title: {
    hasVideo?: boolean;
    streamStatus?: "self_hosted" | "stream_only" | "coming_soon" | null;
  };
  onPlay?: () => void;
  onStreamOnline?: () => void;
  busy?: boolean;
}) {
  const action = resolvePlaybackAction(title);
  return (
    <>
      <button
        type="button"
        autoFocus
        tabIndex={0}
        disabled={busy}
        aria-busy={busy}
        data-testid="primary-playback-button"
        data-no-ads="true"
        onClick={(e) => {
          e.stopPropagation();
          if (action.isSelfHosted) {
            onPlay?.();
          } else {
            onStreamOnline?.();
          }
        }}
        onKeyDown={(e) => {
          // Some Smart TV browsers send the remote's OK/Enter key without
          // synthesizing a native button click. Handle that activation directly.
          if (e.key === "Enter" || e.key === " " || e.key === "Spacebar" || e.keyCode === 13 || e.keyCode === 32) {
            e.preventDefault();
            e.stopPropagation();
            if (busy) return;
            if (action.isSelfHosted) onPlay?.();
            else onStreamOnline?.();
          }
        }}
        className="inline-flex min-h-12 items-center gap-2 rounded-md bg-primary px-6 py-3 text-base font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus:outline focus:outline-4 focus:outline-offset-4 focus:outline-primary"
      >
        <Play className="size-4" strokeWidth={1.5} />
        {busy ? "Starting…" : action.primaryButtonText}
      </button>
    </>
  );
}

export const Route = createFileRoute("/title/$titleId")({
  loader: async ({ params, context }): Promise<{ title: ViewTitle; seriesEpisodes: ViewTitle[] }> => {
    // UUID share links are resolved with a targeted database query. This avoids
    // loading/signing posters for the entire catalogue during WhatsApp's SSR crawl.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(params.titleId)) {
      try {
        return await getTitlePageData({ data: { id: params.titleId } });
      } catch (error) {
        // A temporary database/network failure is not proof that a shared title
        // was deleted. Reserve the 404 page for a confirmed missing title.
        if (error instanceof Error && error.message === "Title not found.") throw notFound();
        throw error;
      }
    }

    // Keep compatibility with older readable slug links; new metadata/share URLs use UUIDs.
    const all = await context.queryClient.ensureQueryData(catalogQuery);
    const key = params.titleId.toLowerCase();
    const byOrder = (a: ViewTitle, b: ViewTitle) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0);
    const title = all.filter((t) => slugify(t.name) === key).sort(byOrder)[0];
    if (!title) throw notFound();
    const seriesEpisodes = title.kind === "series"
      ? all.filter((t) => t.kind === "series" && normalizeTitleKey(t.seriesName) === normalizeTitleKey(title.seriesName)).sort(byOrder)
      : [];
    return { title, seriesEpisodes };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Not found | LOVAN" }, { name: "robots", content: "noindex, nofollow" }] };
    }

    const { title } = loaderData;
    const pageUrl = `https://lovan.site/title/${encodeURIComponent(title.id)}`;
    const isEpisode = title.kind === "series";
    const seriesName = title.seriesName || title.name;
    const seasonNumber = title.season ?? 1;
    const episodeNumber = title.episode ?? 1;
    const episodeCode = `S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`;
    const yearLabel = title.year ? ` (${title.year})` : "";

    // Use a concise, natural title that includes the actual movie or series name.
    const seoTitle = isEpisode
      ? `Watch ${seriesName} ${episodeCode} Online Free | LOVAN`
      : `Watch ${title.name}${yearLabel} Online Free | LOVAN`;

    // Do not promise offline downloads for titles that do not support them.
    // Avoid claiming HD when the source quality is not verified in catalogue metadata.
    const descriptionLead = title.canDownload ? "Stream and download" : "Stream";
    const description = `${descriptionLead} ${title.name}${yearLabel} free on LOVAN. ${title.synopsis || "Discover movies and series on LOVAN."}`.slice(0, 160);

    // Google does not use the keywords meta tag for ranking, but retain it as
    // supplementary metadata for other crawlers and integrations.
    const keywords = [
      title.name,
      isEpisode ? seriesName : "",
      title.year ? String(title.year) : "",
      "watch online free",
      "stream",
      title.canDownload ? "download" : "",
      "LOVAN",
      ...(title.genres || []),
    ].filter(Boolean).join(", ");

    // Prefer a lightweight TMDB w500 poster for social crawlers when possible.
    let imageUrl = `https://lovan.site/api/share-poster/${encodeURIComponent(title.id)}`;
    try {
      const posterUrl = new URL(title.image);
      const posterParts = posterUrl.pathname.split("/");
      if (
        posterUrl.hostname === "image.tmdb.org" &&
        posterParts[1] === "t" &&
        posterParts[2] === "p" &&
        posterParts.length >= 5
      ) {
        const posterPath = posterParts.slice(4).join("/");
        if (posterPath) {
          imageUrl = `https://image.tmdb.org/t/p/w500/${posterPath}`;
        }
      }
    } catch {
      // Keep the same-origin share-poster endpoint for non-URL poster values.
    }

    const structuredData = {
      "@context": "https://schema.org",
      "@type": isEpisode ? "TVEpisode" : "Movie",
      name: isEpisode ? (title.episodeTitle || title.name) : title.name,
      description,
      url: pageUrl,
      image: imageUrl,
      isAccessibleForFree: true,
      potentialAction: {
        "@type": "WatchAction",
        target: pageUrl,
      },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: pageUrl,
      },
      ...(title.genres?.length ? { genre: title.genres } : {}),
      ...(title.language ? { inLanguage: title.language } : {}),
      ...(title.country ? { countryOfOrigin: { "@type": "Country", name: title.country } } : {}),
      ...(title.maturity ? { contentRating: title.maturity } : {}),
      ...(title.year ? { dateCreated: String(title.year) } : {}),
      ...(title.director ? { director: { "@type": "Person", name: title.director } } : {}),
      ...(title.cast?.length
        ? { actor: title.cast.slice(0, 10).map((name) => ({ "@type": "Person", name })) }
        : {}),
      ...(title.imdbId ? { sameAs: `https://www.imdb.com/title/${title.imdbId}/` } : {}),
      ...(isEpisode
        ? {
            partOfSeries: {
              "@type": "TVSeries",
              name: seriesName,
            },
            partOfSeason: {
              "@type": "TVSeason",
              seasonNumber,
            },
            episodeNumber,
          }
        : {}),
    };

    return {
      meta: [
        { title: seoTitle },
        { name: "description", content: description },
        { name: "robots", content: "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1" },
        { name: "keywords", content: keywords },
        { property: "og:site_name", content: "LOVAN" },
        { property: "og:title", content: seoTitle },
        { property: "og:description", content: description },
        { property: "og:type", content: isEpisode ? "video.episode" : "video.movie" },
        { property: "og:url", content: pageUrl },
        { property: "og:image", content: imageUrl },
        { property: "og:image:secure_url", content: imageUrl },
        { property: "og:image:type", content: "image/jpeg" },
        { property: "og:image:width", content: "500" },
        { property: "og:image:height", content: "750" },
        { property: "og:image:alt", content: `${title.name} poster` },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: seoTitle },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: imageUrl },
      ],
      links: [{ rel: "canonical", href: pageUrl }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify(structuredData),
        },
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
    if (!title.hasVideo) return;
    getOffline(title.id)
      .then((rec) => { if (active && rec) setSaved(true); })
      .catch(() => null);
    const cancel = onDownloadDone((id) => {
      if (id === title.id) setSaved(true);
    });
    return () => { active = false; cancel(); };
  }, [title.id, title.hasVideo]);

  if (!title.hasVideo) return null;

  const cls = "inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface";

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
        Save for offline
      </Button>
      {msg || job?.error ? <p className="mt-1 text-xs text-destructive">{msg ?? job?.error}</p> : null}
      <p className="mt-1 text-xs text-muted-foreground">Keeps downloading while you browse or watch other titles.</p>
    </div>
  );
}

function TitleDetails() {
  const { title, seriesEpisodes } = Route.useLoaderData();
  const { titles } = useCatalog();
  const play = useServerFn(getPlaybackUrl);
  const loadTracks = useServerFn(getSubtitleTracks);
  const searchOnline = useServerFn(searchViewerSubtitles);
  const downloadOnline = useServerFn(downloadViewerSubtitle);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);
  const playbackGuard = useRef<(() => void) | null>(null);
  const protectPlayback = () => {
    playbackGuard.current ??= enterPlayback();
  };
  const releasePlayback = () => {
    playbackGuard.current?.();
    playbackGuard.current = null;
  };
  useEffect(() => () => releasePlayback(), [title.id]);
  useEffect(() => {
    if (videoUrl || showEmbed) releasePlayback();
  }, [videoUrl, showEmbed]);
  const [tracks, setTracks] = useState<{ lang: string; label: string; content: string }[]>([]);
  const [playMsg, setPlayMsg] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const lastRefresh = useRef(0);
  const account = useAccount();
  const list = useWatchlist();
  const saved = list.ids.includes(title.id);
  const [sharePoster, setSharePoster] = useState<File | null>(null);

  // Fetch the poster before the viewer taps Share. Android requires navigator.share()
  // to be called directly inside the click gesture; awaiting fetch first can lose it.
  useEffect(() => {
    let active = true;
    setSharePoster(null);
    void fetch(`/api/share-poster/${encodeURIComponent(title.id)}`, { cache: "force-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Poster unavailable");
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error("Invalid poster image");
        const extension = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
        const safeName = title.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "lovan-poster";
        return new File([blob], `${safeName}-poster.${extension}`, { type: blob.type });
      })
      .then((file) => { if (active) setSharePoster(file); })
      .catch(() => { if (active) setSharePoster(null); });
    return () => { active = false; };
  }, [title.id, title.name]);

  useEffect(() => {
    setVideoUrl(null);
    setShowEmbed(false);
    setPlayMsg(null);
    setTracks([]);
  }, [title.id]);

  // The route loader already supplies episodes grouped by this exact series.
  // Do not replace them with a potentially stale browser catalogue cache.
  const episodes = seriesEpisodes;
  const seriesImage = title.image || episodes.find((e) => e.image)?.image || "";
  const imdbRatings = useImdbRatings([title.imdbId]);
  const seasons = [...new Set(episodes.map((e) => e.season ?? 1))].sort((a, b) => a - b);
  const [season, setSeason] = useState<number>(title.season ?? 1);
  useEffect(() => { setSeason(title.season ?? 1); }, [title.id, title.season]);
  const activeSeason = seasons.includes(season) ? season : (seasons[0] ?? 1);
  const seasonEpisodes = episodes.filter((e) => (e.season ?? 1) === activeSeason);
  const related = collapseSeries(titles)
    .filter((t) => t.id !== title.id && t.seriesName !== title.seriesName && t.genres.some((g) => title.genres.includes(g)))
    .slice(0, 8);

  const findOnlineSubtitles = async (): Promise<SubtitleMatch[]> => {
    const result = await searchOnline({ data: { titleId: title.id } });
    return result;
  };

  const addOnlineSubtitle = async (fileId: number) => {
    const { text } = await downloadOnline({ data: { titleId: title.id, fileId } });
    const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
    const converted = clean.replace(/(\d{1,2}:)?\d{2}:\d{2},(\d{3})/g, (stamp) => stamp.replace(",", "."));
    const content = clean.startsWith("WEBVTT") ? clean : `WEBVTT\n\n${converted}`;
    if (!content.includes("-->")) throw new Error("This subtitle file has no readable captions.");
    // Keep downloaded captions as text; the player no longer needs a blob URL.
    const lang = "en";
    const track = { lang, label: "English · OpenSubtitles", content };
    localStorage.setItem("lovan-subtitle", lang);
    setTracks((current) => [...current.filter((item) => item.lang.toLowerCase().slice(0, 2) !== "en"), track]);
    return track;
  };

  const startPlay = async () => {
    if (isStarting) return;
    setIsStarting(true);
    protectPlayback();
    setPlayMsg(null);
    try {
      // Ordinary titles do not require an auth lookup to obtain a playback URL.
      // Avoid blocking TV browsers on Supabase session hydration before playback.
      const accessToken = title.translatedForUganda
        ? (await supabase.auth.getSession()).data.session?.access_token
        : undefined;
      const { url } = await play({ data: { id: title.id, accessToken } });
      setStartAt(account.userId ? await loadProgress(title.id).catch(() => 0) : 0);
      setVideoUrl(url);
      window.scrollTo({ top: 0, behavior: "smooth" });
      void loadTracks({ data: { id: title.id } }).then((loaded) => {
        // Preserve an online subtitle if the stored-track request finishes later.
        setTracks((current) => [...loaded, ...current.filter((track) => !loaded.some((item) => item.lang === track.lang))]);
      }).catch(() => setTracks((current) => current));
    } catch (e) {
      releasePlayback();
      setPlayMsg(e instanceof Error ? e.message : "Could not start playback.");
    } finally {
      setIsStarting(false);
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

  if (title.translatedForUganda && !account.ready) {
    return <div className="mx-auto max-w-xl px-4 py-24 text-center text-sm text-muted-foreground">Checking your registered country…</div>;
  }

  if (title.translatedForUganda && !account.staff && account.countryCode !== "UG") {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-2xl font-semibold text-foreground">This translated title is not available in your region</h1>
        <p className="mt-3 text-sm text-muted-foreground">Translated titles in this collection are available only to viewers who registered with Uganda as their country.</p>
        <Link to="/home" className="mt-6 inline-block rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground">Back to LOVAN</Link>
      </div>
    );
  }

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
            titleId={title.id}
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
          <Player title={title.seriesName || title.name} titleId={title.id} contentType={title.kind === "series" ? "episode" : "movie"} episodeLabel={title.kind === "series" ? `Season ${title.season ?? 1} · Episode ${title.episode ?? 1}` : undefined} src={videoUrl} tracks={tracks} onSearchOnline={findOnlineSubtitles} onDownloadOnline={addOnlineSubtitle} onExit={() => setVideoUrl(null)} onLinkExpired={(pos) => {
            if (Date.now() - lastRefresh.current < 15000) return;
            lastRefresh.current = Date.now();
            void play({ data: { id: title.id } }).then(({ url }) => { setStartAt(pos); setVideoUrl(url); }).catch(() => null);
          }} startAt={startAt} next={next} onProgress={progressUserId ? (p, d) => void saveProgress(progressUserId, title.id, p, d) : undefined} />
        </section>
      ) : (
      <section className="relative">
        <PosterImage
          src={`/api/share-poster/${encodeURIComponent(title.id)}`}
          titleId={title.id}
          alt={`${title.name} poster`}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          width={1000}
          height={1500}
          className="h-[58vh] min-h-[340px] w-full bg-surface object-contain object-center"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
        <Link
          to="/home"
          className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-md border border-border bg-background/80 px-3 py-1.5 text-xs text-foreground"
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          Back
        </Link>
      </section>
      )}

      <div className={`relative z-10 mx-auto ${videoUrl || showEmbed ? "mt-8" : "-mt-28"} max-w-[1600px] px-4 sm:px-6`}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div>
            {title.translatedForUganda ? <span className="mb-3 inline-flex rounded-sm border border-amber-300/70 bg-amber-500 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-black shadow-md">Translated</span> : null}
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
            <div className="mt-5 flex items-center gap-3"><ImdbRating id={title.imdbId} ratings={imdbRatings} /><TitleRating titleId={title.id} /></div>

            <div className="mt-7 flex flex-wrap gap-3">
              <TitlePlaybackButtons
                title={title}
                busy={isStarting}
                onPlay={() => {
                  setShowEmbed(false);
                  void startPlay();
                }}
                onStreamOnline={() => {
                  protectPlayback();
                  trackAnalyticsEvent("external_stream_open", {
                    video_id: title.id,
                    video_title: title.name,
                    content_type: title.kind === "series" ? "episode" : "movie",
                    episode_label: title.kind === "series" ? `S${title.season ?? 1} E${title.episode ?? 1}` : undefined,
                  });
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
              <button
                type="button"
                onClick={() => {
                  const shareUrl = `https://lovan.site/title/${title.id}`;
                  const caption = `Watching ${title.name}${title.kind === "series" ? ` Ep ${title.episode ?? 1}` : ""} on LOVAN. Stream free, no subscription: ${shareUrl}`;

                  // The File is preloaded above so the native share sheet opens synchronously
                  // during this tap. Do not await a network request before navigator.share().
                  if (sharePoster && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [sharePoster] })) {
                    void navigator.share({ files: [sharePoster], title: title.name, text: caption }).catch((error: unknown) => {
                      if (error instanceof DOMException && error.name === "AbortError") return;
                      setPlayMsg("Could not share the poster. Please try again.");
                    });
                    return;
                  }

                  if (!sharePoster && typeof navigator.share === "function") {
                    setPlayMsg("The poster is still preparing. Please try sharing again in a moment.");
                    return;
                  }

                  // Browsers without image-file sharing can still share the title link.
                  window.location.href = `https://wa.me/?text=${encodeURIComponent(caption)}`;
                }}
                className="inline-flex items-center gap-2 rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
              >
                <Share2 className="size-4" strokeWidth={1.5} />
                Share on WhatsApp
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(`https://lovan.site/title/${title.id}`);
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

        {title.kind === "series" && seasonEpisodes.length ? (
          <section className="mt-12" aria-label="Episodes">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <h2 className="text-xl font-semibold text-foreground">Episodes</h2>
              {seasons.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  {seasons.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSeason(s)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        s === activeSeason ? "bg-primary text-primary-foreground" : "border border-border text-foreground hover:bg-surface"
                      }`}
                    >
                      Season {s}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="mt-4 divide-y divide-border/60">
              {seasonEpisodes.map((ep) => {
                const isCurrent = ep.id === title.id;
                const epLabel = `E${ep.episode ?? 1}${ep.episodeTitle && ep.episodeTitle !== ep.name ? ` · ${ep.episodeTitle}` : ""}`;
                return (
                  <div
                    key={ep.id}
                    className={`flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                      isCurrent ? "rounded-md bg-surface/80 px-3" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-10 shrink-0 text-xs font-semibold text-muted-foreground sm:w-12">
                        {ep.episode ?? 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {ep.episodeTitle || `${ep.name} · Episode ${ep.episode ?? 1}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[ep.runtime, ep.bytes ? formatSize(ep.bytes) : ""].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:self-auto">
                      {isCurrent ? (
                        <span className="rounded-sm border border-primary/40 bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                          Now viewing
                        </span>
                      ) : (
                        <Link
                          to="/title/$titleId"
                          params={{ titleId: ep.id }}
                          search={{ play: 1 } as never}
                          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                        >
                          <Play className="size-3" strokeWidth={1.5} />
                          Play {epLabel}
                        </Link>
                      )}
                      <DownloadButton title={ep} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <Comments titleId={title.id} />

        {related.length ? (
          <section className="mt-14" aria-label="You might also like">
            <h2 className="text-xl font-semibold text-foreground">You might also like</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {related.map((t) => (
                <TitleCard key={t.id} title={t} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-foreground">{value}</dd>
    </div>
  );
}
