import { describe, expect, it } from "vitest";
import { guessFromPath } from "./folder-files";

describe("guessFromPath series detection", () => {
  it("strips per-file hexadecimal asset IDs so episodes share one series name", () => {
    const first = guessFromPath("40cd1ffb-The_Body_2026_S01E07__38653_.mkv");
    const second = guessFromPath("9eab9868-The_Body_2026_S01E02__38648_.mkv");

    expect(first).toMatchObject({
      kind: "series",
      name: "The Body 2026",
      seriesName: "The Body 2026",
      season: 1,
      episode: 7,
    });
    expect(second).toMatchObject({
      kind: "series",
      name: "The Body 2026",
      seriesName: "The Body 2026",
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
});
