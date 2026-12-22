import { Link } from "@tanstack/react-router";
import { Compass, Home, Languages, List, Search, User } from "lucide-react";
import { useAccount } from "@/lib/use-account";
import { KidsModeButton } from "@/components/site/KidsModeButton";
import { InstallButton } from "@/components/site/InstallButton";
import { ConnectionBanner } from "@/components/site/ConnectionBanner";
import { NotificationBell } from "@/components/site/NotificationBell";

const desktopLinks = [
  { to: "/home", label: "Home" },
  { to: "/explore", label: "Explore" },
  { to: "/movies", label: "Movies" },
  { to: "/series", label: "Series" },
  { to: "/trending", label: "Trending" },
  { to: "/my-list", label: "My List" },
] as const;

const moreLinks = [
  { to: "/genres", label: "Genres" },
  { to: "/new-releases", label: "New Releases" },
  { to: "/mood", label: "Pick by Mood" },
  { to: "/for-you", label: "For You" },
  { to: "/requests", label: "Requests" },
] as const;

const mobileLinks = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/explore", label: "Explore", icon: Compass },
  { to: "/search", label: "Search", icon: Search },
  { to: "/my-list", label: "My List", icon: List },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function Header() {
  const account = useAccount();
  return (
    <header className="lovan-festive-header sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b border-border bg-background/92 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-6 px-4 sm:px-6">
        <Link to="/" className="lovan-christmas-logo relative font-display text-lg font-semibold tracking-[0.22em] text-primary">
          <svg className="lovan-santa-hat" viewBox="0 0 64 48" aria-hidden="true" focusable="false">
            <path className="lovan-hat-body" d="M8 35C12 19 17 6 30 5c13-1 23 10 25 22l-9 1c-3-8-7-10-11-10 5 5 6 11 6 18Z" />
            <path className="lovan-hat-fold" d="M30 8c-6 8-8 16-8 25h-9C16 20 20 10 30 8Z" />
            <rect className="lovan-hat-fur" x="5" y="31" width="40" height="12" rx="6" />
            <circle className="lovan-hat-fur" cx="53" cy="29" r="8" />
          </svg>
          LOVAN
        </Link>

        <nav className="hidden min-w-0 flex-1 items-center gap-4 overflow-x-auto whitespace-nowrap rail-scroll xl:gap-5 lg:flex">
          {desktopLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              activeProps={{ className: "text-sm text-foreground" }}
            >
              {link.label}
            </Link>
          ))}
          <details className="relative shrink-0">
            <summary className="cursor-pointer list-none rounded-md px-2 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              More <span aria-hidden="true">⌄</span>
            </summary>
            <div className="absolute right-0 top-full z-50 mt-2 min-w-44 rounded-lg border border-border bg-surface p-1 shadow-xl">
              {moreLinks.map((link) => (
                <Link key={link.to} to={link.to} className="block rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                  {link.label}
                </Link>
              ))}
            </div>
          </details>
          {account.countryCode === "UG" ? <Link to="/translated" className="text-sm text-primary transition-colors hover:text-foreground">Translated</Link> : null}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          <InstallButton />
          <KidsModeButton />
          <a
            href="https://t.me/Ireallyreallylike"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden rounded-md border border-border px-3 py-2 text-sm text-foreground transition-colors hover:border-primary sm:inline-block"
          >
            Telegram
          </a>
          <Link
            to="/search"
            aria-label="Search"
            className="rounded-md border border-border p-2 text-muted-foreground transition-colors hover:text-foreground"
          >
            <Search className="size-4" strokeWidth={1.5} />
          </Link>
          <NotificationBell />
          {account.staff ? (
            <Link to="/admin" className="hidden rounded-md border border-border px-3 py-2 text-sm text-foreground transition-colors hover:border-primary sm:inline-block">
              Studio
            </Link>
          ) : null}
          {account.ready && !account.email ? (
            <Link to="/auth" className="rounded-md border border-border px-3 py-2 text-sm text-foreground transition-colors hover:border-primary">
              Sign in
            </Link>
          ) : null}
          <Link
            to="/profile"
            aria-label="Profile"
            className="rounded-md border border-border p-2 text-muted-foreground transition-colors hover:text-foreground"
          >
            <User className="size-4" strokeWidth={1.5} />
          </Link>
        </div>
      </div>
      <ConnectionBanner />
    </header>
  );
}

export function MobileNav() {
  const account = useAccount();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-lg items-center justify-between px-2 py-2">
        {mobileLinks.map((link) => (
          <li key={link.to}>
            <Link
              to={link.to}
              className="flex w-14 flex-col sm:w-16 items-center gap-1 py-1 text-[11px] text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <link.icon className="size-5" strokeWidth={1.5} />
              {link.label}
            </Link>
          </li>
        ))}
        {account.countryCode === "UG" ? (
          <li>
            <Link
              to="/translated"
              className="flex w-14 flex-col sm:w-16 items-center gap-1 py-1 text-[11px] text-muted-foreground"
              activeProps={{ className: "text-primary" }}
            >
              <Languages className="size-5" strokeWidth={1.5} />
              Translated
            </Link>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
