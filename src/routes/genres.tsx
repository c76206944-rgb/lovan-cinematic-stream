import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { collapseSeries, uniq } from "@/data/titles";
import { useCatalog } from "@/lib/use-catalog";
import { PageHeading, TitleGrid } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/genres")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Browse Movies & Series by Genre | Action, K-Drama, Nollywood | LOVAN" },
      {
        name: "description",
        content: "Explore free movies and TV series by genre: action, romance, thriller, K-dramas with subtitles, Nollywood, and comedy on LOVAN.",
      },
      { property: "og:title", content: "Browse Movies & Series by Genre | Action, K-Drama, Nollywood | LOVAN" },
      { property: "og:description", content: "Filter free films and series by genre. Stream instantly or save for offline viewing with low data." },
      { property: "og:url", content: "https://lovan.site/genres" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/genres" }],
  }),
  component: GenresPage,
});

function GenresPage() {
  const { titles: all } = useCatalog();
  const titles = collapseSeries(all);
  const genres = uniq(titles.flatMap((t) => t.genres));
  const [active, setActive] = useState<string>("");
  const current = active || genres[0] || "";
  const items = titles.filter((t) => t.genres.includes(current));

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
      <PageHeading
        title="Browse Movies & Series by Genre"
        description="Filter free films and series by category. Stream instantly or save for offline playback with low mobile data."
      />
      <div className="mb-8 flex flex-wrap gap-2">
        {genres.map((genre) => (
          <button
            key={genre}
            type="button"
            onClick={() => setActive(genre)}
            className={`rounded-sm border px-3 py-1.5 text-xs transition-colors ${
              genre === current
                ? "border-primary text-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {genre}
          </button>
        ))}
      </div>
      <TitleGrid items={items} />
    </div>
  );
}
