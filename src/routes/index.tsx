import { createFileRoute, Link } from "@tanstack/react-router";
import { collapseSeries } from "@/data/titles";
import { TitleCard } from "@/components/site/TitleCard";
import { useCatalog } from "@/lib/use-catalog";
import still01 from "@/assets/still-01.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LOVAN | Free Movie & Series Streaming — Low Data & Offline Downloads" },
      {
        name: "description",
        content: "Watch full movies and TV series online free without subscription. Download titles on your phone to watch offline with low data usage on LOVAN.",
      },
      { property: "og:title", content: "LOVAN | Free Movie & Series Streaming — Low Data & Offline Downloads" },
      {
        property: "og:description",
        content: "Watch full movies and TV series online free without subscription. Download titles on your phone to watch offline with low data usage on LOVAN.",
      },
      {
        name: "twitter:description",
        content: "Watch full movies and TV series online free without subscription. Download titles on your phone to watch offline with low data usage on LOVAN.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://lovan.site/" },
      { property: "og:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
      { property: "og:image:secure_url", content: "https://lovan.site/og-lovan.jpg?v=2" },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "LOVAN" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
    ],
    links: [{ rel: "canonical", href: "https://lovan.site/" }],
  }),
  component: Landing,
});

const sections = [
  {
    title: "Discover & Stream",
    body: "Browse movies, series, K-dramas and African films in one place. No paid subscription is required.",
  },
  {
    title: "Low-Data & Mobile Friendly",
    body: "Watch on Android, iPhone, tablet or computer. Choose a playback quality that suits your connection when the option is available.",
  },
  {
    title: "Save for Offline",
    body: "Save supported titles to your device and watch them later, even when you are offline.",
  },
  {
    title: "Free to Watch",
    body: "Watch without a paid subscription. LOVAN may show adverts to support the service.",
  },
];

const faq = [
  {
    q: "Is LOVAN really free without a subscription?",
    a: "Yes. You can watch on LOVAN without paying for a subscription. The service may show adverts.",
  },
  {
    q: "Can I watch movies offline without using mobile data?",
    a: "Some titles support offline saving. When the download option is available, save the title while connected and watch it later without streaming data.",
  },
  {
    q: "Which devices and browsers work with LOVAN?",
    a: "LOVAN works in modern browsers on Android phones, iPhones, tablets and computers. You can also add the site to your device's home screen.",
  },
  {
    q: "How is LOVAN different from other movie sites?",
    a: "LOVAN brings films and series together with mobile-friendly playback and offline saving for titles that support it.",
  },
  {
    q: "Can I request specific movies, series, or K-dramas?",
    a: "Use the Request a title link in the footer to suggest a film or series for the catalogue.",
  },
];

function Landing() {
  const { titles } = useCatalog();
  const shown = collapseSeries(titles);
  const featured = shown[0];

  return (
    <div>
      <section className="relative isolate min-h-[620px] overflow-hidden sm:min-h-[700px]">
        <img src={featured?.image ?? still01} alt="" width={1536} height={864} fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/65 to-background/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/15" />
        <div className="relative mx-auto flex min-h-[620px] max-w-[1600px] items-end px-5 pb-16 pt-28 sm:min-h-[700px] sm:px-10 sm:pb-20 lg:items-center">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/35 bg-background/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.24em] text-primary backdrop-blur-md sm:text-xs">
              <span className="size-1.5 rounded-full bg-primary" />
              Films and series to watch
            </div>
            <h1 className="mt-6 max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-6xl lg:text-7xl">
              Films and series.
              <span className="block text-primary">Watch on your terms.</span>
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-7 text-foreground/75 sm:text-base">
              Browse films and series, pick a title and press play. LOVAN is built for everyday viewing on phones, tablets and computers.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/home" className="inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-lg shadow-black/20 transition-all hover:-translate-y-0.5 hover:brightness-105">
                Explore the library <span aria-hidden="true" className="ml-2">→</span>
              </Link>
              <Link to="/search" className="inline-flex min-h-12 items-center justify-center rounded-md border border-foreground/25 bg-background/45 px-6 text-sm font-semibold text-foreground backdrop-blur-md transition-colors hover:border-primary/60 hover:bg-background/70">
                Find a title
              </Link>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-7 gap-y-3 border-t border-foreground/15 pt-5 text-xs text-foreground/65">
              <span>Built for mobile viewing</span>
              <span>Save titles for later</span>
              <span>No subscription required</span>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1600px] px-4 py-16 sm:px-6 lg:py-20">
        <div className="mb-9 max-w-xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-primary">Made for everyday viewing</p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Pick a title. Press play.</h2>
        </div>
        <div className="grid gap-8 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-4">
          {sections.map((section) => (
            <div key={section.title}>
              <h2 className="text-lg font-semibold text-foreground">{section.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{section.body}</p>
            </div>
          ))}
        </div>
      </section>

      {shown.length ? (
        <section className="mx-auto max-w-[1600px] px-4 py-4 sm:px-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-primary">Fresh from the library</p>
              <h2 className="mt-2 text-2xl font-semibold text-foreground">Latest titles</h2>
            </div>
            <Link to="/home" className="shrink-0 text-xs font-semibold text-primary transition-opacity hover:opacity-75">View all <span aria-hidden="true">→</span></Link>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {shown.slice(0, 8).map((title) => (
              <TitleCard key={title.id} title={title} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mx-auto max-w-[1600px] px-4 py-20 sm:px-6">
        <h2 className="text-xl font-semibold text-foreground">Frequently Asked Questions</h2>
        <dl className="mt-6 grid gap-6 sm:grid-cols-2">
          {faq.map((item) => (
            <div key={item.q} className="border-t border-border pt-4">
              <dt className="text-sm font-medium text-foreground">{item.q}</dt>
              <dd className="mt-2 text-sm text-muted-foreground">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
