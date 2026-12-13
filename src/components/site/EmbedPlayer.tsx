import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { resolveExternalStreamIds } from "@/lib/public-catalog.functions";
import { enterPlayback } from "@/lib/ads";
import { ArrowLeft, Film, RotateCcw } from "lucide-react";

export interface EmbedPlayerProps {
  tmdbId?: number | string | null | undefined;
  imdbId?: string | null | undefined;
  titleName?: string | undefined;
  title?: string | undefined;
  year?: number | undefined;
  kind?: string | undefined;
  type?: "movie" | "tv" | undefined;
  season?: number | undefined;
  episode?: number | undefined;
  onExit?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
}

export function EmbedPlayer({
  tmdbId,
  imdbId,
  titleName,
  title,
  year,
  kind,
  type,
  season = 1,
  episode = 1,
  onExit,
  onClose,
}: EmbedPlayerProps) {
  const resolveIds = useServerFn(resolveExternalStreamIds);
  useEffect(() => enterPlayback(), []);
  const [resolvedIds, setResolvedIds] = useState<{ tmdbId: number | null; imdbId: string | null } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [serverIndex, setServerIndex] = useState(0);

  const handleClose = onExit || onClose;
  const displayName = titleName || title || "Online Stream";
  const isTv = kind === "series" || type === "tv";
  const effectiveTmdbId = tmdbId ?? resolvedIds?.tmdbId ?? null;
  const effectiveImdbId = imdbId ?? resolvedIds?.imdbId ?? null;
  const primaryId = effectiveTmdbId ?? effectiveImdbId ?? null;

  useEffect(() => {
    setResolvedIds(null);
    setLookupError(null);
    if (tmdbId || imdbId || !displayName || displayName === "Online Stream") return;
    let active = true;
    setLookingUp(true);
    void resolveIds({ data: { title: displayName, year: year ?? null, kind: isTv ? "series" : "movie" } })
      .then((ids) => {
        if (active) setResolvedIds(ids);
      })
      .catch((error) => {
        if (active) setLookupError(error instanceof Error ? error.message : "Could not identify this title.");
      })
      .finally(() => {
        if (active) setLookingUp(false);
      });
    return () => {
      active = false;
    };
  }, [tmdbId, imdbId, displayName, year, isTv, resolveIds]);

  if (!primaryId) {
    return (
      <div data-no-ads="true" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#0D0D11] border border-border flex flex-col items-center justify-center p-6 text-center text-ivory">
        {handleClose && (
          <button
            type="button"
            onClick={handleClose}
            className="absolute top-4 left-4 p-2 rounded-lg bg-[#1C1C24] text-ivory hover:text-[#F2A93B] transition-colors"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <Film className="w-12 h-12 text-muted-foreground/50 mb-3" />
        <h3 className="text-base font-semibold text-ivory">{displayName}</h3>
        {year && <p className="text-xs text-muted-foreground mt-0.5">{year}</p>}
        <p className="text-sm text-muted-foreground max-w-md mt-3">
          {lookingUp ? "Preparing player…" : lookupError ?? "Unable to load stream for this title."}
        </p>
        {!lookingUp && lookupError ? (
          <button
            type="button"
            onClick={() => {
              setLookupError(null);
              setLookingUp(true);
              void resolveIds({ data: { title: displayName, year: year ?? null, kind: isTv ? "series" : "movie" } })
                .then(setResolvedIds)
                .catch((error) => setLookupError(error instanceof Error ? error.message : "Could not identify this title."))
                .finally(() => setLookingUp(false));
            }}
            className="mt-3 rounded-md border border-border px-3 py-2 text-xs text-foreground hover:bg-[#1C1C24]"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  // Dual reliable providers: VidSrc primary (works smoothly in Chrome), VidLink backup
  const saffron = "F2A93B";
  const darkBg = "0D0D11";
  const vidlinkParams = `primaryColor=${saffron}&secondaryColor=${darkBg}&iconColor=${saffron}&icons=vid&autoplay=false`;

  const streamSources = [
    {
      name: "Server 1",
      url: isTv
        ? `https://vidsrc.to/embed/tv/${primaryId}/${season}/${episode}`
        : `https://vidsrc.to/embed/movie/${primaryId}`,
    },
    {
      name: "Server 2",
      url: isTv
        ? `https://vidlink.pro/tv/${primaryId}/${season}/${episode}?${vidlinkParams}`
        : `https://vidlink.pro/movie/${primaryId}?${vidlinkParams}`,
    },
  ];

  const currentSource = streamSources[serverIndex % streamSources.length];

  return (
    <div data-no-ads="true" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#0D0D11] border border-border text-ivory shadow-2xl group">
      {/* Floating back button matching LOVAN's native player */}
      {handleClose && (
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-3 left-3 z-20 p-2 rounded-full bg-black/60 backdrop-blur-md text-ivory hover:text-[#F2A93B] hover:bg-black/80 transition-all opacity-80 hover:opacity-100 shadow-lg"
          title="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      )}

      {/* Discreet backup server switcher */}
      <button
        type="button"
        onClick={() => setServerIndex((prev) => (prev + 1) % streamSources.length)}
        className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md text-xs text-muted-foreground hover:text-ivory hover:bg-black/80 transition-all opacity-70 hover:opacity-100 shadow-lg"
        title="Switch to alternate stream server if video buffers"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Switch server</span>
      </button>

      {/* Clean, edge-to-edge frame */}
      <iframe
        key={`stream-${currentSource?.name}-${primaryId}-${season}-${episode}`}
        src={currentSource?.url}
        title={displayName}
        className="w-full h-full border-0"
        // Prevent third-party player ads from opening popups or navigating the top-level LOVAN page.
        sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
      />
    </div>
  );
}
