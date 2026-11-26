import { Link } from "@tanstack/react-router";
import { openConsentSettings } from "@/lib/ads";
import { AdConsentBanner } from "@/components/site/AdConsentBanner";

const links = [
  { to: "/movies", label: "Movies" },
  { to: "/series", label: "Series" },
  { to: "/requests", label: "Request a title" },
  { to: "/downloads", label: "Downloads" },
  { to: "/removal-request", label: "Request removal" },
  { to: "/help", label: "Help" },
  { to: "/contact", label: "Contact" },
  { to: "/terms", label: "Terms" },
  { to: "/privacy", label: "Privacy" },
  { to: "/cookie-policy", label: "Cookie Policy" },
] as const;

export function Footer() {
  return (
    <footer className="mt-24 border-t border-border pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-[1600px] px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span className="font-display text-sm font-semibold tracking-[0.22em] text-primary">
            LOVAN
          </span>
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {link.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={openConsentSettings}
            className="text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Privacy choices
          </button>
          <a
            href="https://t.me/lovansite"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-primary transition-colors hover:text-foreground"
          >
            Join us on Telegram
          </a>
        </div>
        <section className="mt-8 rounded-lg border border-border bg-card/50 p-4 sm:p-5" aria-label="LOVAN Android app">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">Get the LOVAN Android app</h2>
              <p className="mt-1 max-w-xl text-sm text-muted-foreground">Prefer an app? Download LOVAN for Android, install it, and keep enjoying the same live LOVAN library. The browser version will remain available too.</p>
            </div>
            <a
              href="https://github.com/c76206944-rgb/lovan-cinematic-stream/releases/latest/download/app-debug.apk"
              className="inline-flex shrink-0 items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              download
            >
              Download Android app
            </a>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">To install: open the downloaded APK, allow your browser to install apps if Android asks, then tap Install. If an advert opens another page, use your browser’s Back button or close the advert tab to return to LOVAN. You can then continue browsing or watching.</p>
        </section>
        <p className="mt-4 max-w-3xl text-xs text-muted-foreground">
          LOVAN is a 100% free streaming platform with zero subscriptions, low-data mobile streaming, and offline downloads for phones and computers.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted-foreground">
          Disclaimer: LOVAN does not own the films and series shown here. They come from different sources, and all rights belong to their respective owners. If you own a title and want it removed, use Request removal.
        </p>
      </div>
      <AdConsentBanner />
    </footer>
  );
}
