type AnalyticsParams = Record<string, string | number | boolean | undefined>;
type Gtag = (command: string, name: string, params?: AnalyticsParams | Date) => void;

declare global {
  interface Window {
    gtag?: Gtag;
  }
}

const MEASUREMENT_ID = "G-T9RQGCN0MV";
let initialized = false;

/** Initialize GA only after the account is known, so staff sessions send no analytics hits. */
export function initializeAnalytics(): boolean {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return false;
  if (!initialized) {
    window.gtag("config", MEASUREMENT_ID, { send_page_view: false });
    initialized = true;
  }
  return true;
}

/** Send a named event only after GA has been initialized for a non-staff visitor. */
export function trackAnalyticsEvent(name: string, params: AnalyticsParams = {}): void {
  if (!initialized || typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}
