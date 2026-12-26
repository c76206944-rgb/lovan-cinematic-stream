import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import { StatusBar } from "@capacitor/status-bar";
import { BatteryFull, ChevronDown, Headphones, ListVideo, Lock, Maximize2, Minimize2, MoreVertical, Pause, Play, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { enterPlayback } from "@/lib/ads";
import { trackAnalyticsEvent } from "@/lib/analytics";

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
type FullscreenBox = HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> };

export type SubtitleTrack = { label: string; lang: string; content: string };
export type OnlineSubtitleMatch = { fileId: number; release: string; downloads: number; hearingImpaired: boolean };
const NO_TRACKS: SubtitleTrack[] = [];

type SubtitleCue = { start: number; end: number; text: string };
function parseSubtitleCues(source: string): SubtitleCue[] {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const toSeconds = (stamp: string) => {
    const match = stamp.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
    if (!match) return NaN;
    const hours = Number(match[1] ?? 0);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const milliseconds = Number((match[4] ?? "0").padEnd(3, "0"));
    return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
  };
  const cues: SubtitleCue[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex]!.match(/((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})/);
    if (!timing) continue;
    const start = toSeconds(timing[1]!);
    const end = toSeconds(timing[2]!);
    const cueText = lines.slice(timingIndex + 1).join("\n")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && cueText) cues.push({ start, end, text: cueText });
  }
  return cues;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

type AudioOption = { index: number; label: string; enabled: boolean };
type AudioTrackList = { length: number; [i: number]: { label: string; language: string; enabled: boolean } | undefined };

/** Picture modes run on the viewer's device: no extra data, no buffering. */
const PICTURE = {
  normal: { label: "Original", filter: "none" },
  bright: { label: "Bright", filter: "brightness(1.15)" },
} as const;
type PictureMode = keyof typeof PICTURE;

/**
 * Video player with playback speed, subtitle choice, full screen and a way back.
 */
export function Player({
  src,
  tracks = NO_TRACKS,
  onExit,
  onLinkExpired,
  startAt = 0,
  onProgress,
  next,
  title,
  episodeLabel,
  titleId,
  contentType,
  onSearchOnline,
  onDownloadOnline,
}: {
  src: string;
  title?: string | undefined;
  episodeLabel?: string | undefined;
  titleId?: string | undefined;
  contentType?: "movie" | "episode" | undefined;
  tracks?: SubtitleTrack[];
  onSearchOnline?: () => Promise<OnlineSubtitleMatch[]>;
  onDownloadOnline?: (fileId: number) => Promise<SubtitleTrack>;
  onExit?: () => void;
  /** Called when the short-lived link stops working, with the current position. */
  onLinkExpired?: (position: number) => void;
  startAt?: number;
  onProgress?: ((position: number, duration: number) => void) | undefined;
  /** Next episode, offered in the last minute and played when this one ends. */
  next?: { label: string; play: () => void } | undefined;
}) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const [skipNext, setSkipNext] = useState(false);
  const boxRef = useRef<FullscreenBox | null>(null);
  const videoRef = useRef<FullscreenVideo | null>(null);
  const adContainerRef = useRef<HTMLDivElement | null>(null);
  const imaManagerRef = useRef<any>(null);
  const preRollRequestedRef = useRef(false);
  const midRollRequestedRef = useRef(false);
  const postRollRequestedRef = useRef(false);
  const postRollCompletedRef = useRef(false);
  const adBreakTypeRef = useRef<"pre" | "mid" | "post" | null>(null);
  const adPlayingRef = useRef(false);
  const adStartTimeoutRef = useRef<number | null>(null);
  const adStallTimeoutRef = useRef<number | null>(null);
  const adDeadlineRef = useRef<number | null>(null);
  const [adMessage, setAdMessage] = useState("");
  const [adOverlayVisible, setAdOverlayVisible] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const lastSaved = useRef(0);
  const recoveryPosition = useRef<number | null>(null);
  const startedRef = useRef(false);
  const progressMarksRef = useRef(new Set<number>());
  const [full, setFull] = useState(false);
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const sync = () => setIsFs(document.fullscreenElement === boxRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const [speed, setSpeed] = useState(1);
  const [buffering, setBuffering] = useState(false);
  const stallTimer = useRef<number | null>(null);
  const recoveryWasPlaying = useRef(false);
  const recoveryAttempts = useRef(0);
  const clearStall = () => {
    if (stallTimer.current) window.clearTimeout(stallTimer.current);
    stallTimer.current = null;
    setBuffering(false);
  };
  const onStall = (v: HTMLVideoElement) => {
    if (v.paused || v.ended || adPlayingRef.current) return;
    setBuffering(true);
    // Preserve buffered ranges instead of restarting the download.
    if (stallTimer.current) return;
    stallTimer.current = window.setTimeout(() => {
      stallTimer.current = null;
      if (!v.paused && !v.ended && v.readyState < 3 && !adPlayingRef.current) {
        if (recoveryAttempts.current < 2 && onLinkExpired) {
          recoveryAttempts.current += 1;
          recoveryPosition.current = v.currentTime;
          recoveryWasPlaying.current = true;
          setToast("Reconnecting…");
          onLinkExpired(v.currentTime);
        } else {
          setToast("Still loading. Please pause and try Play again.");
        }
      }
    }, 20000);
  };
  const [speedOpen, setSpeedOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);
  const [onlineMatches, setOnlineMatches] = useState<OnlineSubtitleMatch[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineSearched, setOnlineSearched] = useState(false);
  const [subtitle, setSubtitle] = useState<string>("off");
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [subtitleTime, setSubtitleTime] = useState(0);
  // Fit shows the whole picture; Full fills the screen while keeping the subtitle zone visible; Stretch fills without cropping.
  const [fit, setFit] = useState<"fit" | "full" | "stretch">("fit");
  const [locked, setLocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [cssRotated, setCssRotated] = useState(false);
  const [manualLandscape, setManualLandscape] = useState(false);
  const [toast, setToast] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [clock, setClock] = useState("");
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [audioOpen, setAudioOpen] = useState(false);
  const [audioList, setAudioList] = useState<AudioOption[]>([]);
  const [pictureOpen, setPictureOpen] = useState(false);
  // Audio delay: holds sound back so it lines up with the picture on files where sound runs ahead.
  const [audioDelay, setAudioDelay] = useState(0);
  const audioGraph = useRef<{ ctx: AudioContext; delay: DelayNode } | null>(null);
  // Vercel preview hostnames are not on the production bucket CORS allowlist.
  // Normal video playback does not require CORS; only the optional Web Audio delay does.
  const previewHost = typeof window === "undefined" || window.location.hostname.endsWith(".vercel.app");
  const corsOk = !previewHost && /backblazeb2\.com|r2\.cloudflarestorage\.com|^blob:/.test(src);
  useEffect(() => {
    const saved = Number(localStorage.getItem("lovan-audio-delay") || 0);
    if (saved > 0 && saved <= 3) setAudioDelay(saved);
  }, []);
  useEffect(() => {
    localStorage.setItem("lovan-audio-delay", String(audioDelay));
    const v = videoRef.current;
    if (!v || !corsOk) return;
    if (!audioGraph.current) {
      if (audioDelay === 0) return;
      try {
        const ctx = new AudioContext();
        const node = ctx.createMediaElementSource(v);
        const delay = ctx.createDelay(3);
        node.connect(delay).connect(ctx.destination);
        audioGraph.current = { ctx, delay };
      } catch { return; }
    }
    audioGraph.current.delay.delayTime.value = audioDelay;
    if (audioGraph.current.ctx.state === "suspended") void audioGraph.current.ctx.resume();
  }, [audioDelay, corsOk]);
  const [picture, setPicture] = useState<PictureMode>("normal");
  // Controls fade out while playing so the film fills a clean screen; a tap brings them back.
  const [shown, setShown] = useState(true);
  const hideTimer = useRef<number | null>(null);
  const wake = () => {
    setShown(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShown(false);
    }, 3000);
  };
  useEffect(() => () => { if (hideTimer.current) window.clearTimeout(hideTimer.current); }, []);
  useEffect(() => enterPlayback(), []);
  useEffect(() => {
    startedRef.current = false;
    progressMarksRef.current.clear();
    recoveryAttempts.current = 0;
    recoveryWasPlaying.current = false;
    recoveryPosition.current = null;
    clearStall();
    return () => {
      if (stallTimer.current) window.clearTimeout(stallTimer.current);
      stallTimer.current = null;
    };
  }, [src]);
  // Original is always the starting picture; brightness is an optional per-playback choice.
  const formatTime = (seconds: number) => { if (!Number.isFinite(seconds) || seconds < 0) return "0:00"; const m = Math.floor(seconds / 60); const s = Math.floor(seconds % 60); return `${m}:${String(s).padStart(2, "0")}`; };
  const report = (v: HTMLVideoElement, force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastSaved.current < 10_000) return;
    lastSaved.current = now;
    onProgress(v.currentTime, v.duration);
  };

  const nativeApp = Capacitor.isNativePlatform();
  const lockLandscape = async () => {
    if (nativeApp) {
      try { await ScreenOrientation.lock({ orientation: "landscape" }); } catch { /* native lock may be unavailable */ }
      try { await StatusBar.hide(); } catch { /* status bar plugin is optional on some devices */ }
      return;
    }
    try { await screen.orientation?.lock("landscape"); } catch { /* browser fallback below */ }
  };
  const unlockOrientation = async () => {
    if (nativeApp) {
      try { await ScreenOrientation.unlock(); } catch { /* ignore */ }
      try { await StatusBar.show(); } catch { /* ignore */ }
      return;
    }
    try { screen.orientation?.unlock(); } catch { /* ignore */ }
  };
  const goFullscreen = async () => {
    const box = boxRef.current;
    if (!box) return;
    setFit("fit");
    setManualLandscape(true);
    let entered = false;
    try {
      if (box.requestFullscreen) { await box.requestFullscreen(); entered = true; }
      else if (box.webkitRequestFullscreen) { await box.webkitRequestFullscreen(); entered = true; }
    } catch { entered = false; }
    if (!entered) {
      // Embedded WebViews may deny the fullscreen API; keep the whole player visible
      // using the fixed in-page landscape surface.
      setFull(true);
    }
    await lockLandscape();
    window.setTimeout(() => {
      if (!window.matchMedia("(orientation: landscape)").matches) setCssRotated(true);
    }, 350);
  };
  const leaveFullscreen = async () => {
    setCssRotated(false);
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* restore CSS/native state regardless */ }
    }
    setFull(false);
    setManualLandscape(false);
    await unlockOrientation();
  };

  useEffect(() => {
    const onSeek = (e: Event) => {
      const v = videoRef.current;
      const sec = (e as CustomEvent<number>).detail;
      if (!v || !Number.isFinite(sec)) return;
      v.currentTime = sec;
      void v.play().catch(() => {});
      boxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener("lovan-seek", onSeek);
    return () => window.removeEventListener("lovan-seek", onSeek);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = speed;
  }, [speed]);

  // Parse captions ourselves instead of relying on native text-track rendering,
  // which is inconsistent in mobile landscape and CSS-rotated fullscreen.
  const [cueTracks, setCueTracks] = useState<Record<string, SubtitleCue[]>>({});
  useEffect(() => {
    // Subtitle text is delivered by the server from private storage. Parsing it
    // here avoids cross-origin fetch/CORS failures on mobile browsers.
    const entries = tracks.map((track) => [track.lang, parseSubtitleCues(track.content)] as const);
    setCueTracks(Object.fromEntries(entries));
    const saved = localStorage.getItem("lovan-subtitle");
    if (saved === "off") return;
    const selected = tracks.find((track) => track.lang.toLowerCase() === saved?.toLowerCase())
      ?? tracks.find((track) => track.lang.slice(0, 2).toLowerCase() === "en")
      ?? tracks[0];
    if (selected) setSubtitle(selected.lang);
  }, [tracks]);

  const chooseSubtitle = (lang: string) => {
    setSubtitle(lang);
    setSubOpen(false);
    localStorage.setItem("lovan-subtitle", lang);
  };

  // Keep each release's timing separate, even when two tracks share a language.
  const selectedTrack = tracks.find(t => t.lang === subtitle);
  const timingKey = useMemo(() => {
    if (!titleId || !selectedTrack) return null;
    let hash = 2166136261;
    for (let i = 0; i < selectedTrack.content.length; i++) {
      hash = Math.imul(hash ^ selectedTrack.content.charCodeAt(i), 16777619);
    }
    return `lovan-subtitle-delay:${titleId}:${selectedTrack.lang}:${hash >>> 0}`;
  }, [titleId, selectedTrack]);
  useEffect(() => {
    let delay = 0;
    try {
      const saved = timingKey ? localStorage.getItem(timingKey) : null;
      const parsed = saved === null ? 0 : Number(saved);
      if (Number.isFinite(parsed)) delay = Math.max(-60, Math.min(60, parsed));
    } catch { /* storage may be unavailable */ }
    setSubtitleDelay(delay);
  }, [timingKey]);
  const adjustSubtitleDelay = (delta: number) => {
    const next = Math.max(-60, Math.min(60, Math.round((subtitleDelay + delta) * 4) / 4));
    setSubtitleDelay(next);
    try { if (timingKey) localStorage.setItem(timingKey, String(next)); } catch { /* optional */ }
  };

  // Read the media clock every animation frame while playing, not the coarse
  // timeupdate event (often only 4 times/second). Freeze when paused/buffering.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let frame = 0;
    const tick = () => {
      setSubtitleTime(video.currentTime);
      frame = requestAnimationFrame(tick);
    };
    const stop = () => { cancelAnimationFrame(frame); setSubtitleTime(video.currentTime); };
    const start = () => { stop(); frame = requestAnimationFrame(tick); };
    const events = ["pause", "waiting", "seeking", "ended"];
    events.forEach(e => video.addEventListener(e, stop));
    video.addEventListener("playing", start);
    video.addEventListener("seeked", stop);
    if (!video.paused) start(); else stop();
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(e => video.removeEventListener(e, stop));
      video.removeEventListener("playing", start);
      video.removeEventListener("seeked", stop);
    };
  }, [src]);
  const activeTrackCues = Object.entries(cueTracks).find(([lang]) => lang.toLowerCase() === subtitle.toLowerCase())?.[1] ?? [];
  const activeCue = subtitle === "off" ? "" : activeTrackCues.find((cue) => subtitleTime - subtitleDelay >= cue.start && subtitleTime - subtitleDelay < cue.end)?.text ?? "";

  const readAudio = () => {
    const list = (videoRef.current as (HTMLVideoElement & { audioTracks?: AudioTrackList }) | null)?.audioTracks;
    if (!list) return setAudioList([]);
    const out: AudioOption[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const t = list[i];
      if (!t) continue;
      out.push({ index: i, label: t.label || t.language || `Track ${i + 1}`, enabled: t.enabled });
    }
    setAudioList(out);
  };

  const chooseAudio = (index: number) => {
    const list = (videoRef.current as (HTMLVideoElement & { audioTracks?: AudioTrackList }) | null)?.audioTracks;
    if (!list) return;
    for (let i = 0; i < list.length; i += 1) {
      const t = list[i];
      if (t) t.enabled = i === index;
    }
    readAudio();
    setAudioOpen(false);
  };

  // Android can hand the stream to MX Player or VLC, which can switch any language in the file.
  const externalUrl = /^https?:\/\//.test(src) ? src : null;
  const intentFor = (pkg: string) => {
    if (!externalUrl) return "#";
    const u = new URL(externalUrl);
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};type=video/*;package=${pkg};end`;
  };

  const leave = async () => {
    await leaveFullscreen();
    onExit?.();
  };
  useEffect(() => {
    if (!nativeApp) return;
    let handle: { remove: () => Promise<void> } | undefined;
    void App.addListener("backButton", () => {
      if (full) void leaveFullscreen();
      else void leave();
    }).then((listener) => { handle = listener; });
    return () => { void handle?.remove(); };
  }, [nativeApp, full]);
  const rotateScreen = async () => { const next = !manualLandscape; setManualLandscape(next); try { if (nativeApp) await ScreenOrientation.lock({ orientation: next ? "landscape" : "portrait" }); else await screen.orientation?.lock(next ? "landscape" : "portrait"); } catch { /* orientation lock not supported in this browser */ } };
  const cycleAspect = () => {
    const nextMode = fit === "stretch" ? "full" : fit === "full" ? "fit" : "stretch";
    setFit(nextMode);
    setToast(nextMode === "stretch" ? "Switched to Stretch" : nextMode === "full" ? "Switched to Crop" : "Switched to Fit to Screen");
    window.setTimeout(() => setToast(""), 1500);
  };
  const clearAdStartTimeout = () => {
    if (adStartTimeoutRef.current !== null) window.clearTimeout(adStartTimeoutRef.current);
    adStartTimeoutRef.current = null;
  };
  const clearAdStallTimeout = () => {
    if (adStallTimeoutRef.current !== null) window.clearTimeout(adStallTimeoutRef.current);
    adStallTimeoutRef.current = null;
  };
  const resumeAfterAd = () => {
    if (adDeadlineRef.current !== null) window.clearTimeout(adDeadlineRef.current);
    adDeadlineRef.current = null;
    clearAdStartTimeout();
    clearAdStallTimeout();
    const finishedBreak = adBreakTypeRef.current;
    if (!finishedBreak) return;
    adBreakTypeRef.current = null;
    adPlayingRef.current = false;
    try { imaManagerRef.current?.destroy?.(); } catch { /* ignore cleanup errors */ }
    imaManagerRef.current = null;
    adContainerRef.current?.replaceChildren();
    setAdOverlayVisible(false);
    setAdMessage("");
    const v = videoRef.current;
    if (finishedBreak === "post") {
      if (!postRollCompletedRef.current) {
        postRollCompletedRef.current = true;
        if (!skipNext) next?.play();
      }
      return;
    }
    clearStall();
    setToast("");
    // Resume immediately; do not wait for a separate canplay event or reload the source.
    if (v && !v.ended) {
      void v.play().catch((error: DOMException) => {
        if (error.name !== "AbortError" && !adPlayingRef.current && v.paused) {
          setNeedsPlay(true);
          setShown(true);
        }
      });
    }
  };
  const failAdBreak = () => {
    clearAdStartTimeout();
    // Fail open: an unavailable advert must never hold up the film or next episode.
    resumeAfterAd();
  };
  const refreshAdStallTimeout = () => {
    clearAdStallTimeout();
    adStallTimeoutRef.current = window.setTimeout(() => {
      if (adPlayingRef.current) failAdBreak();
    }, 30000);
  };
  const beginAdBreak = async (kind: "pre" | "mid" | "post") => {
    const video = videoRef.current;
    const container = adContainerRef.current;
    if (!video || !container || adPlayingRef.current) return;
    if (kind === "pre") {
      if (preRollRequestedRef.current) return;
      preRollRequestedRef.current = true;
    } else if (kind === "mid") {
      if (midRollRequestedRef.current) return;
      midRollRequestedRef.current = true;
    } else {
      if (postRollRequestedRef.current) return;
      postRollRequestedRef.current = true;
    }
    adBreakTypeRef.current = kind;
    adPlayingRef.current = true;
    clearStall();
    setNeedsPlay(false);
    // Wall-clock deadline: progress events or frozen media cannot extend this break.
    adDeadlineRef.current = window.setTimeout(() => {
      if (adPlayingRef.current && adBreakTypeRef.current === kind) failAdBreak();
    }, 60000);
    setAdOverlayVisible(true);
    video.pause();
    // Keep the content source attached so the browser can buffer during the ad.
    setAdMessage("Your film is getting ready. Please wait while we play a short advert.");
    adStartTimeoutRef.current = window.setTimeout(() => {
      if (adPlayingRef.current) failAdBreak();
    }, 12000);
    try {
      const w = window as Window & { google?: any; __lovanImaPromise?: Promise<void> };
      if (!w.google?.ima) {
        w.__lovanImaPromise ??= new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://imasdk.googleapis.com/js/sdkloader/ima3.js";
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("IMA SDK failed to load"));
          document.head.appendChild(script);
        });
        await w.__lovanImaPromise;
      }
      if (!adPlayingRef.current || !w.google?.ima) return;
      const ima = w.google.ima;
      const display = new ima.AdDisplayContainer(container, video);
      display.initialize();
      const loader = new ima.AdsLoader(display);
      loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (event: any) => {
        if (!adPlayingRef.current || adBreakTypeRef.current !== kind) return;
        try {
          const settings = new ima.AdsRenderingSettings();
          settings.restoreCustomPlaybackStateOnAdBreakComplete = true;
          const manager = event.getAdsManager(video, settings);
          imaManagerRef.current = manager;
          manager.addEventListener(ima.AdEvent.Type.CONTENT_PAUSE_REQUESTED, () => {
            clearAdStartTimeout();
            adPlayingRef.current = true;
            video.pause();
            refreshAdStallTimeout();
          });
          if (ima.AdEvent.Type.AD_PROGRESS) {
            manager.addEventListener(ima.AdEvent.Type.AD_PROGRESS, refreshAdStallTimeout);
          }
          manager.addEventListener(ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, resumeAfterAd);
          manager.addEventListener(ima.AdEvent.Type.ALL_ADS_COMPLETED, resumeAfterAd);
          manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, failAdBreak);
          manager.init(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), ima.ViewMode.NORMAL);
          manager.start();
        } catch {
          failAdBreak();
        }
      }, false);
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, failAdBreak, false);
      const request = new ima.AdsRequest();
      request.adTagUrl = "https://gloomy-association.com/d/m.Fdzrd-GvNEvYZOGyUN/Nefma9OuYZAUqlZktPlT/cb3DNKTWYx5SMODrketFN/zxcP1oN/jykkxQMqyDZ/sMasWH1qpwdeDi0axL";
      request.linearAdSlotWidth = Math.max(1, container.clientWidth || video.clientWidth || 640);
      request.linearAdSlotHeight = Math.max(1, container.clientHeight || video.clientHeight || 360);
      request.setAdWillAutoPlay(true);
      request.setAdWillPlayMuted(video.muted);
      loader.requestAds(request);
    } catch {
      failAdBreak();
    }
  };
  useEffect(() => () => {
    clearAdStartTimeout();
    clearAdStallTimeout();
    if (adDeadlineRef.current !== null) window.clearTimeout(adDeadlineRef.current);
    try { imaManagerRef.current?.destroy?.(); } catch { /* ignore cleanup errors */ }
  }, []);
  const togglePlay = () => {
    if (locked || adPlayingRef.current) return;
    const v = videoRef.current;
    if (!v) return;
    if (!preRollRequestedRef.current) { void beginAdBreak("pre"); return; }
    if (v.paused) { setNeedsPlay(false); void v.play().catch(() => setNeedsPlay(true)); } else v.pause();
  };
  const seekBy = (seconds: number) => { if (locked) return; const v = videoRef.current; if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + seconds)); };
  useEffect(() => { const update = () => setClock(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })); update(); const id = window.setInterval(update, 30000); return () => window.clearInterval(id); }, []);
  useEffect(() => { let active = true; const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; addEventListener: (name: string, fn: () => void) => void }> }; void nav.getBattery?.().then(b => { if (!active) return; const sync = () => setBatteryLevel(Math.round(b.level * 100)); sync(); b.addEventListener("levelchange", sync); }).catch(() => {}); return () => { active = false; }; }, []);

  const chip = "inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-background/80 px-3 py-2 text-xs text-foreground";

  return (
    <div
      ref={boxRef}
      data-no-ads="true"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => { e.stopPropagation(); wake(); }}
      onPointerMove={wake}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      className={`relative isolate z-40 bg-black fixed inset-0 z-[9998] h-[100dvh] w-screen lg:relative lg:inset-auto lg:z-40 lg:h-auto lg:w-auto ${cssRotated ? "fixed left-[100vw] top-0 z-[9999] h-[100vw] w-[100dvh] origin-top-left rotate-90" : ""}`}
      style={cssRotated ? { position: "fixed", left: "100vw", top: 0, width: "100dvh", height: "100vw", transform: "rotate(90deg)", transformOrigin: "top left", zIndex: 9999 } : undefined}
    >
      {/* Sharpening filters that make low resolution films look crisper on the viewer's phone. */}
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <filter id="lovan-sharpen">
          <feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 -0.5 0 -0.5 3 -0.5 0 -0.5 0" />
        </filter>
        <filter id="lovan-sharpen-max">
          <feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 -1 0 -1 5 -1 0 -1 0" />
        </filter>
      </svg>
      <div
        data-no-ads="true"
        onClick={(e) => { e.stopPropagation(); if (!locked) wake(); }}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className={`relative h-full min-h-0 w-full overflow-hidden bg-black ${full || isFs || cssRotated ? "flex items-center justify-center" : "lg:mx-auto lg:aspect-video lg:h-auto lg:max-w-[1600px]"}`}
      >
        <style>{`.lovan-subtitle-text { color: #fff; font-family: Verdana, Roboto, "Segoe UI", "DejaVu Sans", Arial, sans-serif; font-weight: 500; letter-spacing: 0.02em; text-shadow: -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 0 4px rgba(0,0,0,.6); } .lovan-video::cue { background-color: transparent; color: #fff; text-shadow: -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 0 4px rgba(0,0,0,.6); } @media (max-width: 767px) { .lovan-video::cue { font-size: clamp(14px, 3.5vh, 22px); } } @media (orientation: landscape) and (max-width: 900px) { .lovan-subtitle-overlay { bottom: 6%; z-index: 100; } .lovan-subtitle-text { font-size: clamp(16px, 5vh, 28px); } }`}</style>
        <video
          ref={videoRef}
          src={src}
          crossOrigin={corsOk ? "anonymous" : undefined}
          playsInline
          preload="auto"
          controlsList="nodownload"
          onContextMenu={(e) => e.preventDefault()}
          onError={(e) => {
            trackAnalyticsEvent("video_error", {
              video_id: titleId,
              video_title: title,
              content_type: contentType,
              error_code: e.currentTarget.error?.code,
            });
            onLinkExpired?.(e.currentTarget.currentTime || 0);
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const resumeAt = recoveryPosition.current ?? startAt;
            recoveryPosition.current = null;
            if (resumeAt > 0 && Number.isFinite(v.duration)) {
              try { v.currentTime = Math.min(resumeAt, Math.max(0, v.duration - 1)); } catch { /* wait for canplay */ }
            }
            readAudio();
          }}
          onCanPlay={(e) => {
            clearStall();
            if (recoveryPosition.current !== null) {
              const v = e.currentTarget;
              const resumeAt = recoveryPosition.current;
              recoveryPosition.current = null;
              try { if (resumeAt > 0) v.currentTime = Math.min(resumeAt, Math.max(0, v.duration - 1)); } catch { /* source may still be seeking */ }
            }
            if (recoveryWasPlaying.current) {
              recoveryWasPlaying.current = false;
              void e.currentTarget.play().catch(() => setNeedsPlay(true));
            }
            recoveryAttempts.current = 0;
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setCurrentTime(v.currentTime);
            setDuration(Number.isFinite(v.duration) ? v.duration : 0);
            report(v);
            if (!adPlayingRef.current && Number.isFinite(v.duration) && v.duration > 0
              && !midRollRequestedRef.current && v.currentTime >= v.duration * 0.5) {
              void beginAdBreak("mid");
            }
            if (Number.isFinite(v.duration) && v.duration > 0) {
              const percent = Math.min(100, Math.floor((v.currentTime / v.duration) * 100));
              for (const milestone of [25, 50, 75]) {
                if (percent >= milestone && !progressMarksRef.current.has(milestone)) {
                  progressMarksRef.current.add(milestone);
                  trackAnalyticsEvent("video_progress", {
                    video_id: titleId,
                    video_title: title,
                    content_type: contentType,
                    episode_label: episodeLabel,
                    percent_watched: milestone,
                  });
                }
              }
            }
            if (next && v.duration > 120) {
              const left = v.duration - v.currentTime;
              setRemaining(left <= 60 ? Math.ceil(left) : null);
            }
          }}
          onPause={(e) => { report(e.currentTarget, true); setShown(true); setPlaying(false); }}
          onPlaying={() => { clearStall(); setNeedsPlay(false); setToast(""); }}
          onPlay={() => {
            if (!startedRef.current) {
              startedRef.current = true;
              trackAnalyticsEvent("video_start", {
                video_id: titleId,
                video_title: title,
                content_type: contentType,
                episode_label: episodeLabel,
              });
            }
            wake();
            setPlaying(true);
            if (audioGraph.current?.ctx.state === "suspended") void audioGraph.current.ctx.resume();
          }}
          onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          onWaiting={(e) => onStall(e.currentTarget)}
          onStalled={(e) => onStall(e.currentTarget)}
          onEnded={(e) => {
            report(e.currentTarget, true);
            trackAnalyticsEvent("video_complete", {
              video_id: titleId,
              video_title: title,
              content_type: contentType,
              episode_label: episodeLabel,
              percent_watched: 100,
            });
            void beginAdBreak("post");
          }}

          style={{ filter: PICTURE[picture].filter }}
          className={`lovan-video h-full w-full bg-black ${audioOnly ? "opacity-0" : ""} ${fit === "stretch" ? "object-fill" : fit === "full" ? "object-cover" : "object-contain"}`}
        >

        </video>
        <div ref={adContainerRef} aria-label="Video advertisement" className="pointer-events-auto absolute inset-0 z-10 overflow-hidden bg-black" style={{ display: adOverlayVisible ? "block" : "none" }} />
        {adMessage ? <div role="status" className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-md bg-black/80 px-3 py-2 text-xs text-white">{adMessage}</div> : null}
        {activeCue && !audioOnly ? (
          <div
            aria-live="off"
            style={cssRotated ? {
              // Counter-rotate the caption so it stays horizontal at the bottom of the landscape screen.
              left: "90%",
              top: "50%",
              bottom: "auto",
              width: "90%",
              maxWidth: "none",
              transform: "translate(-50%, -50%) rotate(-90deg)",
            } : undefined}
            className="lovan-subtitle-overlay pointer-events-none absolute bottom-[9%] left-1/2 z-[100] w-[90%] max-w-4xl -translate-x-1/2 text-center">
            <span className="lovan-subtitle-text inline-block text-white whitespace-pre-line text-[clamp(13px,2.8vh,22px)] leading-snug font-medium">
              {activeCue}
            </span>
          </div>
        ) : null}
        {buffering && !adOverlayVisible && !needsPlay ? (
          <div className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-md bg-background/85 px-3 py-1.5 text-xs text-foreground">
            Loading...
          </div>
        ) : null}
      </div>
      {next && remaining !== null && !skipNext ? (
        <div className="absolute bottom-16 right-3 z-10 flex items-center gap-3 rounded-md border border-primary bg-background/90 p-3 text-xs text-foreground">
          <span>Next: {next.label} in {remaining}s</span>
          <button type="button" onClick={next.play} className="rounded bg-primary px-2.5 py-1 font-medium text-primary-foreground">Play now</button>
          <button type="button" onClick={() => setSkipNext(true)} className="text-muted-foreground">Cancel</button>
        </div>
      ) : null}

      {toast ? <div data-no-ads="true" className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/80 px-4 py-2 text-xs font-medium text-white">{toast}</div> : null}
      <div data-no-ads="true" className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 transition-opacity ${adOverlayVisible ? "hidden" : shown || !playing || needsPlay ? "opacity-100" : "opacity-0"}`}>
        <div className="pointer-events-auto flex items-center gap-3 text-white">
          <button type="button" aria-label="Close player" onClick={() => void leave()} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/55 disabled:opacity-40"><ChevronDown className="size-5"/></button>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title || "LOVAN"}{episodeLabel ? ` · ${episodeLabel}` : ""}</span>
          {titleId ? <button type="button" onClick={() => setSubOpen(v => !v)} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/55 text-xs font-bold disabled:opacity-40">CC</button> : tracks.length ? <button type="button" onClick={() => setSubOpen(v => !v)} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/55 text-xs font-bold disabled:opacity-40">CC</button> : null}
          <button type="button" onClick={() => full ? void leaveFullscreen() : void goFullscreen()} disabled={locked} aria-label={full ? "Exit full screen" : "Full screen"} className="grid size-11 place-items-center rounded-full bg-black/55 disabled:opacity-40">{full ? <Minimize2 className="size-5"/> : <Maximize2 className="size-5"/>}</button>
          <button type="button" onClick={() => { setAudioOpen(v => !v); setSpeedOpen(false); setPictureOpen(false); }} disabled={locked} aria-label="More player options" className="grid size-11 place-items-center rounded-full bg-black/55 disabled:opacity-40"><MoreVertical className="size-5"/></button>
          {full ? <span className="hidden items-center gap-1 text-xs sm:inline-flex">{clock}<BatteryFull className="size-4"/>{batteryLevel !== null ? `${batteryLevel}%` : ""}</span> : null}
        </div>
        <div className="pointer-events-auto flex items-center justify-center gap-7 text-white">
          <button type="button" aria-label="Back 10 seconds" title="Back 10 seconds" onClick={() => seekBy(-10)} disabled={locked} className="grid size-12 place-items-center rounded-full bg-black/55 disabled:opacity-40"><SkipBack className="size-6"/></button>
          <button type="button" tabIndex={0} aria-label={playing ? "Pause" : "Play"} onClick={togglePlay} className="grid size-16 place-items-center rounded-full bg-black/65 ring-1 ring-white/30 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white"><>{playing ? <Pause className="size-8 fill-white"/> : <Play className="size-8 fill-white"/>}</></button>
          <button type="button" aria-label="Forward 10 seconds" title="Forward 10 seconds" onClick={() => seekBy(10)} disabled={locked} className="grid size-12 place-items-center rounded-full bg-black/55 disabled:opacity-40"><SkipForward className="size-6"/></button>
        </div>
        <div className="pointer-events-auto flex flex-col gap-3 text-white">
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span>{formatTime(currentTime)}</span>
            <input aria-label="Seek video" type="range" min="0" max={Math.max(duration,1)} step="0.1" value={Math.min(currentTime,duration || 0)} disabled={locked} onChange={e => { if(videoRef.current) videoRef.current.currentTime=Number(e.target.value); }} className="h-1 min-w-0 flex-1 accent-white"/>
            <span>{formatTime(duration)}</span>
            {full ? <button type="button" aria-label="Playlist" disabled className="grid size-10 place-items-center rounded-full bg-black/45 opacity-40"><ListVideo className="size-5"/></button> : null}
          </div>
          <div className="flex items-center justify-center gap-2 sm:gap-4">
            <button type="button" aria-label="Lock controls" onClick={() => setLocked(v => { const next = !v; if (next) { setAudioOpen(false); setSpeedOpen(false); setSubOpen(false); setPictureOpen(false); } return next; })} className="grid size-11 place-items-center rounded-full bg-black/60">{locked ? <Lock className="size-5 text-amber-400"/> : <Lock className="size-5"/>}</button>
            <button type="button" aria-label="Mute" onClick={() => { const v=videoRef.current; if(v) v.muted=!v.muted; }} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/60">{muted ? <VolumeX className="size-5"/> : <Volume2 className="size-5"/>}</button>
            <button type="button" aria-label="Rotate screen" onClick={() => void rotateScreen()} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/60"><RotateCw className="size-5"/></button>
            <button type="button" aria-label="Aspect ratio" onClick={cycleAspect} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/60 text-[10px] font-bold">{fit === "fit" ? "FIT" : fit === "full" ? "CROP" : "FILL"}</button>
            <button type="button" aria-label="Picture settings" onClick={() => { setPictureOpen(v => !v); setAudioOpen(false); setSpeedOpen(false); setSubOpen(false); }} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/60 text-[10px] font-bold">PIC</button>
            <button type="button" aria-label="Playback speed" onClick={() => setSpeed(v => SPEEDS[(SPEEDS.indexOf(v) + 1) % SPEEDS.length] ?? 1)} disabled={locked} className="grid size-11 place-items-center rounded-full bg-black/60 text-xs disabled:opacity-40">{speed}x</button>
            <button type="button" aria-label="Audio only" onClick={() => setAudioOnly(v => !v)} disabled={locked} className={`grid size-11 place-items-center rounded-full bg-black/60 ${audioOnly ? "text-amber-400" : ""}`}><Headphones className="size-5"/></button>
            <button type="button" aria-label="Unavailable player feature" disabled className="grid size-11 place-items-center rounded-full bg-black/30 opacity-30"><ListVideo className="size-5"/></button>
          </div>
        </div>
      </div>
      <div style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingLeft: "max(0.5rem, env(safe-area-inset-left))", paddingRight: "max(0.5rem, env(safe-area-inset-right))" }} className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 transition-opacity duration-300 motion-reduce:transition-none sm:p-3 ${shown || speedOpen || subOpen || audioOpen || pictureOpen ? "opacity-100" : "invisible opacity-0"}`}>
        <div className="flex min-w-0 max-w-[45%] flex-col items-start gap-1">
        </div>
        <div className="pointer-events-auto flex min-w-0 flex-col items-end gap-2">
          {speedOpen ? (
            <div className="rounded-md border border-border bg-background p-1">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => { setSpeed(s); setSpeedOpen(false); }}
                  className={`block w-24 rounded px-2 py-1 text-left text-xs ${s === speed ? "text-primary" : "text-foreground"}`}
                >
                  {s === 1 ? "Normal" : `${s}x`}
                </button>
              ))}
            </div>
          ) : null}
          {audioOpen ? (
            <div className="w-56 rounded-md border border-border bg-background p-1">
              {corsOk ? (
                <div className="mb-1 border-b border-border px-2 pb-2 pt-1">
                  <p className="text-xs text-muted-foreground">Sound ahead of picture? Delay sound</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setAudioDelay((d) => Math.max(0, Math.round((d - 0.1) * 10) / 10))} className="rounded border border-border px-2 text-sm text-foreground">-</button>
                    <span className="text-xs text-foreground">{audioDelay.toFixed(1)}s</span>
                    <button type="button" onClick={() => setAudioDelay((d) => Math.min(3, Math.round((d + 0.1) * 10) / 10))} className="rounded border border-border px-2 text-sm text-foreground">+</button>
                  </div>
                </div>
              ) : null}
              {audioList.length > 1 ? (
                audioList.map((a) => (
                  <button
                    key={a.index}
                    type="button"
                    onClick={() => chooseAudio(a.index)}
                    className={`block w-full rounded px-2 py-1 text-left text-xs ${a.enabled ? "text-primary" : "text-foreground"}`}
                  >
                    {a.label}
                  </button>
                ))
              ) : (
                <p className="px-2 py-1 text-xs text-muted-foreground">
                  This browser shows one language only. Open the film in MX Player or VLC to switch language.
                </p>
              )}
              {externalUrl ? (
                <>
                  <a href={intentFor("com.mxtech.videoplayer.ad")} className="mt-1 block rounded px-2 py-1 text-xs text-foreground">Play in MX Player</a>
                  <a href={intentFor("org.videolan.vlc")} className="block rounded px-2 py-1 text-xs text-foreground">Play in VLC</a>
                </>
              ) : null}
            </div>
          ) : null}
          {pictureOpen ? (
            <div className="rounded-md border border-border bg-background p-1">
              {(Object.keys(PICTURE) as PictureMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setPicture(m); setPictureOpen(false); }}
                  className={`block w-40 rounded px-2 py-1 text-left text-xs ${m === picture ? "text-primary" : "text-foreground"}`}
                >
                  {PICTURE[m].label}
                </button>
              ))}
            </div>
          ) : null}
          {subOpen ? (
            <div className="max-h-64 overflow-y-auto rounded-md border border-border bg-background p-1">
              <button
                type="button"
                onClick={() => chooseSubtitle("off")}
                className={`flex min-h-12 w-full items-center rounded px-4 py-3 text-left text-sm font-semibold touch-manipulation ${subtitle === "off" ? "bg-primary/15 text-primary" : "text-foreground hover:bg-surface"}`}
              >
                Off
              </button>
              <div className="flex min-h-12 items-center gap-2 border-y border-border py-2">
                <button type="button" aria-label="Show subtitles earlier" onClick={() => adjustSubtitleDelay(-0.25)} className="min-h-11 min-w-11 rounded border text-lg touch-manipulation">−</button>
                <span className="flex-1 text-center text-xs" aria-live="polite">Delay: {subtitleDelay.toFixed(2)}s</span>
                <button type="button" aria-label="Show subtitles later" onClick={() => adjustSubtitleDelay(0.25)} className="min-h-11 min-w-11 rounded border text-lg touch-manipulation">+</button>
                <button type="button" onClick={() => adjustSubtitleDelay(-subtitleDelay)} className="min-h-11 rounded px-2 text-xs touch-manipulation">Reset</button>
              </div>
              {tracks.map((t) => (
                <button
                  key={t.lang}
                  type="button"
                  onClick={() => chooseSubtitle(t.lang)}
                  className={`block w-40 rounded px-2 py-1 text-left text-xs ${subtitle === t.lang ? "text-primary" : "text-foreground"}`}
                >
                  {t.label}
                </button>
              ))}
              {onSearchOnline ? (
                <div className="mt-1 border-t border-border pt-1">
                  <button type="button" disabled={onlineLoading} onClick={async () => {
                    setOnlineLoading(true); setOnlineError(null); setOnlineMatches([]); setOnlineSearched(false);
                    try { setOnlineMatches(await onSearchOnline()); setOnlineSearched(true); }
                    catch (error) { setOnlineError(error instanceof Error ? error.message : "Subtitle search failed."); setOnlineSearched(true); }
                    finally { setOnlineLoading(false); }
                  }} className="block w-48 rounded px-2 py-2 text-left text-xs font-semibold text-primary disabled:opacity-50">
                    {onlineLoading ? "Searching…" : "Search online subtitles"}
                  </button>
                  {onlineError ? <p className="max-w-48 px-2 py-1 text-xs text-destructive">{onlineError}</p> : null}
                  {onlineSearched && !onlineLoading && onlineMatches.length === 0 && !onlineError ? (
                    <p className="max-w-48 px-2 py-2 text-xs text-muted-foreground">No matching English subtitles found. Try another search.</p>
                  ) : null}
                  {onlineMatches.map((match) => (
                    <button key={match.fileId} type="button" disabled={onlineLoading} onClick={async () => {
                      setOnlineLoading(true); setOnlineError(null);
                      try { const track = await onDownloadOnline?.(match.fileId); if (track) chooseSubtitle(track.lang); }
                      catch (error) { setOnlineError(error instanceof Error ? error.message : "Subtitle download failed."); }
                      finally { setOnlineLoading(false); }
                    }} className="block w-52 rounded px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface disabled:opacity-50">
                      <span className="block line-clamp-2">{match.release}</span>
                      <span className="text-[10px] text-muted-foreground">{match.downloads.toLocaleString()} downloads{match.hearingImpaired ? " · SDH" : ""}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
