import { useState } from "react";
import { Server, AlertTriangle, ShieldCheck, ArrowLeft, Film, Sparkles } from "lucide-react";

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

interface ServerDef {
  id: string;
  name: string;
  badge?: string;
  getUrl: (
    id: string | number,
    isTv: boolean,
    s: number,
    ep: number,
    tmdbId?: number | string | null,
    imdbId?: string | null
  ) => string;
}

const SERVERS: ServerDef[] = [
  {
    id: "vidlink",
    name: "Server 1 (VidLink)",
    badge: "Fast & Clean",
    getUrl: (id, isTv, s, ep, tmdbId) => {
      const vidId = tmdbId ?? id;
      const saffron = "F2A93B";
      const darkBg = "1C1C24";
      const params = `primaryColor=${saffron}&secondaryColor=${darkBg}&iconColor=${saffron}&icons=vid`;
      return isTv
        ? `https://vidlink.pro/tv/${vidId}/${s}/${ep}?${params}`
        : `https://vidlink.pro/movie/${vidId}?${params}`;
    },
  },
  {
    id: "vidsrc",
    name: "Server 2 (VidSrc)",
    getUrl: (id, isTv, s, ep) =>
      isTv ? `https://vidsrc.to/embed/tv/${id}/${s}/${ep}` : `https://vidsrc.to/embed/movie/${id}`,
  },
  {
    id: "superembed",
    name: "Server 3 (SuperEmbed)",
    getUrl: (id, isTv, s, ep, tmdbId) => {
      const useId = tmdbId ?? id;
      const isTmdb = typeof useId === "number" || /^\d+$/.test(String(useId));
      const param = isTmdb ? `&tmdb=1` : "";
      return isTv
        ? `https://multiembed.mov/?video_id=${useId}${param}&s=${s}&e=${ep}`
        : `https://multiembed.mov/?video_id=${useId}${param}`;
    },
  },
  {
    id: "2embed",
    name: "Server 4 (2Embed)",
    getUrl: (id, isTv, s, ep) =>
      isTv ? `https://www.2embed.cc/embedtv/${id}&s=${s}&e=${ep}` : `https://www.2embed.cc/embed/${id}`,
  },
];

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
  const [currentServer, setCurrentServer] = useState(0);

  const handleClose = onExit || onClose;
  const displayName = titleName || title || "Online Stream";
  const isTv = kind === "series" || type === "tv";
  const primaryId = tmdbId ?? imdbId ?? null;

  if (!primaryId) {
    return (
      <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#0D0D11] border border-border flex flex-col items-center justify-center p-6 text-center text-ivory">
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
          External stream unavailable: No TMDB or IMDb identifier found for this title. Please check back later.
        </p>
      </div>
    );
  }

  const activeServer = SERVERS[currentServer] ?? SERVERS[0]!;
  const embedUrl = activeServer.getUrl(primaryId, isTv, season, episode, tmdbId, imdbId);

  return (
    <div className="relative flex flex-col aspect-video w-full rounded-xl overflow-hidden bg-[#0D0D11] border border-border text-ivory shadow-2xl">
      {/* Server switch toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#1C1C24] border-b border-border/80 z-10">
        <div className="flex items-center gap-3 min-w-0">
          {handleClose && (
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 rounded-lg bg-[#0D0D11] hover:bg-[#0D0D11]/80 text-ivory hover:text-[#F2A93B] transition-colors"
              title="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold truncate max-w-[180px] sm:max-w-xs md:max-w-md">
              {displayName} {year ? `(${year})` : ""}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] text-[#F2A93B]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>LOVAN Ad Shield Active</span>
            </div>
          </div>
        </div>

        {/* Server Pill Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
          <Server className="w-3.5 h-3.5 text-muted-foreground hidden lg:block" />
          <div className="flex items-center rounded-lg bg-[#0D0D11] p-1 border border-border/60">
            {SERVERS.map((server, idx) => {
              const isActive = idx === currentServer;
              return (
                <button
                  key={server.id}
                  type="button"
                  onClick={() => setCurrentServer(idx)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1 ${
                    isActive
                      ? "bg-[#F2A93B] text-black shadow-sm"
                      : "text-muted-foreground hover:text-ivory"
                  }`}
                >
                  {server.id === "vidlink" && <Sparkles className="w-3 h-3 text-current" />}
                  <span>{server.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sandboxed Video Embed */}
      <div className="relative flex-1 w-full bg-[#0D0D11]">
        <iframe
          key={`${activeServer.id}-${primaryId}-${season}-${episode}`}
          src={embedUrl}
          title={displayName}
          className="w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          referrerPolicy="origin"
          sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
        />
      </div>

      {/* Bottom Notice */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[#1C1C24]/90 text-[11px] text-muted-foreground border-t border-border/60">
        <div className="flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-[#F2A93B] shrink-0" />
          <span>Server 1 (VidLink) is optimized for new releases with saffron controls. If it buffers, switch servers.</span>
        </div>
        <span className="text-muted-foreground/60 hidden sm:inline">
          Official B2 file will replace this stream once uploaded.
        </span>
      </div>
    </div>
  );
}
