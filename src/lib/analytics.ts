type AnalyticsParams = Record<string, string | number | boolean | undefined>;
type Gtag = (...args: unknown[]) => void;
type ViewerType = "guest" | "registered";

declare global {
  interface Window {
    gtag?: Gtag;
    dataLayer?: IArguments[];
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const MEASUREMENT_ID = "G-T9RQGCN0MV";
const SCRIPT_ID = "lovan-google-analytics";
const VISITOR_KEY = "lovan-analytics-visitor-v1";
const VIEW_EVENTS = new Set(["video_start", "video_progress", "video_complete", "video_error"]);
let initialized = false;
let gtagBootstrapped = false;
let viewerType: ViewerType = "guest";
let analyticsDisabled = false;

export function setAnalyticsViewer(type: ViewerType, disabled = false): void {
  viewerType = type;
  analyticsDisabled = disabled;
}

/** A random first-party identifier; it is not linked to a name, email or account ID. */
function getVisitorId(): string | null {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = window.crypto.randomUUID();
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Initialize GA4. Router page views are sent explicitly to avoid duplicate views. */
export function initializeAnalytics(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined" || analyticsDisabled) return false;

  window[`ga-disable-${MEASUREMENT_ID}`] = false;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }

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
      initialized = false;
      gtagBootstrapped = false;
      script.remove();
    };
    document.head.appendChild(script);
  }
  return initialized;
}

/** Stop measurement when a staff session or a future opt-out disables analytics. */
export function disableAnalytics(): void {
  if (typeof window === "undefined") return;
  analyticsDisabled = true;
  window[`ga-disable-${MEASUREMENT_ID}`] = true;
  if (typeof window.gtag === "function") {
    window.gtag("consent", "update", { analytics_storage: "denied" });
  }
  initialized = false;
  gtagBootstrapped = false;
}

/** Send viewing events to both GA4 and LOVAN's private Studio reporting table. */
export function trackAnalyticsEvent(name: string, params: AnalyticsParams = {}): void {
  if (analyticsDisabled || typeof window === "undefined") return;
  const enriched = { ...params, viewer_type: viewerType };

  if (initialized && typeof window.gtag === "function") {
    window.gtag("event", name, enriched);
  }

  if (!VIEW_EVENTS.has(name)) return;
  const visitorId = getVisitorId();
  if (!visitorId) return;
  const payload = {
    visitor_id: visitorId,
    viewer_type: viewerType,
    event_name: name,
    title_id: typeof params["video_id"] === "string" ? params["video_id"] : null,
    title_name: typeof params["video_title"] === "string" ? params["video_title"] : "",
    content_type: params["content_type"] === "episode" ? "episode" : "movie",
    episode_label: typeof params["episode_label"] === "string" ? params["episode_label"] : null,
    percent_watched: typeof params["percent_watched"] === "number" ? params["percent_watched"] : null,
  };
  void window.fetch("/api/viewer-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => {
    // Analytics must never interrupt playback if the reporting endpoint is unavailable.
  });
}
