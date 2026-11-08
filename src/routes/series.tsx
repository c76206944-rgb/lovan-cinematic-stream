import { createFileRoute } from "@tanstack/react-router";
import { collapseSeries } from "@/data/titles";
import { useCatalog } from "@/lib/use-catalog";
import { PageHeading, TitleGrid } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/series")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Free TV Series & K-Dramas with English Subtitles | LOVAN" },
      {
        name: "description",
        content: "Stream and download popular TV series, K-dramas with English subtitles, and African drama series free online. Binge full episodes on mobile with low data on LOVAN.",
      },
      { property: "og:title", content: "Free TV Series & K-Dramas with English Subtitles | LOVAN" },
      { property: "og:description", content: "Stream and download popular TV series and K-dramas with English subtitles free online on LOVAN." },
      { property: "og:url", content: "https://lovan.site/series" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/series" }],
  }),
  component: SeriesPage,
});

function SeriesPage() {
  const { titles: all } = useCatalog();
  const titles = collapseSeries(all);
  const items = titles.filter((t) => t.kind === "series");
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
      <PageHeading
        title="Free TV Series & K-Dramas with English Subtitles"
        description="Stream full episodes of popular TV series, Korean dramas with English subs, and binge-worthy drama releases on mobile and desktop."
      />
      <TitleGrid items={items} />
    </div>
  );
}
