import { useState } from "react";
import { Server, AlertTriangle, ShieldCheck, ArrowLeft } from "lucide-react";

interface EmbedPlayerProps {
  tmdbId: number | string;
  imdbId?: string | null;
  type?: "movie" | "tv";
  season?: number;
  episode?: number;
  title?: string;
  onExit?: () => void;
}

const SERVERS = [
  {
    id: "vidsrc",
    name: "Server 1 (VidSrc - Fast)",
    getMovieUrl: (tmdbId: string | number) => `https://vidsrc.to/embed/movie/${tmdbId}`,
    getTvUrl: (tmdbId: string | number, s: number, ep: number) =>
      `https://vidsrc.to/embed/tv/${tmdbId}/${s}/${ep}`,
  },
  {
    id: "atlantic",
    name: "Server 2 (Atlantic)",
    getMovieUrl: (tmdbId: string | number) => `https://atlantic.st/embed/movie/${tmdbId}`,
    getTvUrl: (tmdbId: string | number, s: number, ep: number) =>
      `https://atlantic.st/embed/tv/${tmdbId}/${s}/${ep}`,
  },
  {
    id: "vidzee",
    name: "Server 3 (Vidzee)",
    getMovieUrl: (tmdbId: string | number) => `https://player.vidzee.wtf/embed/movie/${tmdbId}`,
    getTvUrl: (tmdbId: string | number, s: number, ep: number) =>
      `https://player.vidzee.wtf/embed/tv/${tmdbId}/${s}/${ep}`,
  },
  {
    id: "2embed",
    name: "Server 4 (2Embed)",
    getMovieUrl: (tmdbId: string | number) => `https://www.2embed.cc/embed/${tmdbId}`,
    getTvUrl: (tmdbId: string | number, s: number, ep: number) =>
      `https://www.2embed.cc/embedtv/${tmdbId}&s=${s}&e=${ep}`,
  },
];

export function EmbedPlayer({
  tmdbId,
  type = "movie",
  season = 1,
  episode = 1,
  title,
  onExit,
}: EmbedPlayerProps) {
  const [currentServer, setCurrentServer] = useState(0);

  const activeServer = SERVERS[currentServer];
  const embedUrl =
    type === "tv"
      ? activeServer.getTvUrl(tmdbId, season, episode)
      : activeServer.getMovieUrl(tmdbId);

  return (
    <div className="relative flex flex-col w-full h-full bg-black text-ivory">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-charcoal/90 border-b border-border z-10">
        <div className="flex items-center gap-3">
          {onExit && (
            <button
              onClick={onExit}
              className="p-1.5 rounded-lg bg-surface/60 hover:bg-surface text-ivory transition-colors"
              title="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div>
            <h2 className="text-sm font-semibold truncate max-w-[200px] sm:max-w-md">
              {title || "Web Stream Player"}
            </h2>
            <div className="flex items-center gap-1.5 text-xs text-saffron">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>LOVAN Ad Shield Active</span>
            </div>
          </div>
        </div>

        {/* Server Switcher Dropdown */}
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-muted-foreground hidden sm:block" />
          <select
            value={currentServer}
            onChange={(e) => setCurrentServer(Number(e.target.value))}
            className="bg-surface border border-border text-xs rounded-md px-2.5 py-1.5 text-ivory focus:outline-none focus:ring-1 focus:ring-saffron"
          >
            {SERVERS.map((server, idx) => (
              <option key={server.id} value={idx}>
                {server.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sandboxed Video Embed */}
      <div className="relative flex-1 w-full bg-black">
        <iframe
          key={`${activeServer.id}-${tmdbId}`}
          src={embedUrl}
          title={title || "Movie Stream"}
          className="w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          referrerPolicy="origin"
          /* 
            CRITICAL AD-BLOCKER:
            Omit allow-popups and allow-top-navigation.
            This prevents their iframe from launching new casino tabs or redirecting the viewer!
          */
          sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
        />
      </div>

      {/* Bottom Notice */}
      <div className="flex items-center justify-between px-4 py-2 bg-charcoal/80 text-[11px] text-muted-foreground border-t border-border">
        <div className="flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-saffron shrink-0" />
          <span>If video fails or buffers, switch server above.</span>
        </div>
        <span className="text-muted-foreground/60 hidden sm:inline">
          Official B2 file will replace this stream once uploaded.
        </span>
      </div>
    </div>
  );
}
