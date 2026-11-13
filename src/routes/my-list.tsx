import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCatalog } from "@/lib/use-catalog";
import { useWatchlist } from "@/lib/viewer";
import { PageHeading, TitleGrid } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/my-list")({
  head: () => ({
    meta: [
      { title: "My List | LOVAN" },
      { name: "description", content: "Titles you saved to watch later on LOVAN." },
      { property: "og:title", content: "My List | LOVAN" },
      { property: "og:description", content: "Titles you saved to watch later on LOVAN." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MyListPage,
});

function MyListPage() {
  const { titles } = useCatalog();
  const list = useWatchlist();
  const [kind, setKind] = useState<"all" | "movie" | "series">("all");
  const [sort, setSort] = useState<"saved" | "title" | "year">("saved");
  const items = useMemo(() => {
    const saved = list.ids.map((id) => titles.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => Boolean(t));
    const filtered = saved.filter((title) => kind === "all" || title.kind === kind);
    return [...filtered].sort((a, b) => {
      if (sort === "title") return a.name.localeCompare(b.name);
      if (sort === "year") return b.year - a.year || a.name.localeCompare(b.name);
      return list.ids.indexOf(a.id) - list.ids.indexOf(b.id);
    });
  }, [kind, list.ids, sort, titles]);
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-12 sm:px-6">
      <PageHeading title="My List" description="Everything you saved for later." />
      {!list.signedIn ? (
        <p className="text-sm text-muted-foreground">
          <Link to="/auth" className="text-primary">Sign in</Link> to save titles to your list.
        </p>
      ) : list.ids.length === 0 && !list.loading ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-base font-medium text-foreground">Your list is waiting for its first title</p>
          <p className="mt-2 text-sm text-muted-foreground">Save films and series as you browse, then find them here.</p>
          <Link to="/explore" className="mt-5 inline-flex rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground">Explore titles</Link>
        </div>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{items.length} saved title{items.length === 1 ? "" : "s"}</p>
            <div className="flex flex-wrap gap-2">
              <div className="flex rounded-md border border-border p-1" aria-label="Filter saved titles">
                {(["all", "movie", "series"] as const).map((value) => (
                  <button key={value} type="button" onClick={() => setKind(value)} className={`rounded px-3 py-1.5 text-xs capitalize transition-colors ${kind === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                    {value === "all" ? "All" : value === "movie" ? "Films" : "Series"}
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor="my-list-sort">Sort saved titles</label>
              <select id="my-list-sort" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground">
                <option value="saved">Recently added</option>
                <option value="title">Title A–Z</option>
                <option value="year">Release year</option>
              </select>
            </div>
          </div>
          {items.length ? <TitleGrid items={items} /> : <p className="py-10 text-center text-sm text-muted-foreground">No saved titles in this category.</p>}
        </>
      )}
    </div>
  );
}
