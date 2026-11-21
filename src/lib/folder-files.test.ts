import { describe, expect, it } from "vitest";
import { guessFromPath } from "./folder-files";

describe("guessFromPath series detection", () => {
  it("strips per-file hexadecimal asset IDs so episodes share one series name", () => {
    const first = guessFromPath("40cd1ffb-The_Body_2026_S01E07__38653_.mkv");
    const second = guessFromPath("9eab9868-The_Body_2026_S01E02__38648_.mkv");

    expect(first).toMatchObject({
      kind: "series",
      name: "The Body",
      seriesName: "The Body",
      season: 1,
      episode: 7,
    });
    expect(second).toMatchObject({
      kind: "series",
      name: "The Body",
      seriesName: "The Body",
      season: 1,
      episode: 2,
    });
  });

  it("continues to detect folder-organized episodes", () => {
    expect(guessFromPath("The Body/Season 2/Episode 4.mkv")).toMatchObject({
      kind: "series",
      seriesName: "The Body",
      season: 2,
      episode: 4,
    });
  });

  it("does not classify ordinary movie files as episodes", () => {
    expect(guessFromPath("The Great Escape 2026.mp4")).toMatchObject({
      kind: "movie",
      name: "The Great Escape 2026",
      seriesName: "",
    });
  });

  it("preserves years that are part of the actual series title", () => {
    expect(guessFromPath("What.If.2021.S01E05.mkv")).toMatchObject({
      kind: "series",
      seriesName: "What If 2021",
      season: 1,
      episode: 5,
    });
    expect(guessFromPath("Teen.Titans.2003.S01E01.mkv")).toMatchObject({
      kind: "series",
      seriesName: "Teen Titans 2003",
      season: 1,
      episode: 1,
    });
  });

  it("detects season and episode numbers separated by underscores or dashes", () => {
    expect(guessFromPath("Demon_Slayer_S2_-_03__720p___Sub___Anime_Gallery.mkv")).toMatchObject({
      kind: "series",
      seriesName: "Demon Slayer",
      season: 2,
      episode: 3,
    });
    expect(guessFromPath("Taxi_driver_S01_04_kdramaflame.mkv")).toMatchObject({
      kind: "series",
      seriesName: "Taxi driver",
      season: 1,
      episode: 4,
    });
  });

  it("detects episodes marked with E## even without an S## season marker", () => {
    expect(guessFromPath("The_Great_Shaman_Ga_Doo_shim_E03__kdramaflame.mkv")).toMatchObject({
      kind: "series",
      seriesName: "The Great Shaman Ga Doo shim",
      season: 1,
      episode: 3,
    });
    expect(guessFromPath("Good_Boy_E15___Theextrovarts1_.mkv")).toMatchObject({
      kind: "series",
      seriesName: "Good Boy",
      season: 1,
      episode: 15,
    });
  });

});
