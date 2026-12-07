import { createFileRoute } from "@tanstack/react-router";
import { collapseSeries } from "@/data/titles";
import { useTranslatedCatalog } from "@/lib/use-catalog";
import { useAccount } from "@/lib/use-account";
import { PageHeading, TitleGrid } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/translated")({
  head: () => ({
    meta: [
      { title: "Translated Movies | LOVAN Uganda" },
      { name: "description", content: "Translated movies and series on LOVAN Uganda." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TranslatedPage,
});

function TranslatedPage() {
  const account = useAccount();
  const { titles, loading } = useTranslatedCatalog();
  if (!account.ready) return <div className="mx-auto max-w-[1600px] px-4 py-12">Loading your regional catalogue…</div>;
  if (!account.staff && account.countryCode !== "UG") {
    return <div className="mx-auto max-w-[1600px] px-4 py-12"><PageHeading title="Regional catalogue unavailable" description="This collection is available to accounts with Uganda selected as their country." /></div>;
  }
  const items = collapseSeries(titles);
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
      <PageHeading title="Translated Movies & Series" description="A separate collection of translated titles for LOVAN viewers in Uganda." />
      {loading ? <p className="text-sm text-muted-foreground">Loading translated titles…</p> : <TitleGrid items={items} />}
    </div>
  );
}
