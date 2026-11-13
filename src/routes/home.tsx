import { Fragment } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Dices, Play } from "lucide-react";
import { buildRails, collapseSeries } from "@/data/titles";
import { Rail } from "@/components/site/Rail";
import { AdSlot } from "@/components/site/AdSlot";
import { ComingSoon } from "@/components/site/ComingSoon";
import { useCatalog } from "@/lib/use-catalog";
import { useCollections, useProgress } from "@/lib/viewer";
import { useRatingStats } from "@/components/site/TitleRating";
import type { Rail as RailType, Title } from "@/data/titles";

export const Route = createFileRoute("/home")({
  head: () => ({
    meta: [
      { title: "Watch Movies & Series Online Free | LOVAN Streaming" },
      {
        name: "description",
        content: "Stream the newest movies, top-rated TV series, and K-dramas free online. Enjoy fast low-data mobile streaming, offline downloads, and no subscription on LOVAN.",
      },
      { property: "og:title", content: "Watch Movies & Series Online Free | LOVAN Streaming" },
      {
        property: "og:description",
        content: "Stream the newest movies, top-rated TV series, and K-dramas free online. Enjoy fast low-data mobile streaming, offline downloads, and no subscription on LOVAN.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://lovan.site/home" },
      { property: "og:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
      { property: "og:image:secure_url", content: "https://lovan.site/og-lovan.jpg?v=2" },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "LOVAN" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/home" }],
  }),
  component: HomePage,
});

function HomePage() {
  const { titles, loading } = useCatalog();
  const navigate = useNavigate();
  const collections = useCollections().filter((c) => c.published);
  const progress = useProgress();
  const byId = (id: string) => titles.find((t) => t.id === id);
  const pickIds = (ids: string[]) => ids.map(byId).filter((t): t is Title => Boolean(t));
  const heroList = collections.find((c) => c.placement === "hero");
  const hero = (heroList ? pickIds(heroList.title_ids)[0] : undefined) ?? collapseSeries(titles)[0];
  const unfinishedProgress = progress.filter((p) => p.duration_seconds > 0 && p.position_seconds > 30 && p.position_seconds < p.duration_seconds - 30);
  const continueItems = pickIds(unfinishedProgress.map((p) => p.title_id));
  const continuePercent = Object.fromEntries(unfinishedProgress.map((p) => [
    p.title_id,
    Math.min(100, Math.round((p.position_seconds / p.duration_seconds) * 100)),
  ]));
  const surprisePool = collapseSeries(titles).filter((title) => title.hasVideo);
  const surpriseMe = () => {
    if (!surprisePool.length) return;
    const pick = surprisePool[Math.floor(Math.random() * surprisePool.length)];
    if (pick) void navigate({ to: "/title/$titleId", params: { titleId: pick.id } });
  };
  const stats = useRatingStats();
  const topRated = collapseSeries(titles)
    .filter((t) => (stats.get(t.id)?.votes ?? 0) > 0)
    .sort((a, b) => (stats.get(b.id)?.average ?? 0) - (stats.get(a.id)?.average ?? 0))
    .slice(0, 12);
  const custom: RailType[] = collections
    .filter((c) => c.placement === "rail")
    .map((c) => ({ id: `col-${c.id}`, heading: c.label, items: pickIds(c.title_ids) }));
  const rails = [
    ...(continueItems.length ? [{ id: "continue", heading: "Continue watching", items: continueItems }] : []),
    ...(topRated.length ? [{ id: "top-rated", heading: "Top rated by viewers", items: topRated }] : []),
    ...custom,
    ...buildRails(titles),
  ];

  if (!hero) {
    return (
      <div className="mx-auto max-w-[1600px] px-4 py-24 sm:px-6">
        <h1 className="text-2xl font-semibold text-foreground">{loading ? "Loading" : "Nothing to watch yet"}</h1>
        {!loading ? <p className="mt-3 text-sm text-muted-foreground">Published films and series will appear here.</p> : null}
      </div>
    );
  }

  return (
    <div className="pb-16">
      <section className="relative isolate overflow-hidden">
        <img src={hero.image} alt="" width={1536} height={864} loading="eager" fetchPriority="high" decoding="async" className="h-[58vh] min-h-[380px] max-h-[720px] w-full object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-r from-background/90 via-background/45 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/10" />
        <div className="absolute inset-0 flex items-end">
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-10 sm:px-8 lg:pb-14">
            <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-primary sm:text-xs">FEATURED ON LOVAN</p>
            <h1 className="mt-3 max-w-2xl break-words text-3xl font-semibold leading-tight text-foreground sm:text-5xl lg:text-6xl">{hero.name}</h1>
            <p className="mt-2 text-xs text-muted-foreground">
              {[hero.year, hero.runtime, hero.country, hero.language, hero.maturity].filter(Boolean).join(" · ")}
            </p>
            {hero.synopsis ? <p className="mt-3 line-clamp-3 max-w-xl text-sm text-muted-foreground">{hero.synopsis}</p> : null}
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/title/$titleId"
                params={{ titleId: hero.id }}
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5 hover:opacity-90"
              >
                <Play className="size-4" fill="currentColor" />
                View title
              </Link>
              <button
                type="button"
                onClick={surpriseMe}
                disabled={surprisePool.length === 0}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-foreground/25 bg-background/55 px-5 py-2.5 text-sm font-medium text-foreground backdrop-blur-sm transition-colors hover:border-primary hover:bg-background/80 disabled:opacity-50"
              >
                <Dices className="size-4" />
                Surprise me
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1600px]">
        {rails.map((rail, i) => (
          <Fragment key={rail.id}>
            <Rail rail={rail} progress={rail.id === "continue" ? continuePercent : undefined} />
            {i === 1 ? <AdSlot placement="banner" /> : null}
            {i === 0 ? <ComingSoon /> : null}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
