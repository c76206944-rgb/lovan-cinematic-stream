import { expect, it } from "vitest";
import { externalStreamSources, EXTERNAL_PLAYER_SANDBOX } from "./external-stream";

const movie = { tmdbId: null, imdbId: null, isTv: false, season: 1, episode: 1 };
it("never sends an IMDb identifier to the TMDB-only alternate player", () => {
  expect(externalStreamSources({ ...movie, imdbId: "tt1234567" })).toEqual(["https://vidsrc.to/embed/movie/tt1234567"]);
});
it("rejects invalid identifiers instead of constructing broken player URLs", () => {
  expect(externalStreamSources({ ...movie, tmdbId: "Dune 3", imdbId: "invalid" })).toEqual([]);
  expect(externalStreamSources({ ...movie, tmdbId: 0 })).toEqual([]);
});
it("uses the same exact title and episode on both providers", () => {
  const sources = externalStreamSources({ ...movie, tmdbId: 123, isTv: true, season: 2, episode: 4 });
  expect(sources[0]).toBe("https://vidsrc.to/embed/tv/123/2/4");
  expect(sources[1]).toContain("/tv/123/2/4?");
});
it("allows media and orientation but never popups or top-page navigation", () => {
  const permissions = EXTERNAL_PLAYER_SANDBOX.split(" ");
  expect(permissions).toContain("allow-presentation");
  expect(permissions).toContain("allow-orientation-lock");
  expect(permissions).toContain("allow-storage-access-by-user-activation");
  expect(permissions.some((permission) => /popups|top-navigation/.test(permission))).toBe(false);
});