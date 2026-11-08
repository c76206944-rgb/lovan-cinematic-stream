import { createFileRoute } from "@tanstack/react-router";
import { DownloadsView } from "@/components/site/DownloadsView";

export const Route = createFileRoute("/downloads")({
  head: () => ({
    meta: [
      { title: "Free Movie Downloads for Offline Viewing — Low Data | LOVAN" },
      {
        name: "description",
        content: "Save and download full movies and TV series to watch offline on your phone or PC with low mobile data usage. Enjoy free offline entertainment without an internet connection on LOVAN.",
      },
      { property: "og:title", content: "Free Movie Downloads for Offline Viewing — Low Data | LOVAN" },
      { property: "og:description", content: "Save and watch LOVAN movies and series offline without using mobile data." },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://lovan.site/downloads" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/downloads" }],
  }),
  component: DownloadsPage,
});

function DownloadsPage() {
  return <DownloadsView />;
}
