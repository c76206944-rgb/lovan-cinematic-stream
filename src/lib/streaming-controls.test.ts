import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { inferStreamStatus } from "./catalog.functions";
import { mapCatalogStreamFields } from "./public-catalog.functions";
import {
  resolveEditorStreamStatus,
  STREAMING_MODE_OPTIONS,
  StreamingModeSelector,
} from "../routes/_authenticated/admin_.catalog";

describe("Regression: title detail playback action", () => {
  it("keeps one orange Play button and routes it through the online embed handler", () => {
    const titleRouteSource = fs.readFileSync(
      path.resolve(__dirname, "../routes/title.$titleId.tsx"),
      "utf-8",
    );

    expect(titleRouteSource).toContain('data-testid="primary-playback-button"');
    expect(titleRouteSource).toContain("onClick={startStreamOnline}");
    expect(titleRouteSource).toContain("bg-primary px-5 py-2.5");
    expect(titleRouteSource).toMatch(/<Play className="size-4" strokeWidth={1\.5} \/>\s*Play\s*<\/button>/);
    expect(titleRouteSource).not.toContain("Stream Online");
    expect(titleRouteSource).not.toContain("secondary-stream-button");
    expect(titleRouteSource).not.toContain("showSecondaryStreamButton");
  });

  it("correctly maps public catalog titles for stream-only titles", () => {
    const streamOnly = mapCatalogStreamFields({
      video_path: null,
      stream_status: "stream_only",
    });
    expect(streamOnly.streamStatus).toBe("stream_only");
    expect(streamOnly.hasVideo).toBe(false);
    expect(streamOnly.canDownload).toBe(false);

    const selfHosted = mapCatalogStreamFields({
      video_path: "videos/sample.mp4",
      stream_status: "self_hosted",
    });
    expect(selfHosted.streamStatus).toBe("self_hosted");
    expect(selfHosted.hasVideo).toBe(true);
    expect(selfHosted.canDownload).toBe(true);
  });

  it("auto-infers stream_only when publishing without a video file", () => {
    // When published without a video file and no explicit status, defaults to stream_only
    expect(inferStreamStatus(undefined, null, true)).toBe("stream_only");
    // When marked self_hosted but no video uploaded when publishing, auto-defaults to stream_only to avoid blocking error
    expect(inferStreamStatus("self_hosted", null, true)).toBe("stream_only");
    // Preserves coming_soon when explicitly chosen
    expect(inferStreamStatus("coming_soon", null, true)).toBe("coming_soon");
  });
});

describe("Regression: Streaming mode selector remains visible in the editor", () => {
  it("resolves editor stream status with proper defaults", () => {
    // Missing status and no video defaults to stream_only
    expect(resolveEditorStreamStatus({ stream_status: null, video_path: null })).toBe("stream_only");
    // Existing video defaults to self_hosted
    expect(resolveEditorStreamStatus({ stream_status: null, video_path: "media/movie.mp4" })).toBe("self_hosted");
    // Explicit status is preserved
    expect(resolveEditorStreamStatus({ stream_status: "coming_soon", video_path: null })).toBe("coming_soon");
  });

  it("includes all 3 streaming modes in options", () => {
    const values = STREAMING_MODE_OPTIONS.map((opt) => opt.value);
    expect(values).toEqual(["stream_only", "self_hosted", "coming_soon"]);
  });

  it("renders StreamingModeSelector with all options and correct selected value", () => {
    const html = renderToStaticMarkup(
      React.createElement(StreamingModeSelector, {
        value: "stream_only",
        className: "test-input",
      }),
    );

    expect(html).toContain("Streaming Mode");
    expect(html).toContain('data-testid="streaming-mode-select"');
    expect(html).toContain('value="stream_only"');
    expect(html).toContain("Stream Online (VidLink / External embed)");
    expect(html).toContain('value="self_hosted"');
    expect(html).toContain("Self-Hosted Video (B2 / R2 storage)");
    expect(html).toContain('value="coming_soon"');
    expect(html).toContain("Coming Soon");
  });

  it("confirms streaming mode selector is placed in the Publishing section in the catalogue editor", () => {
    const catalogSource = fs.readFileSync(
      path.resolve(__dirname, "../routes/_authenticated/admin_.catalog.tsx"),
      "utf-8",
    );

    // Ensure Streaming & Publishing section exists
    expect(catalogSource).toContain("Streaming & Publishing");
    // Ensure StreamingModeSelector is rendered inside the editor form
    expect(catalogSource).toContain("<StreamingModeSelector");
    // Ensure it sits directly alongside the published checkbox
    expect(catalogSource).toContain('checked={editing.published}');
    // Ensure save payload persists stream_status
    expect(catalogSource).toContain("stream_status:");
  });

  it("confirms streaming mode selector exists in the Studio upload form", () => {
    const adminSource = fs.readFileSync(
      path.resolve(__dirname, "../routes/_authenticated/admin.tsx"),
      "utf-8",
    );

    expect(adminSource).toContain('label="Streaming Mode"');
    expect(adminSource).toContain('value="stream_only"');
    expect(adminSource).toContain('value="self_hosted"');
    expect(adminSource).toContain('value="coming_soon"');
  });
});
