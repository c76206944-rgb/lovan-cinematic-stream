import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { enterPlayback, popupBlocked, playbackActive, countAd, adsSeenThisVisit, resetAdCount, setStaffMode, loadConfiguredAds, loadMultitag, INPAGE_ZONE } from "./ads";

beforeEach(() => resetAdCount());
afterEach(() => { vi.unstubAllGlobals(); setStaffMode(false); resetAdCount(); });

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
  expect(frames[0]?.setAttribute).toHaveBeenCalledWith("sandbox", "allow-scripts");
  loadConfiguredAds();
  expect(adsSeenThisVisit()).toBe(1);
  const leave = enterPlayback();
  expect(frames).toHaveLength(0);
  loadConfiguredAds();
  expect(frames).toHaveLength(0);
  leave();
});
