import { Play } from "lucide-react";
import type { Title } from "@/data/titles";
import { ImdbRating } from "./ImdbRating";
import { PosterImage } from "./PosterImage";

type Props = {
  title: Title;
  progress?: number | undefined;
  imdbRatings?: Record<string, number | null> | undefined;
  className?: string | undefined;
};

export function TitleCard({ title, progress, className, imdbRatings }: Props) {
  return (
    <div className={`block rounded-md ${className ?? ""}`}>
      <div className="relative overflow-hidden rounded-lg border border-border bg-surface">
        <a
          href={`/title/${encodeURIComponent(title.id)}`}
          aria-label={`Open ${title.name}`}
          tabIndex={0}
          className="group block cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-primary focus-visible:ring-inset"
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
            {title.translatedForUganda ? <span className="absolute left-2 top-2 z-20 rounded-sm border border-amber-300/70 bg-amber-500 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-black shadow-md">Translated</span> : null}
            {typeof progress === "number" ? (
              <div className="absolute inset-x-0 bottom-0 z-20 h-1 bg-black/60">
                <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
              </div>
            ) : null}
          </div>
        </a>
      </div>
      <a
        href={`/title/${encodeURIComponent(title.id)}`}
        tabIndex={0}
        className="block rounded-sm focus:outline-none focus-visible:ring-4 focus-visible:ring-primary focus-visible:ring-offset-4 focus-visible:ring-offset-background"
      >
        <p className="mt-2 truncate text-sm font-medium text-foreground transition-colors hover:text-primary">{title.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[title.kind === "series" ? "Series" : "Film", title.year, title.language].filter(Boolean).join(" · ")}
        </p>
        {imdbRatings ? <div className="mt-1"><ImdbRating id={title.imdbId} ratings={imdbRatings} /></div> : null}
        <span className="mt-1 inline-block text-xs font-semibold text-primary">Open title</span>
      </a>
    </div>
  );
}
