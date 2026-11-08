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
    body: "Browse top movies, TV series, K-dramas with English subtitles, and African films. Fast streaming with no subscription, registration, or credit card required.",
  },
  {
    title: "Low-Data & Mobile Friendly",
    body: "Optimized for smooth playback on Android phones, iPhones, tablets, and laptops without burning through expensive mobile data bundles.",
  },
  {
    title: "Save for Offline",
    body: "Download movies and episodes directly to your phone or computer to watch offline anywhere without an active internet connection.",
  },
  {
    title: "Clean & Free Experience",
    body: "LOVAN is 100% free with clean playback, no forced redirects, and no deceptive pop-up cascades.",
  },
];

const faq = [
  {
    q: "Is LOVAN really free without a subscription?",
    a: "Yes. LOVAN is 100% free with zero subscription, no credit card, and no registration required. You can start streaming immediately.",
  },
  {
    q: "Can I watch movies offline without using mobile data?",
    a: "Yes! Every title can be saved directly in your browser or phone so you can enjoy offline playback anywhere with zero active data usage.",
  },
  {
    q: "Which devices and browsers work with LOVAN?",
    a: "LOVAN works smoothly on Android phones, iPhones, iPads, Mac, and Windows PCs. You can also install LOVAN as an app on your home screen.",
  },
  {
    q: "How is LOVAN different from other movie sites?",
    a: "Unlike sites overloaded with malicious redirects, spam tabs, and pop-up traps, LOVAN delivers clean, direct streaming and fast low-data downloads.",
  },
  {
    q: "Can I request specific movies, series, or K-dramas?",
    a: "Yes! Use the Request a title link in the footer to suggest films or series you want uploaded to the catalog.",
  },
];

function Landing() {
  const { titles } = useCatalog();
  const shown = collapseSeries(titles);
  const featured = shown[0];

  return (
    <div>
      <section className="relative">
        <img src={featured?.image ?? still01} alt="" width={1536} height={864} className="h-[70vh] min-h-[420px] w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
        <div className="absolute inset-0 flex items-end">
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-12 sm:px-6">
            <h1 className="max-w-3xl text-4xl font-semibold leading-tight text-foreground sm:text-6xl">
              Cinema, wherever your story takes you.
            </h1>
            <p className="mt-4 max-w-xl text-sm text-muted-foreground sm:text-base">
              Stream full movies and series online free or download to watch offline without internet. Fast, low-data mobile streaming with no subscription required.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/home" className="rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">
                Start watching
              </Link>
              <Link to="/search" className="rounded-md border border-border px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface">
                Search
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1600px] px-4 py-16 sm:px-6">
        <div className="grid gap-10 border-t border-border pt-10 sm:grid-cols-2 lg:grid-cols-4">
          {sections.map((section) => (
            <div key={section.title}>
              <h2 className="text-lg font-semibold text-foreground">{section.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{section.body}</p>
            </div>
          ))}
        </div>
      </section>

      {shown.length ? (
        <section className="mx-auto max-w-[1600px] px-4 sm:px-6">
          <h2 className="text-xl font-semibold text-foreground">Latest titles</h2>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
