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

/** Load Google Analytics only after a visitor explicitly allows measurement. */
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

  if (!document.getElementById(SCRIPT_ID)) {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    document.head.appendChild(script);
    window.gtag("js", new Date());
  }

  if (!initialized) {
    window.gtag("config", MEASUREMENT_ID, { send_page_view: false });
    initialized = true;
  }
  window.gtag("consent", "update", { analytics_storage: "granted" });
  return true;
}

/** Stop further measurement when the visitor withdraws analytics consent. */
export function disableAnalytics(): void {
  if (typeof window === "undefined") return;
  window[`ga-disable-${MEASUREMENT_ID}`] = true;
  if (typeof window.gtag === "function") {
    window.gtag("consent", "update", { analytics_storage: "denied" });
  }
  initialized = false;
}

/** Send a named event only after analytics consent has been granted. */
export function trackAnalyticsEvent(name: string, params: AnalyticsParams = {}): void {
  if (!initialized || getConsent()?.analytics !== true || typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}
