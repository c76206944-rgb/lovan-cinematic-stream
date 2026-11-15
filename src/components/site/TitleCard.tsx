import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Download, Play } from "lucide-react";
import type { Title } from "@/data/titles";
import { getOfflineVideoUrl } from "@/lib/offline.functions";
import { getOffline } from "@/lib/offline-store";
import { downloadPercent, onDownloadDone, startDownload, useActiveDownloads } from "@/lib/download-manager";
import { useAccount } from "@/lib/use-account";
import { PosterImage } from "./PosterImage";

type Props = {
  title: Title;
  progress?: number | undefined;
  className?: string | undefined;
};

function CardOfflineDownload({ title }: { title: Title }) {
  const account = useAccount();
  const getUrl = useServerFn(getOfflineVideoUrl);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const job = useActiveDownloads().find((item) => item.id === title.id);

  useEffect(() => {
    let active = true;
    setSaved(false);
    if (!title.hasVideo) return;
    void getOffline(title.id).then((item) => {
      if (active && item) setSaved(true);
    }).catch(() => undefined);
    const cancel = onDownloadDone((id) => {
      if (active && id === title.id) setSaved(true);
    });
    return () => { active = false; cancel(); };
  }, [title.id, title.hasVideo]);

  if (!title.hasVideo) return null;

  const start = () => {
    setMessage(null);
    if (!account.userId) {
      setMessage("Sign in to save offline");
      return;
    }
    const name = title.kind === "series"
      ? `${title.name} · S${title.season ?? 1} E${title.episode ?? 1}`
      : title.name;
    startDownload(title.id, name, async () => (await getUrl({ data: { id: title.id } })).url);
  };

  const label = saved
    ? "Saved offline"
    : job && job.status !== "failed"
      ? job.status === "saving" ? "Saving…" : `Downloading ${downloadPercent(job)}%`
      : "Save offline";

  return (
    <div className="absolute bottom-2 right-2 z-30 flex flex-col items-end">
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!saved && (!job || job.status === "failed")) start();
        }}
        disabled={saved || Boolean(job && job.status !== "failed")}
        aria-label={label}
        title={label}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/20 bg-black/80 px-2.5 text-[11px] font-medium text-white shadow-md backdrop-blur transition-colors hover:bg-black disabled:cursor-default disabled:opacity-90"
      >
        <Download className="size-3.5" />
        <span>{label}</span>
      </button>
      {message || job?.error ? (
        <span className="mt-1 rounded bg-black/85 px-2 py-1 text-[10px] text-white">{message ?? job?.error}</span>
      ) : null}
    </div>
  );
}

export function TitleCard({ title, progress, className }: Props) {
  return (
    <div className={`block rounded-md ${className ?? ""}`}>
      <div className="relative overflow-hidden rounded-lg border border-border bg-surface">
        <Link
          to="/title/$titleId"
          params={{ titleId: title.id }}
          aria-label={`Open ${title.name}`}
          className="group block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
        >
          <div className="relative">
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/0 opacity-0 transition-all duration-200 group-hover:bg-black/25 group-hover:opacity-100 group-focus-visible:opacity-100">
              <span className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
                <Play className="ml-0.5 size-5" fill="currentColor" />
              </span>
            </div>
            <PosterImage
              src={title.image}
              titleId={title.id}
              alt={title.name}
              loading="lazy"
              decoding="async"
              width={1000}
              height={1500}
              className="aspect-[2/3] w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.035]"
            />
            {typeof progress === "number" ? (
              <div className="absolute inset-x-0 bottom-0 z-20 h-1 bg-black/60">
                <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
              </div>
            ) : null}
          </div>
        </Link>
        <CardOfflineDownload title={title} />
      </div>
      <Link to="/title/$titleId" params={{ titleId: title.id }} className="block">
        <p className="mt-2 truncate text-sm font-medium text-foreground transition-colors hover:text-primary">{title.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[title.kind === "series" ? "Series" : "Film", title.year, title.language].filter(Boolean).join(" · ")}
        </p>
      </Link>
    </div>
  );
}
