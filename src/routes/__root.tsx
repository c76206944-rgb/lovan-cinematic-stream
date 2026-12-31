import type { ErrorComponentProps } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { ChristmasEffects } from "@/components/site/ChristmasEffects";
import { BrandLoader } from "@/components/site/BrandLoader";
import { BrandIntro } from "@/components/site/BrandIntro";
import { Header, MobileNav } from "@/components/site/Header";
import { AdSlot } from "@/components/site/AdSlot";
import { Footer } from "@/components/site/Footer";
import { UploadDock } from "@/components/site/UploadDock";
import { AnnouncementBar } from "@/components/site/AnnouncementBar";
import { Toaster } from "@/components/ui/sonner";
import { setStaffMode, onAdStateChange, clearAdsForAuth, adsAllowed, loadConfiguredAds, initializeAdProtection, getConsent } from "@/lib/ads";
import { useRouterState } from "@tanstack/react-router";
import { AccountProvider, useAccount } from "@/lib/use-account";
import { registerOfflineApp } from "@/lib/offline-registration";
import { initializeAnalytics, disableAnalytics, trackAnalyticsEvent, setAnalyticsViewer } from "@/lib/analytics";


function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#1a1714" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "LOVAN" },
      { name: "monetag", content: "a95ef0e7701024c1837fd90d8aaf8313" },
      { name: "google-site-verification", content: "HN1-qRcxSSOdGtE2W7QlZThIS96oHOVXgLt1KasLGwo" },
      { name: "2aa7f7c1a2e585924fa6148eafcfa4eb018e1342", content: "2aa7f7c1a2e585924fa6148eafcfa4eb018e1342" },
      { title: "LOVAN" },
      {
        name: "description",
        content: "LOVAN is a streaming service for films, series, documentaries and short films.",
      },
      { name: "author", content: "LOVAN Studio" },
      { name: "creator", content: "LOVAN Studio" },
      { name: "publisher", content: "LOVAN Studio" },
      { name: "application-name", content: "LOVAN" },
      { property: "og:site_name", content: "LOVAN" },
      { property: "og:locale", content: "en_US" },
      { property: "og:title", content: "LOVAN" },
      {
        property: "og:description",
        content: "LOVAN is a streaming service for films, series, documentaries and short films.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://lovan.site/" },
      { property: "og:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "LOVAN" },
      { name: "twitter:image", content: "https://lovan.site/og-lovan.jpg?v=2" },
      {
        name: "twitter:description",
        content: "LOVAN is a streaming service for films, series, documentaries and short films.",
      },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebSite",
              "@id": "https://lovan.site/#website",
              name: "LOVAN",
              alternateName: "LOVAN Streaming",
              url: "https://lovan.site/",
              publisher: { "@id": "https://lovan.site/#organization" },
              potentialAction: {
                "@type": "SearchAction",
                target: "https://lovan.site/search?q={search_term_string}",
                "query-input": "required name=search_term_string",
              },
            },
            {
              "@type": "Organization",
              "@id": "https://lovan.site/#organization",
              name: "LOVAN",
              url: "https://lovan.site/",
              logo: {
                "@type": "ImageObject",
                url: "https://lovan.site/icon-512.png",
                width: 512,
                height: 512,
              },
              image: "https://lovan.site/og-lovan.jpg?v=2",
              alternateName: "LOVAN Studio",
              description: "LOVAN is a free film and series streaming platform created and run by LOVAN Studio in Uganda.",
              foundingLocation: { "@type": "Place", name: "Uganda" },
              sameAs: ["https://t.me/Ireallyreallylike"],
            },
          ],
        }),
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap",
      },
      { rel: "icon", type: "image/png", href: "/favicon.png?v=4" },
      { rel: "shortcut icon", type: "image/png", href: "/favicon.png?v=4" },
      { rel: "apple-touch-icon", href: "/icon-192.png?v=4" },
      { rel: "manifest", href: "/manifest.webmanifest?v=4" },

      { rel: "apple-touch-icon", href: "/icon-512.png" },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function AppFrame() {
  const account = useAccount();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  // TV browsers often expose the remote as arrow-key events rather than a pointer.
  // Provide spatial focus navigation without interfering with text fields or sliders.
  useEffect(() => {
    const selector = 'a[href], button:not(:disabled), [role="button"]:not([aria-disabled="true"]), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
    const isVisible = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && el.getAttribute("aria-hidden") !== "true";
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.matches("input, textarea, select, [contenteditable='true'], input[type='range']") || active.closest("[data-tv-nav='off']"))) return;
      const items = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(isVisible);
      if (!items.length) return;
      const direction = event.key;
      const current = active && items.includes(active) ? active : null;
      if (!current) {
        event.preventDefault();
        items[0]?.focus({ preventScroll: true });
        items[0]?.scrollIntoView({ block: "nearest", inline: "nearest" });
        return;
      }
      const a = current.getBoundingClientRect();
      const ax = a.left + a.width / 2;
      const ay = a.top + a.height / 2;
      let best: HTMLElement | null = null;
      let bestScore = Infinity;
      for (const candidate of items) {
        if (candidate === current) continue;
        const r = candidate.getBoundingClientRect();
        const dx = r.left + r.width / 2 - ax;
        const dy = r.top + r.height / 2 - ay;
        const primary = direction === "ArrowRight" ? dx : direction === "ArrowLeft" ? -dx : direction === "ArrowDown" ? dy : -dy;
        if (primary <= 2) continue;
        const secondary = direction === "ArrowRight" || direction === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.2;
        if (score < bestScore) { best = candidate; bestScore = score; }
      }
      if (best) {
        event.preventDefault();
        best.focus({ preventScroll: true });
        best.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    // Every ordinary visitor is measured automatically; no consent prompt.
    // Staff sessions never send analytics events.
    const syncAnalytics = () => {
      if (!account.ready || account.staff || getConsent()?.analytics === false) {
        setAnalyticsViewer(account.userId ? "registered" : "guest", true);
        disableAnalytics();
        return;
      }
      setAnalyticsViewer(account.userId ? "registered" : "guest");
      if (!initializeAnalytics()) return;
      trackAnalyticsEvent("page_view", {
        page_path: pathname,
        page_location: window.location.href,
        page_title: document.title,
      });
    };
    syncAnalytics();
    return onAdStateChange(syncAnalytics);
  }, [account.ready, account.staff, pathname]);

  useEffect(() => {
    if (!account.ready) return;
    setStaffMode(account.staff);
  }, [account.ready, account.staff]);

  useEffect(() => {
    void registerOfflineApp().catch(() => {});
  }, []);

  useEffect(() => {
    // Load configured Monetag zones for eligible viewers. The ad module checks
    // consent, staff/kids mode, visit cap, search/auth pages and active playback.
    const syncAds = () => {
      initializeAdProtection();
      if (account.ready && !account.staff && adsAllowed()) loadConfiguredAds();
    };
    syncAds();
    return onAdStateChange(syncAds);
  }, [account.ready, account.staff, pathname]);

  useEffect(() => {
    // Keep sign-in pages free of any previously injected advertising scripts.
    if (pathname.startsWith("/auth")) clearAdsForAuth();
  }, [pathname]);

  return (
    <div className={`flex min-h-dvh flex-col overflow-x-clip ${pathname === "/" || pathname === "/home" ? "lovan-christmas-home" : ""}`}>
      {!account.ready ? <BrandLoader /> : <BrandIntro />}
      {pathname === "/" || pathname === "/home" ? <ChristmasEffects /> : null}
      <Header />
      {pathname.startsWith("/admin") || pathname.startsWith("/auth") ? null : <AnnouncementBar />}
      {pathname.startsWith("/admin") || pathname.startsWith("/auth") ? null : <AdSlot placement="banner" />}
      <main className="flex-1">
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
      </main>
      <Footer />
      <MobileNav />
      <UploadDock />
      <Toaster position="top-center" />
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AccountProvider>
        <AppFrame />
      </AccountProvider>
    </QueryClientProvider>
  );
}

