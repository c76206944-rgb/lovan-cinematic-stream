import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { enterPlayback, popupBlocked, playbackActive, countAd, adsSeenThisVisit, resetAdCount, setStaffMode, loadConfiguredAds, loadMultitag, INPAGE_ZONE, resolveAdFrameUrl } from "./ads";

beforeEach(() => resetAdCount());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setStaffMode(false); resetAdCount(); });

it("refuses ad popups while a video player is open and allows them after it closes", () => {
  expect(popupBlocked(Date.now() + 10_000)).toBe(false);
  const leave = enterPlayback();
  expect(playbackActive()).toBe(true);
  expect(popupBlocked(Date.now() + 10_000)).toBe(true);
  leave();
  expect(popupBlocked(Date.now() + 10_000)).toBe(false);
});

it("reserves at most 15 ad placements per visit, then permits a fresh visit", () => {
  for (let i = 0; i < 15; i++) expect(countAd()).toBe(true);
  expect(adsSeenThisVisit()).toBe(15);
  expect(countAd()).toBe(false);
  resetAdCount();
  expect(countAd()).toBe(true);
});

it("does not consume or allow ads during preparation, buffering or paused playback", () => {
  const leave = enterPlayback();
  expect(countAd()).toBe(false);
  expect(adsSeenThisVisit()).toBe(0);
  leave();
  leave();
  expect(playbackActive()).toBe(false);
  expect(countAd()).toBe(true);
});

it("keeps staff exempt from ad placements", () => {
  setStaffMode(true);
  expect(countAd()).toBe(false);
  expect(adsSeenThisVisit()).toBe(0);
});

it("isolates in-page ads and destroys their execution context on entering playback", () => {
  vi.stubGlobal("location", { origin: "https://lovan.site", pathname: "/" });
  vi.stubEnv("VITE_LOVAN_AD_FRAME_URL", "https://ads.example.com/ads-frame.html");
  const frames: Array<{ dataset: Record<string, string>; style: { cssText: string }; setAttribute: ReturnType<typeof vi.fn>; remove: () => void }> = [];
  const host = { appendChild: (frame: typeof frames[number]) => frames.push(frame) };
  const createElement = vi.fn(() => {
    const frame = { dataset: {}, style: { cssText: "" }, setAttribute: vi.fn(), remove: () => { frames.splice(frames.indexOf(frame), 1); } };
    return frame;
  });
  vi.stubGlobal("document", {
    createElement,
    querySelector: (selector: string) => selector.includes("ad-host") ? host : frames.find(f => f.dataset["lovanZone"] === INPAGE_ZONE),
    querySelectorAll: () => [...frames],
  });
  loadMultitag();
  expect(createElement).not.toHaveBeenCalled();
  loadConfiguredAds();
  expect(createElement).toHaveBeenCalledWith("iframe");
  expect(frames).toHaveLength(1);
  expect(frames[0]?.setAttribute).toHaveBeenCalledWith("sandbox", "allow-scripts allow-same-origin");
  loadConfiguredAds();
  expect(adsSeenThisVisit()).toBe(1);
  const leave = enterPlayback();
  expect(frames).toHaveLength(0);
  loadConfiguredAds();
  expect(frames).toHaveLength(0);
  leave();
});

it("refuses missing, insecure, same-origin and credential-bearing ad hosting", () => {
  const origin = "https://lovan.site";
  for (const url of [undefined, "data:text/html,ads", "http://ads.example.com/ads-frame.html", "https://lovan.site/ads-frame.html", "https://user:password@ads.example.com/ads-frame.html", "https://ads.example.com/"]) {
    expect(resolveAdFrameUrl(url, origin)).toBeNull();
  }
  expect(resolveAdFrameUrl("https://ads.example.com/ads-frame.html?unexpected=1#hash", origin)).toBe("https://ads.example.com/ads-frame.html");
});

it("does not consume placements or execute unsafe ads before separate hosting is configured", () => {
  vi.stubGlobal("location", { origin: "https://lovan.site", pathname: "/" });
  vi.stubEnv("VITE_LOVAN_AD_FRAME_URL", "https://lovan.site/ads-frame.html");
  const createElement = vi.fn();
  vi.stubGlobal("document", { createElement, querySelectorAll: () => [] });
  loadConfiguredAds();
  expect(createElement).not.toHaveBeenCalled();
  expect(adsSeenThisVisit()).toBe(0);
});

it("keeps the current isolated placement when the fifteenth request reaches the cap", () => {
  vi.stubGlobal("location", { origin: "https://lovan.site", pathname: "/" });
  vi.stubEnv("VITE_LOVAN_AD_FRAME_URL", "https://ads.example.com/ads-frame.html");
  const frames: Array<{ dataset: Record<string, string>; style: { cssText: string }; setAttribute: ReturnType<typeof vi.fn>; remove: () => void }> = [];
  const host = { appendChild: (frame: typeof frames[number]) => frames.push(frame) };
  vi.stubGlobal("document", {
    createElement: () => {
      const frame = { dataset: {}, style: { cssText: "" }, setAttribute: vi.fn(), remove: () => { frames.splice(frames.indexOf(frame), 1); } };
      return frame;
    },
    querySelector: (selector: string) => selector.includes("ad-host") ? host : frames.find(f => f.dataset["lovanZone"] === INPAGE_ZONE),
    querySelectorAll: () => [...frames],
  });

  loadConfiguredAds();
  expect(frames).toHaveLength(1);
  for (let i = 1; i < 15; i++) expect(countAd()).toBe(true);
  expect(adsSeenThisVisit()).toBe(15);
  loadConfiguredAds();
  expect(frames).toHaveLength(1);
  expect(adsSeenThisVisit()).toBe(15);
});

it("keeps the 15-placement allowance working when browser storage fails", () => {
  vi.stubGlobal("sessionStorage", {
    getItem: () => { throw new Error("Storage blocked"); },
    setItem: () => { throw new Error("Storage blocked"); },
    removeItem: () => { throw new Error("Storage blocked"); },
  });
  resetAdCount();
  for (let i = 0; i < 15; i++) expect(countAd()).toBe(true);
  expect(adsSeenThisVisit()).toBe(15);
  expect(countAd()).toBe(false);
  expect(adsSeenThisVisit()).toBe(15);
});
