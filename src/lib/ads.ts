/**
 * Ad configuration, viewer consent, the per person daily cap and diagnostics.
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
  document.querySelectorAll("script[data-lovan-zone]").forEach((s) => s.remove());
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
/* Daily cap                                                           */
/* ------------------------------------------------------------------ */

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

type Counter = { day: string; count: number };

function read(): Counter {
  if (typeof localStorage === "undefined") return { day: today(), count: 0 };
  try {
    const raw = localStorage.getItem(COUNT_KEY);
    if (!raw) return { day: today(), count: 0 };
    const parsed = JSON.parse(raw) as Counter;
    if (parsed.day !== today()) return { day: today(), count: 0 };
    return { day: parsed.day, count: Number(parsed.count) || 0 };
  } catch {
    return { day: today(), count: 0 };
  }
}

function write(c: Counter) {
  try {
    localStorage.setItem(COUNT_KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable */
  }
}

/** How many adverts this viewer has already seen today. */
export function adsSeenToday(): number {
  return read().count;
}

/** Reset this device's daily count. Used by the studio diagnostics panel. */
export function resetAdCount(): void {
  write({ day: today(), count: 0 });
  listeners.forEach((fn) => fn());
}

/** Force this device to the daily cap, for testing from the studio. */
export function fillAdCount(): void {
  write({ day: today(), count: DAILY_AD_LIMIT });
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

/** True when adverts may run right now: eligible visitor, allowed by saved consent, and not on a restricted page. */
/** Search is an ad-free activity, including when the global tag was loaded earlier. */
export function onSearchPage(): boolean {
  return typeof location !== "undefined" &&
    (location.pathname === "/search" || location.pathname.startsWith("/search/"));
}

/** True while playback or search is active; no ad formats should be triggered. */
export function adsAllowed(): boolean {
  if (isStaffMode()) return false;
  if (isKidsMode()) return false;
  if (onAuthPage() || onSearchPage() || playbackActive()) return false;

  // Preserve the existing first-visit behavior when no choice has been saved,
  // but always honor an explicit refusal or withdrawal of advertising consent.
  const consent = getConsent();
  if (consent && !consent.ads) return false;

  return true;
}

/** Count one shown advert. Returns false when the viewer is already at the cap. */
export function countAd(): boolean {
  const c = read();
  if (c.count >= DAILY_AD_LIMIT) return false;
  write({ day: c.day, count: c.count + 1 });
  listeners.forEach((fn) => fn());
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

function injectOnce(src: string, zone: string): void {
  const existing = document.querySelector(`script[data-lovan-zone="${zone}"]`);
  if (existing) return;
  const s = document.createElement("script");
  s.src = src;
  s.async = true;
  s.dataset["zone"] = zone;
  s.dataset["lovanZone"] = zone;
  s.setAttribute("data-cfasync", "false");
  s.addEventListener("load", () => logAdEvent(zone, "loaded", "Tag loaded"));
  s.addEventListener("error", () => logAdEvent(zone, "blocked", "Tag could not load, likely blocked"));
  document.head.appendChild(s);
}

/**
 * Load the site wide Monetag tags once per page load, and only when adverts
 * are allowed. These tags handle the page level formats themselves, so they
 * must never be injected a second time inside the page.
 */
export function loadMultitag(): void {
  if (multitagLoaded) return;
  if (typeof document === "undefined") return;
  if (!adsAllowed()) return;
  multitagLoaded = true;

  // Restore Monetag MultiTag so Monetag can serve its configured formats
  // (popunder, vignette and in-page push). The push-notification zone remains
  // configured in /sw.js. Keep the player shield as a playback safeguard.
  injectOnce(AD_TAG_SRC, MULTITAG_ZONE);
  countAd();
}

/** Which of the configured zones have a tag present on the page right now. */
export function loadedZones(): string[] {
  if (typeof document === "undefined") return [];
  return ZONES.filter((z) => document.querySelector(`script[data-lovan-zone="${z.id}"]`)).map((z) => z.id);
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
  listeners.forEach((fn) => fn());
  let done = false;
  return () => {
    if (done) return;
    done = true;
    playersOpen = Math.max(0, playersOpen - 1);
    listeners.forEach((fn) => fn());
  };
}

/** Decide whether a popup may open given the current time and player state. */
export function popupBlocked(now: number): boolean {
  return onSearchPage() || playbackActive() || now - lastShieldedTap < 1500;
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
  const note = (e: Event) => {
    const t = e.target as Element | null;
    if (t && typeof t.closest === "function" && t.closest("[data-no-ads]")) lastShieldedTap = Date.now();
  };
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "pointerup", "mouseup", "touchend"]) {
    window.addEventListener(type, note, { capture: true, passive: true });
  }
  const realOpen = window.open.bind(window);
  window.open = ((...args: Parameters<typeof window.open>) => {
    if (popupBlocked(Date.now())) {
      logAdEvent(MULTITAG_ZONE, "blocked", "Popup refused during playback");
      return null;
    }
    return realOpen(...args);
  }) as typeof window.open;
}

installPlayerShield();
