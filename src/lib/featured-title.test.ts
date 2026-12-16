import { describe, expect, it } from "vitest";
import type { Title } from "@/data/titles";
import { selectFeaturedTitle } from "./featured-title";

const title = (id: string, hasVideo: boolean, streamStatus: Title["streamStatus"] = "stream_only"): Title => ({
  id, hasVideo, streamStatus, name: id, year: 2026, kind: "movie", country: "", language: "",
  genres: [], runtime: "", maturity: "", image: "", synopsis: "", director: "", cast: [],
  seriesName: "", season: null, episode: null, episodeTitle: "", canDownload: hasVideo, addedAt: "",
});

describe("Featured playback availability", () => {
  it("does not prefer metadata-only Dune 3 over an uploaded Dune film", () => {
    const dune = title("dune-two", true, "self_hosted");
    expect(selectFeaturedTitle([title("dune-three", false), dune], ["dune-three", "dune-two"])).toBe(dune);
  });
  it("honours the preferred uploaded title and ignores missing IDs", () => {
    const preferred = title("preferred", true, "self_hosted");
    expect(selectFeaturedTitle([title("other", true), preferred], ["missing", "preferred"])).toBe(preferred);
  });
  it("never features a coming-soon title when there is no uploaded film", () => {
    expect(selectFeaturedTitle([title("unavailable", false, "coming_soon")], [])).toBeUndefined();
  });
});