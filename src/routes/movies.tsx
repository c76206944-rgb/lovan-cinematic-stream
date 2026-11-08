import { createFileRoute } from "@tanstack/react-router";
import { collapseSeries } from "@/data/titles";
import { useCatalog } from "@/lib/use-catalog";
import { PageHeading, TitleGrid } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/movies")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Free Movies Online | Stream & Download Full HD Films | LOVAN" },
      {
        name: "description",
        content: "Watch and stream full movies online free without subscription or registration. Explore action, drama, romance, and Nollywood films with low-data streaming and offline downloads on LOVAN.",
      },
      { property: "og:title", content: "Free Movies Online | Stream & Download Full HD Films | LOVAN" },
      { property: "og:description", content: "Stream full movies online free without subscription. Fast low-data mobile playback on LOVAN." },
      { property: "og:url", content: "https://lovan.site/movies" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/movies" }],
  }),
  component: MoviesPage,
});

function MoviesPage() {
  const { titles: all } = useCatalog();
  const titles = collapseSeries(all);
  const items = titles.filter((t) => t.kind === "movie");
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
      <PageHeading
        title="Watch Full Movies Free Online"
        description="Stream or download feature films on mobile and desktop with zero subscription. Low-data playback and offline viewing available on LOVAN."
      />
      <TitleGrid items={items} />
    </div>
  );
}
