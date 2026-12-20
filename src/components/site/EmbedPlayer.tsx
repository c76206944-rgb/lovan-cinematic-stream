import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { resolveExternalStreamIds } from "@/lib/public-catalog.functions";
import { enterPlayback } from "@/lib/ads";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { ArrowLeft, Film, RotateCcw } from "lucide-react";
import { externalStreamSources, EXTERNAL_PLAYER_ALLOW } from "@/lib/external-stream";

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
  titleId?: string | undefined;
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
  titleId,
  onExit,
  onClose,
}: EmbedPlayerProps) {
  const resolveIds = useServerFn(resolveExternalStreamIds);
  const trackedStartRef = useRef(false);
  useEffect(() => enterPlayback(), []);
  const [resolvedIds, setResolvedIds] = useState<{ tmdbId: number | null; imdbId: string | null } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [serverIndex, setServerIndex] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [frameError, setFrameError] = useState(false);

  const handleClose = onExit || onClose;
  const displayName = titleName || title || "Online Stream";
  const isTv = kind === "series" || type === "tv";
  const effectiveTmdbId = tmdbId ?? resolvedIds?.tmdbId ?? null;
  const effectiveImdbId = imdbId ?? resolvedIds?.imdbId ?? null;
  const streamSources = externalStreamSources({
    tmdbId: effectiveTmdbId, imdbId: effectiveImdbId, isTv, season, episode,
  });
  const currentSource = streamSources[serverIndex % streamSources.length];

  useEffect(() => {
    setServerIndex(0);
    setRetryCount(0);
    setFrameError(false);
  }, [effectiveTmdbId, effectiveImdbId, isTv, season, episode]);

  useEffect(() => {
    setResolvedIds(null);
    setLookupError(null);
    setLookingUp(false);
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

  if (!currentSource) {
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

      {/* A recovery action, not a viewer-facing server selector. */}
      <button
        type="button"
        onClick={() => {
          setFrameError(false);
          setServerIndex((prev) => (prev + 1) % streamSources.length);
          setRetryCount((prev) => prev + 1);
        }}
        className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md text-xs text-muted-foreground hover:text-ivory hover:bg-black/80 transition-all opacity-70 hover:opacity-100 shadow-lg"
        title="Retry playback"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Retry playback</span>
      </button>

      {frameError ? (
        <div role="alert" className="absolute inset-0 z-10 flex items-center justify-center bg-background p-6 text-center">
          <p className="max-w-md text-sm text-muted-foreground">The external player could not load. Retry playback or go back. LOVAN cannot guarantee that this provider has the video.</p>
        </div>
      ) : null}

      {/* Clean, edge-to-edge frame */}
      <iframe
        key={`${currentSource}-${retryCount}`}
        src={currentSource}
        title={displayName}
        className="w-full h-full border-0"
        // These providers reject sandboxed frames; keep media permissions explicit.
        allow={EXTERNAL_PLAYER_ALLOW}
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => {
          if (trackedStartRef.current) return;
          trackedStartRef.current = true;
          trackAnalyticsEvent("video_start", {
            video_id: titleId,
            video_title: displayName,
            content_type: isTv ? "episode" : "movie",
            episode_label: isTv ? "Season " + season + " · Episode " + episode : undefined,
          });
        }}
        onError={() => {
          trackAnalyticsEvent("video_error", {
            video_id: titleId,
            video_title: displayName,
            content_type: isTv ? "episode" : "movie",
            error_code: "external_iframe_load",
          });
          setFrameError(true);
        }}
      />
    </div>
  );
}
