import { getConsent } from "./ads";

type AnalyticsParams = Record<string, string | number | boolean | undefined>;
type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    gtag?: Gtag;
    dataLayer?: IArguments[];
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const MEASUREMENT_ID = "G-T9RQGCN0MV";
const SCRIPT_ID = "lovan-google-analytics";
let initialized = false;
let gtagBootstrapped = false;

/**
 * Initialize GA4 once analytics consent has been granted. Page views are sent
 * by the router integration, so automatic page views stay disabled to avoid doubles.
 */
export function initializeAnalytics(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (getConsent()?.analytics !== true) return false;

  window[`ga-disable-${MEASUREMENT_ID}`] = false;
  window.dataLayer = window.dataLayer || [];

  if (typeof window.gtag !== "function") {
    window.gtag = function (...args: unknown[]) {
      window.dataLayer!.push(args as unknown as IArguments);
    };
  }

  // Bootstrap gtag even if the script tag was already added by another render.
  if (!gtagBootstrapped) {
    window.gtag("js", new Date());
    window.gtag("consent", "update", { analytics_storage: "granted" });
    window.gtag("config", MEASUREMENT_ID, {
      send_page_view: false,
      page_location: window.location.href,
    });
    gtagBootstrapped = true;
    initialized = true;
  }

  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    script.onerror = () => {
      // Allow a later route change to retry if the request was temporarily blocked.
      initialized = false;
      gtagBootstrapped = false;
      script.remove();
    };
    document.head.appendChild(script);
  }

  return initialized;
}

/** Stop further measurement when the visitor withdraws analytics consent. */
export function disableAnalytics(): void {
  if (typeof window === "undefined") return;
  window[`ga-disable-${MEASUREMENT_ID}`] = true;
  if (typeof window.gtag === "function") {
    window.gtag("consent", "update", { analytics_storage: "denied" });
  }
  initialized = false;
  gtagBootstrapped = false;
}

/** Send a named event only after analytics has been initialized. */
export function trackAnalyticsEvent(name: string, params: AnalyticsParams = {}): void {
  if (!initialized || getConsent()?.analytics !== true || typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}
