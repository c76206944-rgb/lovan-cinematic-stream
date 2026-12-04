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
 * Load GA4 only after the visitor has explicitly granted analytics consent.
 * Router page views are sent separately to avoid duplicate automatic views.
 */
export function initializeAnalytics(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }

  if (!gtagBootstrapped) {
    window.gtag("js", new Date());
    window.gtag("consent", "default", { analytics_storage: "denied" });
    window.gtag("config", MEASUREMENT_ID, {
      send_page_view: false,
      page_location: window.location.href,
    });
    // This function is called only after the stored consent is affirmative.
    window.gtag("consent", "update", { analytics_storage: "granted" });
    gtagBootstrapped = true;
  }

  window[`ga-disable-${MEASUREMENT_ID}`] = false;

  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    script.onerror = () => {
      initialized = false;
      gtagBootstrapped = false;
      script.remove();
    };
    document.head.appendChild(script);
  }

  initialized = true;
  return true;
}

/** Stop measurement immediately when consent is absent or withdrawn. */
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
  if (!initialized || typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}
