import { Link } from "@tanstack/react-router";
import { openConsentSettings } from "@/lib/ads";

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
        <section className="mt-8 rounded-lg border border-border bg-card/50 p-4 sm:p-5" aria-label="Install LOVAN">
          <h2 className="font-display text-base font-semibold text-foreground">Use LOVAN like an app</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Want LOVAN on your phone’s home screen? On Android, open LOVAN in Chrome, tap the three-dot menu (⋮), choose <strong className="text-foreground">Install app</strong> or <strong className="text-foreground">Add to Home screen</strong>, then tap <strong className="text-foreground">Install</strong> when prompted. You do not need to download an APK.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            If you do not see an install option, keep using LOVAN in your browser. The website remains available as usual.
          </p>
        </section>
        <p className="mt-4 max-w-3xl text-xs text-muted-foreground">
          LOVAN is a 100% free streaming platform with zero subscriptions, low-data mobile streaming, and offline downloads for phones and computers.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted-foreground">
          Disclaimer: LOVAN does not own the films and series shown here. They come from different sources, and all rights belong to their respective owners. If you own a title and want it removed, use Request removal.
        </p>
      </div>
    </footer>
  );
}
