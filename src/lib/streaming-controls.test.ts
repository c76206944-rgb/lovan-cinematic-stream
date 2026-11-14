import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { inferStreamStatus } from "./catalog.functions";
import { mapCatalogStreamFields } from "./public-catalog.functions";
import { resolvePlaybackAction, TitlePlaybackButtons } from "../routes/title.$titleId";
import {
  resolveEditorStreamStatus,
  STREAMING_MODE_OPTIONS,
  StreamingModeSelector,
} from "../routes/_authenticated/admin_.catalog";

describe("Regression: Stream-only titles and playback buttons", () => {
  it("shows 'Stream Online' as the primary button for stream-only titles", () => {
    const action = resolvePlaybackAction({
      hasVideo: false,
      streamStatus: "stream_only",
    });

    expect(action.primaryButtonText).toBe("Stream Online");
    expect(action.isSelfHosted).toBe(false);
    expect(action.showSecondaryStreamButton).toBe(false);

    const html = renderToStaticMarkup(
      React.createElement(TitlePlaybackButtons, {
        title: { hasVideo: false, streamStatus: "stream_only" },
      }),
    );

    expect(html).toContain("Stream Online");
    expect(html).not.toContain(">Play<");
  });

  it("defaults to 'Stream Online' when a title has no self-hosted video", () => {
    const action = resolvePlaybackAction({
      hasVideo: false,
      streamStatus: null,
    });

    expect(action.primaryButtonText).toBe("Stream Online");
    expect(action.showSecondaryStreamButton).toBe(false);
  });

  it("shows 'Play' as primary and offers 'Stream Online' as secondary fallback for self-hosted titles", () => {
    const action = resolvePlaybackAction({
      hasVideo: true,
      streamStatus: "self_hosted",
    });

    expect(action.primaryButtonText).toBe("Play");
    expect(action.isSelfHosted).toBe(true);
    expect(action.showSecondaryStreamButton).toBe(true);

    const html = renderToStaticMarkup(
      React.createElement(TitlePlaybackButtons, {
        title: { hasVideo: true, streamStatus: "self_hosted" },
      }),
    );

    expect(html).toContain(">Play<");
    expect(html).toContain("Stream Online");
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
