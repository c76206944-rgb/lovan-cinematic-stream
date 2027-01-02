import { describe, expect, it } from "vitest";
import { nextPosterSource, posterContentType, posterUrl } from "./poster-url";

describe("Poster recovery", () => {
  it("resolves both missing and private poster paths without storage-wide lookups", () => {
    for (const path of [null, "posters/cover.png", "b2/posters/cover.png", "r2/posters/cover.png"]) {
      expect(posterUrl(path, "title-1")).toBe("/api/share-poster/title-1");
    }
  });
  it("keeps external artwork and requests smaller TMDB posters", () => {
    expect(posterUrl("https://image.tmdb.org/t/p/original/cover.jpg", "1")).toBe("https://image.tmdb.org/t/p/w500/cover.jpg");
    expect(posterUrl("https://example.org/cover.jpg", "1")).toBe("https://example.org/cover.jpg");
  });
  it("recovers an expired direct link before falling back and never loops", () => {
    const recovery = "/api/share-poster/1";
    expect(nextPosterSource("https://expired.example/cover", recovery, "fallback")).toBe(recovery);
    expect(nextPosterSource(recovery, recovery, "fallback")).toBe("fallback");
    expect(nextPosterSource("fallback", recovery, "fallback")).toBe("fallback");
  });
  it("restores migrated JPEG, PNG and WebP posters labelled octet-stream", () => {
    expect(posterContentType(new Uint8Array([255, 216, 255]), "application/octet-stream")).toBe("image/jpeg");
    expect(posterContentType(new Uint8Array([137, 80, 78, 71]), "application/octet-stream")).toBe("image/png");
    expect(posterContentType(new TextEncoder().encode("RIFF0000WEBP"), "application/octet-stream")).toBe("image/webp");
    expect(posterContentType(new TextEncoder().encode("not an image"), "text/html")).toBeNull();
  });
});