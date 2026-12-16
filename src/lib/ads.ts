/**
 * Ad configuration, viewer consent, the per-app-visit cap and diagnostics.
 *
 * Rules enforced here:
 * - Advertising loads automatically for eligible visitors.
 * - Studio staff never see adverts.
 * - Monetag controls ad frequency and delivery for eligible visitors.
 * - Ad code is injected once per page load, never twice.
 */
import { isKidsMode } from "./kids-mode";

export const DAILY_AD_LIMIT = 15;

/** Monetag MultiTag zone (popunder, vignette, in page push). */
export const MULTITAG_ZONE = "286079";
/** Monetag zone used inside the on page advertisement boxes. */
export const BANNER_ZONE = "286079";
/** Monetag tag host. */
export const AD_TAG_SRC = "https://quge5.com/88/tag.min.js";
/** Extra Monetag In-Page Push zone ("Optimistic tag"). */
export const INPAGE_ZONE = "11885055";
export const INPAGE_TAG_SRC = "https://nap5k.com/tag.min.js";
/** Monetag push notification zone, served through the background helper. */
export const PUSH_ZONE = "11883577";

export const ZONES = [
  { id: MULTITAG_ZONE, label: "MultiTag", kind: "Popunder, vignette, in page push" },
  { id: INPAGE_ZONE, label: "Optimistic tag", kind: "In-Page Push" },
  { id: PUSH_ZONE, label: "Push notifications", kind: "Background helper" },
] as const;

const COUNT_KEY = "lovan-ad-count";
const CONSENT_KEY = "lovan-ad-consent";

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

export type Consent = { ads: boolean; push: boolean; analytics: boolean; at: string };

export function getConsent(): Consent | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Consent;
    return { ads: Boolean(parsed.ads), push: Boolean(parsed.push), analytics: Boolean(parsed.analytics), at: String(parsed.at ?? "") };
  } catch {
    return null;
  }
}

export function setConsent(next: { ads: boolean; push: boolean; analytics?: boolean }): Consent {
  const value: Consent = { ads: next.ads, push: next.push, analytics: Boolean(next.analytics), at: new Date().toISOString() };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
  if (!value.ads) {
    removeAdScripts();
    if (multitagLoaded && typeof location !== "undefined") location.reload();
  }
  listeners.forEach((fn) => fn());
  return value;
}

export function openConsentSettings(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("lovan:open-consent-settings"));
}

export function clearConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* storage unavailable */
  }
  removeAdScripts();
  if (multitagLoaded && typeof location !== "undefined") location.reload();
  listeners.forEach((fn) => fn());
}

const listeners = new Set<() => void>();

/** Listen for consent or staff changes. */
export function onAdStateChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ------------------------------------------------------------------ */
/* Staff exemption                                                     */
/* ------------------------------------------------------------------ */

let staffMode = false;
const STAFF_DEVICE_KEY = "lovan-staff-device";

/** True when this device has ever been signed in as studio staff. */
function staffDevice(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(STAFF_DEVICE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remove every injected advert tag from the page. */
function removeAdScripts(): void {
  if (typeof document === "undefined") return;
  document.querySelectorAll('iframe[data-lovan-zone], script[data-lovan-zone], script[src*="quge5.com"], script[src*="nap5k.com"]').forEach((s) => s.remove());
}

/** Studio staff never see adverts. Called once the account is known. */
export function setStaffMode(value: boolean): void {
  if (value) {
    try {
      localStorage.setItem(STAFF_DEVICE_KEY, "1");
    } catch {
      /* storage unavailable */
    }
  }
  if (staffMode === value) return;
  staffMode = value;
  if (value) {
    removeAdScripts();
    // Advert tags that already ran keep click handlers in memory; a reload clears them.
    if (multitagLoaded && typeof location !== "undefined") location.reload();
  }
  listeners.forEach((fn) => fn());
}

export function isStaffMode(): boolean {
  return staffMode || staffDevice();
}

/* ------------------------------------------------------------------ */
/* Per-visit cap                                                       */
/* ------------------------------------------------------------------ */

type Counter = { count: number };
let memoryCount = 0;

function read(): Counter {
  if (typeof sessionStorage === "undefined") return { count: memoryCount };
  try {
    const raw = sessionStorage.getItem(COUNT_KEY);
    if (!raw) return { count: memoryCount };
    const parsed = JSON.parse(raw) as Counter;
    return { count: Math.max(0, Number(parsed.count) || 0) };
  } catch {
    return { count: memoryCount };
  }
}

function write(c: Counter) {
  memoryCount = c.count;
  try {
    sessionStorage.setItem(COUNT_KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable */
  }
}

/** How many advert opportunities this viewer has used in this app visit. */
export function adsSeenThisVisit(): number {
  return read().count;
}

/** Reset this visit's count. Used by the studio diagnostics panel. */
export function resetAdCount(): void {
  write({ count: 0 });
  listeners.forEach((fn) => fn());
}

/** Force this visit to the cap, for testing from the studio. */
export function fillAdCount(): void {
  write({ count: DAILY_AD_LIMIT });
  disableMultitag();
  listeners.forEach((fn) => fn());
}

/** True on the sign-in page, where adverts never run. */
export function onAuthPage(): boolean {
  return typeof location !== "undefined" && location.pathname.startsWith("/auth");
}

/**
 * Called whenever the sign-in page opens. Removes advert tags, and reloads once
 * if tags already ran, because their click handlers stay in memory otherwise.
 */
export function clearAdsForAuth(): void {
  removeAdScripts();
  if (multitagLoaded && typeof location !== "undefined") location.reload();
}

/** Kids mode never shows adverts. Removes tags and reloads once if tags already ran. */
export function clearAdsForKids(): void {
  removeAdScripts();
  if (multitagLoaded && typeof location !== "undefined") location.reload();
  listeners.forEach((fn) => fn());
}

/** True when adverts may run right now: eligible visitor, under this visit's cap, allowed by consent, and not on a restricted page. */
/** Search is an ad-free activity, including when the global tag was loaded earlier. */
export function onSearchPage(): boolean {
  return typeof location !== "undefined" &&
    (location.pathname === "/search" || location.pathname.startsWith("/search/"));
}

/** True while playback or search is active; no ad formats should be triggered. */
export function adsAllowed(): boolean {
  if (isStaffMode()) return false;
  if (adsSeenThisVisit() >= DAILY_AD_LIMIT) { disableMultitag(); return false; }
  if (isKidsMode()) return false;
  if (onAuthPage() || onSearchPage() || playbackActive()) return false;

  // Preserve the existing first-visit behavior when no choice has been saved,
  // but always honor an explicit refusal or withdrawal of advertising consent.
  const consent = getConsent();
  if (consent && !consent.ads) return false;

  return true;
}

/** Count one eligible advert opportunity. Returns false when the viewer is already at this visit's cap. */
export function countAd(): boolean {
  if (!adsAllowed()) return false;
  const c = read();
  if (c.count >= DAILY_AD_LIMIT) return false;
  write({ count: c.count + 1 });
  return true;
}

/* ------------------------------------------------------------------ */
/* Delivery log                                                        */
/* ------------------------------------------------------------------ */

export type AdEvent = { at: string; zone: string; status: "loaded" | "failed" | "blocked"; note: string };

const events: AdEvent[] = [];

export function logAdEvent(zone: string, status: AdEvent["status"], note: string): void {
  events.unshift({ at: new Date().toISOString(), zone, status, note });
  if (events.length > 30) events.length = 30;
  listeners.forEach((fn) => fn());
}

export function adEvents(): AdEvent[] {
  return events.slice();
}

/* ------------------------------------------------------------------ */
/* Script loading                                                      */
/* ------------------------------------------------------------------ */

let multitagLoaded = false;

export function multitagIsLoaded(): boolean {
  return multitagLoaded;
}

/** Storage-capable ad execution must live on a different origin from LOVAN. */
export function resolveAdFrameUrl(raw: string | undefined, appOrigin: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.origin === appOrigin || url.username || url.password) return null;
    if (url.pathname !== "/ads-frame.html") return null;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return null; }
}

/** Inject a Monetag tag once per page, only for eligible viewers. */
function injectZone(zone: string): void {
  if (typeof document === "undefined" || playbackActive() || !adsAllowed()) return;
  const frameUrl = resolveAdFrameUrl(import.meta.env["VITE_LOVAN_AD_FRAME_URL"], location.origin);
  if (!frameUrl) {
    if (!events.some(e => e.zone === zone && e.status === "failed" && e.note.startsWith("Separate"))) {
      logAdEvent(zone, "failed", "Separate HTTPS ad-frame hosting is not configured; unsafe ad execution was refused.");
    }
    return;
  }
  if (document.querySelector(`iframe[data-lovan-zone="${zone}"]`)) return;
  const host = document.querySelector('[data-lovan-ad-host="true"]');
  if (!host || !countAd()) return;
  const frame = document.createElement("iframe");
  frame.title = "Advertisement";
  // Cross-origin storage is available, but parent access, popups and navigation are not.
  // Never grant these capabilities to a same-origin frame.
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.dataset["lovanZone"] = zone;
  frame.style.cssText = "width:100%;height:140px;border:0;display:block";
  const url = new URL(frameUrl);
  url.searchParams.set("parent", location.origin);
  frame.src = url.href;
  frame.onerror = () => logAdEvent(zone, "failed", "Isolated advertisement document could not load.");
  host.appendChild(frame);
}

/** MultiTag includes popunder/vignette/in-page formats; popup shielding remains active. */
export function loadMultitag(): void {
  // TEMPORARY: restore Monetag MultiTag on eligible public pages as requested.
  // Keep the existing eligibility checks and popup shield in place.
  if (typeof document === "undefined" || multitagLoaded || !adsAllowed()) return;
  if (!countAd()) return;
  if (document.querySelector('script[src*="quge5.com/88/tag.min.js"]')) {
    multitagLoaded = true;
    return;
  }
  const script = document.createElement("script");
  script.src = AD_TAG_SRC;
  script.async = true;
  script.dataset.zone = MULTITAG_ZONE;
  script.setAttribute("data-cfasync", "false");
  script.dataset.lovanZone = MULTITAG_ZONE;
  script.onerror = () => {
    multitagLoaded = false;
    logAdEvent(MULTITAG_ZONE, "failed", "Monetag MultiTag script failed to load.");
  };
  document.head.appendChild(script);
  multitagLoaded = true;
}

/** Load the separate In-Page Push zone. */
export function loadInpage(): void {
  if (!adsAllowed()) return;
  injectZone(INPAGE_ZONE);
}

/** Load all configured Monetag formats for eligible visitors. */
export function loadConfiguredAds(): void {
  if (!adsAllowed()) return;
  loadMultitag();
  loadInpage();
}

/** Remove Monetag tags when the viewer reaches the visit cap or opts out. */
export function disableMultitag(): void {
  removeAdScripts();
  multitagLoaded = false;
}

/** Which of the configured zones have a tag present on the page right now. */
export function loadedZones(): string[] {
  if (typeof document === "undefined") return [];
  return ZONES.filter((z) => document.querySelector(`iframe[data-lovan-zone="${z.id}"]`)).map((z) => z.id);
}

/* ------------------------------------------------------------------ */
/* Player shield                                                       */
/* ------------------------------------------------------------------ */

let playersOpen = 0;
let lastShieldedTap = 0;

/** True while a video player is on screen; adverts never open then. */
export function playbackActive(): boolean {
  return playersOpen > 0;
}

/** Call when a player mounts; returns the cleanup to call on unmount. */
export function enterPlayback(): () => void {
  playersOpen += 1;
  // Strip already-injected Monetag tags before the player can receive its first tap.
  disableMultitag();
  listeners.forEach((fn) => fn());
  let done = false;
  return () => {
    if (done) return;
    done = true;
    playersOpen = Math.max(0, playersOpen - 1);
    listeners.forEach((fn) => fn());
    if (playersOpen === 0 && adsAllowed()) loadConfiguredAds();
  };
}

/** Decide whether a popup may open given the current time and player state. */
export function popupBlocked(now: number): boolean {
  return onSearchPage() || playbackActive() || adsSeenThisVisit() >= DAILY_AD_LIMIT || now - lastShieldedTap < 1500;
}

/**
 * Installed before any advert tag runs. Taps inside the player are noted at
 * the earliest point, and advert popups or redirects that try to open while a
 * player is on screen (or right after a player tap) are refused.
 */
function installPlayerShield(): void {
  if (typeof window === "undefined") return;
  const w = window as Window & { __lovanShield?: boolean };
  if (w.__lovanShield) return;
  w.__lovanShield = true;
  window.addEventListener("message", (event: MessageEvent) => {
    const frameUrl = resolveAdFrameUrl(import.meta.env["VITE_LOVAN_AD_FRAME_URL"], location.origin);
    if (!frameUrl || event.origin !== new URL(frameUrl).origin) return;
    const frame = document.querySelector<HTMLIFrameElement>(`iframe[data-lovan-zone="${INPAGE_ZONE}"]`);
    if (!frame || event.source !== frame.contentWindow) return;
    const data: unknown = event.data;
    if (!data || typeof data !== "object" || !("type" in data) || data.type !== "lovan:ad-frame" || !("status" in data)) return;
    if (data.status === "tag-loaded") logAdEvent(INPAGE_ZONE, "loaded", "Ad tag downloaded; creative delivery and impressions are not verified.");
    if (data.status === "failed") {
      frame.remove();
      logAdEvent(INPAGE_ZONE, "failed", "Ad frame storage or provider script was blocked; playback protection remains enabled.");
    }
  });
  window.addEventListener("pagehide", () => {
    // A return visit has a fresh allowance, including back/forward restoration.
    memoryCount = 0;
    removeAdScripts();
    try { sessionStorage.removeItem(COUNT_KEY); } catch { /* storage unavailable */ }
  });
  const protectedSelector = '[data-no-ads="true"], video, .lovan-video, #player';
  const isProtected = (target: EventTarget | null): boolean => {
    const element = target as Element | null;
    return Boolean(element && typeof element.closest === "function" && element.closest(protectedSelector));
  };
  const note = (e: Event) => { if (isProtected(e.target)) lastShieldedTap = Date.now(); };
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "pointerup", "mouseup", "touchend"]) {
    window.addEventListener(type, note, { capture: true, passive: true });
  }
  // Do not block ordinary links, forms or player events. Third-party ad
  // execution is isolated instead of racing its capture-phase handlers.
  const realOpen = window.open.bind(window);
  window.open = ((...args: Parameters<typeof window.open>) => {
    if (popupBlocked(Date.now())) {
      logAdEvent(MULTITAG_ZONE, "blocked", "Popup refused during playback or immediately after a player tap.");
      return null;
    }
    return realOpen(...args);
  }) as typeof window.open;
}

export function initializeAdProtection(): void {
  installPlayerShield();
}
