<script lang="ts">
  /**
   * Shot review, feedback v2 (docs/feedback-v2-plan.md, Phase 4): two tabs,
   * Sequencing and Form, each with its score out of 100. Both show the clip
   * (or a grey skeleton when this device has no clip) with a scrubber and the
   * shot's style.
   *  - Sequencing: a timeline (Legs, Hands, Target rows) and a chip per check;
   *    a chip moves the clip to its hand event and shows its sentence.
   *  - Form: keyframe chips; the keyframe's failing faults and standards
   *    (dots and target zones drawn on the body, colored by score), then its
   *    style checks as plain values.
   * Opens on the focus's tab; with Auto, the tab with the worst item.
   *
   * Pose comes from the server-stored skeleton track (every shot, every
   * device); a retained on-device clip renders behind it.
   */
  import { deviceDebugEnabled } from "$lib/shared/debug/debug-mode";
  import { onDestroy, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { useAppServices } from "$lib/shared/config/services-context";
  import { getShotClipStore } from "$lib/shared/media/shot-clip-store";
  import type { ShotRecord, ShotReviewPoses } from "$lib/shared/db/repos";
  import type { StoredShotAnalysis } from "$lib/features/analysis";
  import {
    KEYFRAMES,
    KEYFRAME_NAME,
    type Keyframe,
    type KeyframeTargets,
    type ShotKeyframes,
  } from "basketball-shot-analysis";
  import {
    loadKeyframeTargets,
    type CheckResult,
  } from "$lib/features/scoring/keyframes";
  import {
    STYLE_INFO,
    STYLE_NAME,
    STYLE_NOTE,
    faultKeyframes,
    formRows,
    keyframeBand,
    openingKeyframe,
    openingSequencingCheck,
    openingTab,
    DEFAULT_FOCUS,
    FocusSheet,
    LEAD_LABEL,
    inFocus,
    loadFocus,
    saveFocus,
    type FeedbackFocus,
    scoreBand,
    scoreShot,
    sequencingChip,
    timelineModel,
    type ChipBand,
    type ReviewTab,
  } from "$lib/features/scoring/feedback";
  import type { SequencingCheckId } from "basketball-shot-analysis";
  import { scoreStoredShot } from "./scored-shots";
  import {
    checkGeometry,
    dotStacks,
    nearestOnZone,
    poseIcons,
    type DotStack,
    type Pt,
    type StageZone,
    type Zone,
  } from "./keyframe-overlay";
  import {
    extractClipFramesFromUrl,
    nearestFrame,
    type ClipFrames,
  } from "./clip-frames";
  import { REANALYSIS_UNAVAILABLE } from "./shot-list";
  import { drawSkeleton } from "$lib/shared/ui/pose-skeleton";
  import {
    MIN_VIS,
    computeShotFraming,
    projectWith,
    sourceRect,
    type Framing,
  } from "./framing";

  let { shotId }: { shotId: string } = $props();

  const services = useAppServices();
  const clipStore = getShotClipStore();

  let shot = $state<ShotRecord | null>(null);
  let poses = $state<ShotReviewPoses | null>(null);
  let checks = $state.raw<ShotKeyframes | null>(null);
  let targets = $state.raw<KeyframeTargets | null>(null);
  /** Older shot without a pose track: can't be scored on the keyframe checks. */
  let unavailable = $state(false);
  let current = $state(0);
  let notFound = $state(false);
  let canvas = $state<HTMLCanvasElement | null>(null);
  /** The selected Form check (its zone and measured limbs are drawn). */
  let sel = $state<string | null>(null);
  let sheetOpen = $state(false);
  /** The open tab, and the selected sequencing check. */
  let tab = $state<ReviewTab>("sequencing");
  let seqSel = $state<SequencingCheckId>("seq.set_point");
  let styleInfoOpen = $state(false);
  /** Nothing is laid over the stage's bottom (the scrubber is below it). */
  const controlsH = 0;
  /**
   * The keyframe last tapped: Rise and Set point share a frame in a
   * one-motion shot, so the frame alone can't tell which one is shown.
   */
  let chosenKf = $state<Keyframe | null>(null);

  // Recorded clip of the actual shot (on-device only; absent on other devices).
  let clipUrl = $state<string | null>(null);
  /** The clip's first frame on the pose-frame clock (null: older clip). */
  let clipStartFrameTs = $state<number | null>(null);
  /**
   * The clip decoded once into a frame per pose frame (see clip-frames):
   * scrubbing / playing draw these instead of seeking the <video>, which is
   * slow when a recording has few keyframes (Android Firefox).
   */
  let clipFrames = $state.raw<ClipFrames | null>(null);
  /** Pose frameIndex for each entry of clipFrames. */
  let clipFrameIdx: number[] = [];
  let framesProgress = $state<string | null>(null);
  let clipCanvas = $state<HTMLCanvasElement | null>(null);
  let frameToken = 0;
  /** Video is playing and driving the scrubber. */
  let playing = $state(false);
  let videoEl = $state<HTMLVideoElement | null>(null);
  let videoReady = $state(false);
  let videoSize = $state<{ width: number; height: number } | null>(null);

  // Stage size (CSS px), measured from the layout.
  let stageW = $state(0);
  let stageH = $state(0);

  /**
   * One fixed transform for the whole shot (see ./framing): true proportions,
   * zoomed so the highest and lowest points of the movement are just inside.
   * The source size comes from the clip when there is one, else from the
   * stored pose track, else it's estimated (older shots).
   */
  const framing = $derived.by((): Framing | null => {
    if (!poses || poses.frames.length === 0 || stageW <= 0 || stageH <= 0) {
      return null;
    }
    const source =
      clipUrl && videoReady && videoSize
        ? videoSize
        : poses.width && poses.height
          ? { width: poses.width, height: poses.height }
          : null;
    return computeShotFraming(
      poses.frames,
      // Fit the shot above the controls laid over the stage's bottom.
      { width: stageW, height: Math.max(160, stageH - controlsH) },
      source,
    );
  });
  const videoBox = $derived(framing ? sourceRect(framing) : null);

  const analysis = $derived(
    shot ? (shot.analysis as StoredShotAnalysis) : null,
  );
  /** The scrub range: the whole stored track (it's padded around the shot). */
  const start = $derived(
    poses && poses.frames.length > 0
      ? poses.frames[0]!.frameIndex
      : (analysis?.frameRange.start ?? 0),
  );
  const end = $derived(
    poses && poses.frames.length > 0
      ? poses.frames.at(-1)!.frameIndex
      : (analysis?.frameRange.end ?? 0),
  );
  const frame = $derived(
    poses?.frames.find((f) => f.frameIndex === current) ?? null,
  );

  /** The shot's v2 score: every check counts, whatever the focus. */
  const score = $derived(checks && targets ? scoreShot(checks, targets) : null);
  /** The feedback focus (from the filter until the Phase 5 sheet). */
  let focus = $state.raw<FeedbackFocus>(DEFAULT_FOCUS);
  const chips = $derived(
    score ? score.sequencing.items.map((s) => sequencingChip(s)) : [],
  );
  const seqChip = $derived(chips.find((c) => c.id === seqSel) ?? null);
  const faultKfs = $derived(score ? faultKeyframes(score) : []);

  /** Each keyframe's pose frame (the nearest stored frame). */
  const kfFrame = $derived.by((): Record<Keyframe, number | null> => {
    const out = {} as Record<Keyframe, number | null>;
    for (const k of KEYFRAMES) {
      const at = checks?.keyframes[k];
      if (at === null || at === undefined || !poses?.frames.length) {
        out[k] = null;
        continue;
      }
      let best = poses.frames[0]!.frameIndex;
      for (const f of poses.frames) {
        if (Math.abs(f.frameIndex - at) < Math.abs(best - at))
          best = f.frameIndex;
      }
      out[k] = best;
    }
    return out;
  });
  /** The Form check the player tapped (a row or a dot), not auto-selected. */
  let tapped = $state<string | null>(null);
  function pickCheck(id: string) {
    sel = id;
    tapped = id;
  }
  /**
   * A tapped Form check's own frame, when it was measured off its keyframe's
   * frame (Load depth: at the deepest knee bend; Ball path: where the ball is
   * farthest out). The stage shows that frame, still as the keyframe, so its
   * band is drawn on the pose that was measured. Arriving at a keyframe shows
   * the keyframe's own frame.
   */
  const selFrame = $derived.by((): number | null => {
    if (tab !== "form" || !sel || sel !== tapped || !chosenKf) return null;
    if (!poses?.frames.length) return null;
    const r = score?.form.standards.find((x) => x.id === sel);
    if (!r || r.keyframe !== chosenKf || r.frame === null) return null;
    let best = poses.frames[0]!.frameIndex;
    for (const fr of poses.frames)
      if (Math.abs(fr.frameIndex - r.frame) < Math.abs(best - r.frame))
        best = fr.frameIndex;
    return best === kfFrame[chosenKf] ? null : best;
  });
  /** The keyframe being shown (null between keyframes). */
  const atKeyframe = $derived(
    chosenKf &&
      (kfFrame[chosenKf] === current ||
        (selFrame !== null && selFrame === current))
      ? chosenKf
      : (KEYFRAMES.find((k) => kfFrame[k] === current) ?? null),
  );
  /** The phase the scrubber is in (the last keyframe reached). */
  const phaseNow = $derived.by((): Keyframe => {
    if (atKeyframe) return atKeyframe;
    let p: Keyframe = "setup";
    for (const k of KEYFRAMES) {
      const f = kfFrame[k];
      if (f !== null && current >= f) p = k;
    }
    return p;
  });

  /** The Form standards at a keyframe (drawn on the body). */
  const resultsAt = (k: Keyframe): readonly CheckResult[] =>
    score?.form.standards.filter((r) => r.keyframe === k) ?? [];
  /** The keyframe's worst check (ties: catalog order); null when none enabled. */
  function worstAt(k: Keyframe): CheckResult | null {
    let best: CheckResult | null = null;
    for (const r of resultsAt(k)) {
      if (!best || (r.score ?? -1) > (best.score ?? -1)) best = r;
    }
    return best;
  }
  const BAND_COLOR: Record<ChipBand, string> = {
    green: "#3ddc84",
    yellow: "#ffc24b",
    red: "#ff5c5c",
    style: "#60a5fa",
    none: "#98a2b3",
  };
  const sevColor = (s: number | null) =>
    s === null
      ? BAND_COLOR.none
      : BAND_COLOR[
          s <= 0 ? "green" : Math.ceil(s - 1e-9) >= 4 ? "red" : "yellow"
        ];

  // At a keyframe, the stage follows a tapped check to its own frame, and
  // back to the keyframe's frame for the others.
  let ownShown: number | null = null;
  $effect(() => {
    const target = selFrame;
    const k = chosenKf;
    untrack(() => {
      if (playing || !k || tab !== "form") return;
      const here =
        current === kfFrame[k] || (ownShown !== null && current === ownShown);
      if (!here) return;
      const f = target ?? kfFrame[k];
      if (f !== null && current !== f) current = f;
      ownShown = target;
    });
  });

  // Arriving at a keyframe selects its worst check.
  $effect(() => {
    const k = atKeyframe;
    void score;
    untrack(() => {
      if (!k) return;
      if (!sel || !resultsAt(k).some((r) => r.id === sel)) {
        sel = worstAt(k)?.id ?? null;
      }
    });
  });

  /** Stick figures of the player's own pose at each keyframe. */
  const icons = $derived.by(() => {
    if (!poses || !checks) return KEYFRAMES.map(() => null);
    const lm = KEYFRAMES.map((k) => {
      const f = kfFrame[k];
      return f === null
        ? null
        : (poses!.frames.find((p) => p.frameIndex === f)?.landmarks ?? null);
    });
    return poseIcons(lm, checks.xScale, checks.nearSide);
  });

  $effect(() => {
    void load(shotId);
  });

  async function load(id: string) {
    const [s, p, t, player, fo] = await Promise.all([
      services.repos.shot.get(id),
      services.repos.shot.getPoses(id),
      loadKeyframeTargets(),
      services.repos.player.getFirst(),
      loadFocus(services.repos.settings),
    ]);
    if (!s) {
      notFound = true;
      return;
    }
    const hand = player?.shootingHand ?? "right";
    // Older shots get their keyframe checks computed from the pose track here.
    const scored = await scoreStoredShot(services.repos.shot, s, hand, t, p);
    shot = scored.record;
    poses = p;
    targets = t;
    focus = fo;
    checks = (scored.record.analysis as StoredShotAnalysis).keyframes ?? null;
    unavailable = checks === null;
    const frames = p?.frames ?? [];
    current = frames[0]?.frameIndex ?? s.analysis.frameRange.start;
    // Open on the focus's tab (Auto: the worst item's), at its worst item.
    const sc = scored.score;
    if (sc) {
      chosenKf = openingKeyframe(sc, fo);
      seqSel = openingSequencingCheck(sc, fo);
      tab = openingTab(sc, fo);
    } else {
      chosenKf = "setup";
      tab = "form";
    }
    if (tab === "form") current = nearestPoseFrame(checks?.keyframes[chosenKf]);
    else
      current = nearestPoseFrame(
        sc?.sequencing.items.find((i) => i.id === seqSel)?.handFrame,
      );
    void loadClip(id);
  }

  /** The stored pose frame nearest a (fractional) source frame. */
  function nearestPoseFrame(at: number | null | undefined): number {
    const frames = poses?.frames ?? [];
    if (!frames.length) return current;
    if (at === null || at === undefined) return frames[0]!.frameIndex;
    return frames.reduce((b, f) =>
      Math.abs(f.frameIndex - at) < Math.abs(b.frameIndex - at) ? f : b,
    ).frameIndex;
  }

  /** Seconds on the shot's clock for a (fractional) source frame. */
  function timeOf(frame: number): number {
    const frames = poses?.frames ?? [];
    const fps = poses?.fps || 30;
    const a = frames[0];
    const b = frames.at(-1);
    if (!a || !b || typeof a.t !== "number" || typeof b.t !== "number")
      return frame / fps;
    const per =
      b.frameIndex > a.frameIndex
        ? (b.t - a.t) / (b.frameIndex - a.frameIndex)
        : 1000 / fps;
    return (a.t + (frame - a.frameIndex) * per) / 1000;
  }

  const timeline = $derived(
    score && poses ? timelineModel(score.sequencing.items, timeOf) : null,
  );
  /** The playhead on the timeline (s from its start). */
  const playheadT = $derived(timeline ? timeOf(current) - timeline.start : 0);

  function goTo(k: Keyframe) {
    const f = kfFrame[k];
    if (f === null) return;
    stopPlaying();
    chosenKf = k;
    current = f;
    sel = worstAt(k)?.id ?? null;
    tapped = null;
  }

  /** A sequencing chip: select it and move the clip to its hand event. */
  function selectSeq(id: SequencingCheckId) {
    stopPlaying();
    seqSel = id;
    const c = chips.find((x) => x.id === id);
    if (c?.handFrame !== null && c?.handFrame !== undefined)
      current = nearestPoseFrame(c.handFrame);
  }

  function selectTab(t: ReviewTab) {
    if (tab === t) return;
    tab = t;
    if (t === "form") goTo(chosenKf ?? "setup");
    else selectSeq(seqSel);
  }

  function stopPlaying() {
    if (playing) {
      videoEl?.pause();
      playing = false;
    }
  }

  /** The focus sheet's change: saved at once (shared with practice). */
  function changeFocus(next: FeedbackFocus) {
    focus = next;
    void saveFocus(services.repos.settings, next);
  }

  function openSheet() {
    sheetOpen = true;
  }

  /** The header's sub line: "Dec 4 · 6:42 PM". */
  function whenText(ms: number): string {
    const d = new Date(ms);
    const day = d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    const time = d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
    return `${day} · ${time}`;
  }

  function markerLeft(f: number): number {
    const span = Math.max(end - start, 1);
    return ((f - start) / span) * 100;
  }

  async function loadClip(id: string) {
    revokeClip();
    videoReady = false;
    const clip = await clipStore.get(id).catch(() => null);
    clipInfo = null;
    clipChecked = false;
    clipFrames = null;
    framesProgress = null;
    frameToken++;
    mediaEvents = [];
    if (clip) {
      clipStartFrameTs = clip.startFrameTs;
      clipMeta = { mime: clip.mime || clip.blob.type, bytes: clip.blob.size };
      clipUrl = URL.createObjectURL(clip.blob);
    }
    clipChecked = true;
  }

  /**
   * Recorded WebM (MediaRecorder) carries no duration or seek index, so
   * browsers report `duration = Infinity` and some (Firefox) won't seek or
   * play from an arbitrary point until the file has been scanned. Seeking far
   * past the end forces that scan; then back to the start before enabling
   * scrubbing.
   */
  async function prepareVideo(v: HTMLVideoElement): Promise<void> {
    if (!isFinite(v.duration) || v.duration === 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, 4000);
        function done() {
          clearTimeout(timer);
          v.removeEventListener("durationchange", onChange);
          v.removeEventListener("seeked", onChange);
          resolve();
        }
        function onChange() {
          if (isFinite(v.duration) && v.duration > 0) done();
        }
        v.addEventListener("durationchange", onChange);
        v.addEventListener("seeked", onChange);
        try {
          v.currentTime = 1e7;
        } catch {
          done();
        }
      });
      try {
        v.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    readClipInfo(v);
    videoReady = true;
    void buildClipFrames();
  }

  /** Decode the clip into one frame per pose frame (once per shot). */
  async function buildClipFrames(): Promise<void> {
    const p = poses;
    if (!p || p.frames.length === 0) return;
    const idx = p.frames.map((f) => f.frameIndex);
    const times = idx.map((i) => videoTimeFor(i));
    if (times.some((t) => t === null)) return; // no timing: keep seeking
    // Once per clip (the player's load events can fire again).
    if (!clipUrl || clipFrames || framesProgress) return;
    const url = clipUrl;
    const token = ++frameToken;
    framesProgress = `Preparing video… 0/${idx.length}`;
    const frames = await extractClipFramesFromUrl(url, times as number[], {
      cancelled: () => token !== frameToken,
      onProgress: (d, n) => {
        if (token === frameToken) framesProgress = `Preparing video… ${d}/${n}`;
      },
    });
    if (token !== frameToken) return;
    framesProgress = null;
    if (frames.some((f) => f !== null)) {
      clipFrameIdx = idx;
      clipFrames = frames;
    }
  }

  /** Clip size/format and what the browser can seek in it (diagnostics). */
  let clipMeta = $state<{ mime: string; bytes: number } | null>(null);
  let clipInfo = $state<{
    duration: number;
    seekableEnd: number;
    expectedEnd: number | null;
  } | null>(null);
  function readClipInfo(v: HTMLVideoElement) {
    const sk = v.seekable;
    const lastT = poses?.frames.at(-1)?.t;
    clipInfo = {
      duration: v.duration,
      seekableEnd: sk && sk.length > 0 ? sk.end(sk.length - 1) : 0,
      expectedEnd:
        clipStartFrameTs !== null && typeof lastT === "number"
          ? (lastT - clipStartFrameTs) / 1000
          : null,
    };
  }
  /** The clip can't reach the shot's frames (shown so it can be reported). */
  const clipProblem = $derived(
    !!clipInfo &&
      (!isFinite(clipInfo.duration) ||
        clipInfo.seekableEnd <= 0 ||
        (clipInfo.expectedEnd !== null &&
          clipInfo.duration + 0.5 < clipInfo.expectedEnd)),
  );
  // Debug mode (`?debug=on`, remembered across pages): the video panel.
  const debugVideo = $derived(deviceDebugEnabled(page.url));
  const showClipInfo = $derived(clipProblem || debugVideo);

  // ---- ?debug=video: everything needed to diagnose playback on a device ----
  /** Whether the clip store was checked, and found nothing. */
  let clipChecked = $state(false);
  let mediaEvents = $state<string[]>([]);
  let mediaState = $state("");
  const MEDIA_EVENTS = [
    "loadstart",
    "loadedmetadata",
    "loadeddata",
    "durationchange",
    "canplay",
    "canplaythrough",
    "seeking",
    "seeked",
    "play",
    "playing",
    "pause",
    "waiting",
    "stalled",
    "suspend",
    "ended",
    "error",
    "emptied",
  ] as const;
  function readMediaState(v: HTMLVideoElement): string {
    const range = (r: TimeRanges) =>
      Array.from(
        { length: r.length },
        (_, i) => `${r.start(i).toFixed(2)}–${r.end(i).toFixed(2)}`,
      ).join(",") || "none";
    const q = v.getVideoPlaybackQuality?.();
    return [
      `readyState ${v.readyState}, networkState ${v.networkState}`,
      `error ${v.error ? `${v.error.code} ${v.error.message || ""}` : "none"}`,
      `size ${v.videoWidth}×${v.videoHeight}`,
      `time ${v.currentTime.toFixed(2)} / ${isFinite(v.duration) ? v.duration.toFixed(2) : String(v.duration)}`,
      `seekable ${range(v.seekable)}, buffered ${range(v.buffered)}`,
      `frames decoded ${q ? `${q.totalVideoFrames} (dropped ${q.droppedVideoFrames})` : "n/a"}`,
    ].join(" · ");
  }
  $effect(() => {
    const v = videoEl;
    if (!v || !debugVideo) return;
    const on = (e: Event) => {
      // The first events (how the clip loaded) and the latest (what it's
      // doing now); decoding fires many in between.
      const all = [
        ...mediaEvents.filter((x) => x !== "…"),
        `${(performance.now() / 1000).toFixed(2)}s ${e.type}`,
      ];
      mediaEvents =
        all.length > 32 ? [...all.slice(0, 8), "…", ...all.slice(-23)] : all;
      mediaState = readMediaState(v);
    };
    for (const t of MEDIA_EVENTS) v.addEventListener(t, on);
    mediaState = readMediaState(v);
    const tick = setInterval(() => (mediaState = readMediaState(v)), 1000);
    return () => {
      for (const t of MEDIA_EVENTS) v.removeEventListener(t, on);
      clearInterval(tick);
    };
  });
  function debugText(): string {
    return [
      `ShotCoach video debug — shot ${shotId}`,
      `browser: ${navigator.userAgent}`,
      clipUrl
        ? `clip: ${clipMeta?.mime || "?"}, ${clipMeta ? (clipMeta.bytes / 1e6).toFixed(2) : "?"} MB, startFrameTs ${clipStartFrameTs ?? "none"}`
        : clipChecked
          ? "clip: none stored for this shot on this device"
          : "clip: not checked yet",
      clipInfo
        ? `prepared: duration ${fmtSec(clipInfo.duration)}, seekable to ${fmtSec(clipInfo.seekableEnd)}, shot ends at ${clipInfo.expectedEnd !== null ? fmtSec(clipInfo.expectedEnd) : "?"}`
        : "prepared: no (metadata never loaded)",
      `ready for scrubbing: ${videoReady}`,
      `frames decoded for review: ${clipFrames ? `${clipFrames.filter((f) => f).length}/${clipFrames.length}` : (framesProgress ?? "no")}`,
      `media: ${mediaState || "–"}`,
      `events: ${mediaEvents.join(", ") || "none"}`,
      `pose frames: ${poses?.frames.length ?? 0}, timed: ${poses?.frames.some((f) => typeof f.t === "number") ?? false}`,
    ].join("\n");
  }
  let copied = $state(false);
  async function copyDebug() {
    try {
      await navigator.clipboard.writeText(debugText());
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* clipboard blocked: the text is shown below */
    }
  }
  function fmtSec(n: number): string {
    return isFinite(n) ? `${n.toFixed(1)} s` : "unknown";
  }

  function revokeClip() {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = null;
  }

  onDestroy(() => {
    frameToken++;
    revokeClip();
  });

  /**
   * Video time (s) for a pose frame. Exact when the clip's start and the
   * frame's capture time are both known (same clock); older clips fall back
   * to spreading the shot across the clip.
   */
  function videoTimeFor(frameIndex: number): number | null {
    const f = poses?.frames.find((p) => p.frameIndex === frameIndex);
    if (clipStartFrameTs !== null && typeof f?.t === "number") {
      return Math.max(0, (f.t - clipStartFrameTs) / 1000);
    }
    const v = videoEl;
    if (!v || !v.duration || !isFinite(v.duration)) return null;
    const span = Math.max(end - start, 1);
    return Math.min(1, Math.max(0, (frameIndex - start) / span)) * v.duration;
  }

  /** The pose frame shown at a video time (inverse of videoTimeFor). */
  function frameAtTime(seconds: number): number {
    if (!poses) return start;
    let best = start;
    let bestErr = Infinity;
    for (const f of poses.frames) {
      const vt = videoTimeFor(f.frameIndex);
      if (vt === null) continue;
      const err = Math.abs(vt - seconds);
      if (err < bestErr) {
        bestErr = err;
        best = f.frameIndex;
      }
    }
    return best;
  }

  const exactSync = $derived(
    clipStartFrameTs !== null &&
      !!poses?.frames.some((f) => typeof f.t === "number"),
  );

  // Scrubbing seeks the clip to the shown pose frame (unless the video is
  // playing — then the video drives the scrubber).
  $effect(() => {
    const v = videoEl;
    const c = current;
    // Not while frames are being decoded (it would disturb the decode) or
    // once they're ready (they're drawn instead).
    if (!v || !videoReady || playing || clipFrames || framesProgress) return;
    const t = videoTimeFor(c);
    if (t === null) return;
    try {
      v.currentTime = t;
    } catch {
      /* seeking not ready */
    }
  });

  async function togglePlay() {
    const v = videoEl;
    if (!v) return;
    if (playing) {
      v.pause();
      playing = false;
      return;
    }
    if (clipFrames && poses) {
      playFrames();
      return;
    }
    if (current >= end) current = start;
    const t = videoTimeFor(current);
    if (t !== null) v.currentTime = t;
    playing = true;
    try {
      await v.play();
    } catch {
      playing = false;
      return;
    }
    const tick = () => {
      if (!playing || !videoEl) return;
      current = frameAtTime(videoEl.currentTime);
      if (videoEl.ended || current >= end) {
        videoEl.pause();
        playing = false;
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Play by stepping through the decoded frames at the pose frames' times. */
  function playFrames(): void {
    const frs = poses!.frames;
    if (current >= end) current = start;
    let k = Math.max(
      0,
      frs.findIndex((f) => f.frameIndex === current),
    );
    const tOf = (i: number) => frs[i]!.t ?? (frs[i]!.frameIndex * 1000) / 30;
    const t0 = tOf(k);
    const s0 = performance.now();
    playing = true;
    const tick = () => {
      if (!playing) return;
      const target = t0 + (performance.now() - s0);
      while (k < frs.length - 1 && tOf(k + 1) <= target) k++;
      current = frs[k]!.frameIndex;
      if (k >= frs.length - 1) {
        playing = false;
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Draw the decoded frame for the shown pose frame.
  $effect(() => {
    const c = clipCanvas;
    const frames = clipFrames;
    const box = videoBox;
    const cur = current;
    if (!c || !frames || !box) return;
    let k = clipFrameIdx.indexOf(cur);
    if (k < 0) k = clipFrameIdx.findIndex((i) => i > cur) - 1;
    const f = nearestFrame(frames, Math.max(0, k));
    const dpr =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    c.width = Math.round(box.width * dpr);
    c.height = Math.round(box.height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx || !f) return;
    ctx.drawImage(f.canvas, 0, 0, c.width, c.height);
    c.dataset.frameVideoTime = f.time.toFixed(3);
  });

  /** The stacks drawn on the last frame (stage px), for tapping. */
  let stacks: DotStack[] = [];
  function toStageZone(z: Zone, P: (l: Pt) => Pt): StageZone {
    if (z.kind === "wedge") return { kind: "poly", pts: z.pts.map(P) };
    const a = P({ x: z.x, y: z.y });
    const b = P({ x: z.x + z.w, y: z.y + z.h });
    return { kind: "rect", x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  function drawZone(
    ctx: CanvasRenderingContext2D,
    z: StageZone,
    kind: Zone["kind"],
    on: boolean,
  ) {
    ctx.lineWidth = on ? 2.5 : 1;
    ctx.setLineDash(on ? [] : [4, 3]);
    ctx.strokeStyle = on ? "#ffffff" : "rgb(150 190 255 / 45%)";
    ctx.fillStyle = on
      ? kind === "box"
        ? "rgb(36 84 200 / 82%)"
        : "rgb(64 132 255 / 50%)"
      : "rgb(56 120 235 / 13%)";
    if (z.kind === "poly") {
      ctx.beginPath();
      z.pts.forEach((p, i) =>
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(z.x, z.y, z.w, z.h);
      ctx.strokeRect(z.x, z.y, z.w, z.h);
    }
    ctx.setLineDash([]);
  }

  function arrow(ctx: CanvasRenderingContext2D, a: Pt, b: Pt) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.strokeStyle = "#fff";
    ctx.fillStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x + Math.cos(ang) * 11, a.y + Math.sin(ang) * 11);
    ctx.lineTo(b.x - Math.cos(ang) * 6, b.y - Math.sin(ang) * 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang - 0.45) * 9, b.y - Math.sin(ang - 0.45) * 9);
    ctx.lineTo(b.x - Math.cos(ang + 0.45) * 9, b.y - Math.sin(ang + 0.45) * 9);
    ctx.closePath();
    ctx.fill();
  }

  $effect(() => {
    const c = canvas;
    const f = frame;
    const fr = framing;
    const k = atKeyframe;
    const shotChecks = checks;
    const results = k ? resultsAt(k) : [];
    const pick = sel;
    const onSeq = tab === "sequencing";
    const chip = seqChip;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = stageW || 300;
    const h = stageH || 400;
    const dpr =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    stacks = [];
    c.dataset.zone = "";
    c.dataset.stacks = "";
    if (!f || !fr) return;

    const lm = f.landmarks;
    const project = projectWith(fr);
    // Test/debug hook: where this frame's visible joints landed on the stage.
    const vis = lm.filter((l) => l.visibility >= MIN_VIS).map(project);
    if (vis.length > 0) {
      c.dataset.frameBox = JSON.stringify({
        top: Math.min(...vis.map((q) => q.y)),
        bottom: Math.max(...vis.map((q) => q.y)),
        left: Math.min(...vis.map((q) => q.x)),
        right: Math.max(...vis.map((q) => q.x)),
      });
    }

    // No clip on this device: a grey skeleton stands in for the video.
    if (!clipUrl) {
      drawSkeleton(ctx, lm, w, h, {
        strokeStyle: "rgb(170 178 192 / 75%)",
        jointStyle: "rgb(170 178 192 / 0%)",
        lineWidth: 3,
        jointRadius: 0,
        project,
      });
    }
    // Sequencing: the hands (shooting wrist) colored by the selected check,
    // and the knee, on every frame.
    if (onSeq) {
      if (!shotChecks) return;
      const right = shotChecks.shootingSide === "right";
      const wrist = lm[right ? 16 : 15];
      const knee = lm[right ? 26 : 25];
      const dot = (l: typeof wrist, color: string) => {
        if (!l || l.visibility < 0.05) return;
        const q = project(l);
        ctx.fillStyle = "#0f1115";
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 7.5, 0, 7);
        ctx.fill();
      };
      dot(knee, BAND_COLOR.none);
      dot(wrist, BAND_COLOR[chip?.band ?? "none"]);
      return;
    }
    if (!k || !shotChecks || results.length === 0) return;

    const geo = checkGeometry(lm, shotChecks, results);
    const P = (p: Pt) => project(p);
    const selGeo = pick ? geo[pick] : undefined;
    // Zones: the others faint, the selected one bright and on top.
    const seen: string[] = [];
    for (const r of results) {
      const z = geo[r.id]?.zone;
      if (!z || r.id === pick) continue;
      const key = JSON.stringify(z);
      if (
        seen.includes(key) ||
        (selGeo?.zone && JSON.stringify(selGeo.zone) === key)
      )
        continue;
      seen.push(key);
      drawZone(ctx, toStageZone(z, P), z.kind, false);
    }
    const selZone = selGeo?.zone ? toStageZone(selGeo.zone, P) : null;
    if (selGeo?.zone && selZone) drawZone(ctx, selZone, selGeo.zone.kind, true);
    c.dataset.zone = selGeo?.zone?.kind ?? "";

    // The spine line (always), and the selected check's measured limbs.
    const back = Object.values(geo).find((g) => g.joint === "shoulders");
    if (back && back.limbs.length === 2) {
      const [a, b] = back.limbs.map(P) as [Pt, Pt];
      ctx.strokeStyle = "rgb(255 255 255 / 55%)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    if (selGeo && selGeo.limbs.length > 1) {
      const pts = selGeo.limbs.map(P);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      ctx.fillStyle = "#fff";
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, 7);
        ctx.fill();
      }
    }

    // Dots: stacks per joint (worst first); the selected one ringed, on top.
    const byId = new Map(results.map((r) => [r.id, r]));
    stacks = dotStacks(
      results
        .filter((r) => geo[r.id]?.dot)
        .map((r) => ({ id: r.id, at: P(geo[r.id]!.dot!), score: r.score })),
    );
    const posOf = (id: string): Pt | null => {
      for (const s of stacks) {
        const i = s.ids.indexOf(id);
        if (i >= 0) return s.pos[i]!;
      }
      return null;
    };
    const sp = pick ? posOf(pick) : null;
    if (sp && selZone) {
      const t = nearestOnZone(selZone, sp);
      if (t && Math.hypot(t.x - sp.x, t.y - sp.y) > 12) arrow(ctx, sp, t);
    }
    for (const s of stacks) {
      const order = s.ids
        .map((_, i) => i)
        .sort((a, b) => Number(s.ids[a] === pick) - Number(s.ids[b] === pick));
      for (const i of order) {
        const p = s.pos[i]!;
        const id = s.ids[i]!;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = sevColor(byId.get(id)?.score ?? null);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6.5, 0, 7);
        ctx.fill();
        if (id === pick) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 13, 0, 7);
          ctx.stroke();
        }
      }
      if (s.ids.length > 1) {
        const p = s.pos[s.ids.length - 1]!;
        ctx.fillStyle = "#10131a";
        ctx.beginPath();
        ctx.arc(p.x + 9, p.y - 9, 6.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "700 9px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(s.ids.length), p.x + 9, p.y - 8.5);
      }
    }
    // Test hook: each joint's checks and where its stack sits (stage px).
    c.dataset.stacks = JSON.stringify(
      stacks.map((s) => ({ ids: s.ids, x: s.at.x, y: s.at.y })),
    );
  });

  /** Tapping a dot selects its check (a stack: the next one in it). */
  function onStageTap(e: MouseEvent) {
    if (!canvas || !atKeyframe || tab !== "form") return;
    const r = canvas.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    let best: DotStack | null = null;
    let bd = Infinity;
    for (const st of stacks) {
      const d = Math.min(
        ...st.pos.map((q) => Math.hypot(q.x - p.x, q.y - p.y)),
      );
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    if (!best || bd > 28) return;
    const i = sel ? best.ids.indexOf(sel) : -1;
    pickCheck(best.ids[(i + 1) % best.ids.length]!);
  }
</script>

<main class="review" data-testid="shot-review">
  <header>
    <button
      class="back"
      data-testid="shot-review-back"
      aria-label="Back"
      onclick={() =>
        history.length > 1 ? history.back() : goto(`/shots${page.url.search}`)}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"><path d="M12.5 4 6.5 10l6 6" /></svg
      >
    </button>
    <div class="title">
      <h1>Shot review</h1>
      {#if shot}<span class="sub" data-testid="review-when"
          >{whenText(shot.createdAt)}</span
        >{/if}
    </div>
    <button class="pill" data-testid="review-filter" onclick={openSheet}>
      Focus: {LEAD_LABEL[focus.lead]}
    </button>
  </header>

  {#if notFound}
    <p class="dim" data-testid="shot-review-missing">Shot not found.</p>
  {:else if shot && (score || unavailable)}
    {#if score}
      <div class="tabs" role="tablist" aria-label="Review">
        {#each [["sequencing", "Sequencing", score.sequencing.score], ["form", "Form", score.form.score]] as const as [t, label, sc] (t)}
          <button
            role="tab"
            id="review-tab-{t}"
            aria-selected={tab === t}
            aria-controls="review-panel"
            class:on={tab === t}
            data-testid="review-tab-{t}"
            onclick={() => selectTab(t)}
          >
            {label}
            <span
              class="tab-score"
              data-testid="review-score-{t}"
              data-band={scoreBand(sc) ?? "none"}
              >{sc === null ? "–" : sc.toFixed(1)}</span
            >
          </button>
        {/each}
      </div>
    {/if}

    <div
      class="stage"
      bind:clientWidth={stageW}
      bind:clientHeight={stageH}
      data-testid="review-stage"
    >
      {#if clipUrl}
        <video
          bind:this={videoEl}
          class="clip"
          src={clipUrl}
          muted
          playsinline
          preload="auto"
          data-testid="review-video"
          data-start-frame-ts={clipStartFrameTs ?? ""}
          data-exact-sync={exactSync}
          style={videoBox
            ? `left:${videoBox.left}px;top:${videoBox.top}px;width:${videoBox.width}px;height:${videoBox.height}px`
            : ""}
          onloadedmetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) {
              videoSize = { width: v.videoWidth, height: v.videoHeight };
            }
            void prepareVideo(v);
          }}
        ></video>
        {#if clipFrames}
          <canvas
            bind:this={clipCanvas}
            class="clip"
            data-testid="review-clip-frames"
            style={videoBox
              ? `left:${videoBox.left}px;top:${videoBox.top}px;width:${videoBox.width}px;height:${videoBox.height}px`
              : ""}
          ></canvas>
        {/if}
      {/if}
      {#if poses && poses.frames.length > 0}
        <canvas
          bind:this={canvas}
          class="skeleton"
          data-testid="review-skeleton"
          data-keyframe={atKeyframe ?? ""}
          data-fit-height={Math.max(160, stageH - controlsH)}
          data-selected={tab === "form" ? (sel ?? "") : seqSel}
          data-framing={framing
            ? JSON.stringify({
                scale: framing.scale,
                offsetX: framing.offsetX,
                offsetY: framing.offsetY,
                aspect: framing.aspect,
              })
            : ""}
          data-approximate={framing?.approximate ?? false}
          data-frame-t={frame?.t ?? ""}
          onclick={onStageTap}
        ></canvas>
        {#if framing?.approximate}
          <span class="approx" data-testid="review-approx-framing"
            >Approximate framing (older shot)</span
          >
        {/if}
      {:else if !clipUrl}
        <p class="dim no-poses" data-testid="review-no-poses">
          No pose data stored for this shot.
        </p>
      {/if}

      {#if score && poses && poses.frames.length > 0}
        <span class="badge" data-testid="review-badge"
          >{tab === "form"
            ? atKeyframe
              ? KEYFRAME_NAME[atKeyframe]
              : KEYFRAME_NAME[phaseNow]
            : (seqChip?.name ?? "")}</span
        >
      {/if}
      {#if clipUrl}
        <button
          class="play"
          data-testid="review-play"
          aria-label={playing ? "Pause video" : "Play video"}
          disabled={!videoReady || framesProgress !== null}
          onclick={() => void togglePlay()}
        >
          {#if playing}
            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor"
              ><rect x="5" y="4" width="3.5" height="12" rx="1" /><rect
                x="11.5"
                y="4"
                width="3.5"
                height="12"
                rx="1"
              /></svg
            >
          {:else}
            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor"
              ><path d="M6 4l10 6-10 6z" /></svg
            >
          {/if}
        </button>
      {/if}
    </div>

    {#if poses && poses.frames.length > 0}
      <div class="scrubber">
        <div class="track">
          {#each KEYFRAMES as k (k)}
            {#if kfFrame[k] !== null}
              <span
                class="tick"
                class:fault={faultKfs.includes(k)}
                data-testid="review-tick-{k}"
                data-fault={faultKfs.includes(k)}
                style="left:{markerLeft(kfFrame[k]!)}%"
                title={KEYFRAME_NAME[k]}
              ></span>
            {/if}
          {/each}
        </div>
        <input
          type="range"
          min={start}
          max={end}
          oninput={() => stopPlaying()}
          bind:value={current}
          data-testid="review-scrubber"
          aria-label="Scrub shot"
        />
      </div>
    {/if}

    {#if score}
      <div class="style-row">
        <span class="style-chip" data-testid="review-style"
          >Style: <b>{score.style ? STYLE_NAME[score.style] : "not measured"}</b
          ></span
        >
        <button
          class="info"
          data-testid="review-style-info-toggle"
          aria-label="About shot styles"
          aria-expanded={styleInfoOpen}
          onclick={() => (styleInfoOpen = !styleInfoOpen)}>i</button
        >
      </div>
      {#if styleInfoOpen}
        <div class="card style-info" data-testid="review-style-info">
          {#each STYLE_INFO as s (s.style)}
            <p class:on={s.style === score.style}>
              <b>{STYLE_NAME[s.style]}</b>: {s.text}
            </p>
          {/each}
          <p class="dim">{STYLE_NOTE}</p>
        </div>
      {/if}

      <div
        class="panel"
        id="review-panel"
        role="tabpanel"
        aria-labelledby="review-tab-{tab}"
        data-testid="review-panel-{tab}"
      >
        {#if tab === "sequencing"}
          {#if timeline}
            {@const pct = (t: number) => (t / timeline.duration) * 100}
            <div class="card timeline" data-testid="review-timeline">
              <div class="tl-row">
                <span class="tl-label">LEGS</span>
                <div class="tl-track">
                  {#each timeline.legs as e (e.id)}
                    <span
                      class="tl-leg"
                      class:on={e.id === seqSel}
                      style="left:{pct(e.t)}%"
                    ></span>
                  {/each}
                </div>
              </div>
              <div class="tl-row">
                <span class="tl-label">HANDS</span>
                <div class="tl-track">
                  {#each timeline.hands as e (e.id)}
                    <button
                      class="tl-hand"
                      class:on={e.id === seqSel}
                      style="left:{pct(e.t)}%;background:{BAND_COLOR[e.band]}"
                      aria-label={chips.find((c) => c.id === e.id)?.name}
                      tabindex="-1"
                      onclick={() => selectSeq(e.id)}
                    ></button>
                  {/each}
                </div>
              </div>
              <div class="tl-row">
                <span class="tl-label">TARGET</span>
                <div class="tl-track">
                  {#each timeline.zones as z (z.id)}
                    <span
                      class="tl-zone"
                      class:on={z.id === seqSel}
                      class:style={!z.scored}
                      style="left:{pct(z.from)}%;width:{Math.max(
                        1,
                        pct(z.to) - pct(z.from),
                      )}%"
                    ></span>
                  {/each}
                </div>
              </div>
              <span
                class="tl-playhead"
                data-testid="review-playhead"
                style="left:calc(64px + (100% - 76px) * {Math.min(
                  1,
                  Math.max(0, playheadT / timeline.duration),
                )})"
              ></span>
            </div>
          {/if}
          <div class="chips" role="group" aria-label="Sequencing checks">
            {#each chips as c (c.id)}
              {@const off =
                c.kind === "standard" && !inFocus(focus, "sequencing", c.id)}
              <button
                class="chip"
                class:on={c.id === seqSel}
                class:off
                data-testid="review-seq-chip-{c.id}"
                data-band={c.band}
                data-focus={off ? "off" : "on"}
                aria-pressed={c.id === seqSel}
                onclick={() => selectSeq(c.id)}
              >
                <span
                  class="dot"
                  style="background:{BAND_COLOR[off ? 'none' : c.band]}"
                ></span>
                <span class="cn">{c.name}</span>
                <small>{c.label}</small>
              </button>
            {/each}
          </div>
          {#if seqChip}
            <div
              class="card detail"
              data-testid="review-seq-detail"
              data-band={seqChip.band}
            >
              <p class="sentence" data-testid="review-seq-sentence">
                {seqChip.sentence}
              </p>
              <p class="dim">{seqChip.explanation}</p>
            </div>
          {/if}
        {:else}
          <div class="kfs" role="group" aria-label="Keyframes">
            {#each KEYFRAMES as k, i (k)}
              {@const ic = icons[i]}
              {@const b = keyframeBand(score, k)}
              <button
                class="kf"
                class:on={atKeyframe === k}
                disabled={kfFrame[k] === null}
                data-testid="review-icon-{k}"
                data-fault={faultKfs.includes(k)}
                data-band={b ?? "none"}
                aria-pressed={atKeyframe === k}
                onclick={() => goTo(k)}
              >
                {#if ic}
                  <svg viewBox="0 0 40 44" aria-hidden="true">
                    <circle cx={ic.head.x} cy={ic.head.y} r="3.4" />
                    {#each ic.lines as [a, bb], j (j)}
                      <line x1={a.x} y1={a.y} x2={bb.x} y2={bb.y} />
                    {/each}
                  </svg>
                {/if}
                <span class="kn">{KEYFRAME_NAME[k]}</span>
                {#if b}<span class="mark" style="background:{BAND_COLOR[b]}"
                  ></span>{/if}
              </button>
            {/each}
          </div>
          {#if atKeyframe}
            {@const rows = formRows(score, atKeyframe)}
            <div class="card rows" data-testid="review-rows">
              {#each rows as r (r.id)}
                {@const off =
                  (r.kind === "standard" && !inFocus(focus, "form", r.id)) ||
                  (r.kind === "fault" && !focus.faults)}
                <div class="item" class:off data-focus={off ? "off" : "on"}>
                  {#if r.kind === "standard"}
                    <button
                      class="row"
                      class:on={r.id === sel}
                      data-testid="review-row-{r.id}"
                      data-kind={r.kind}
                      data-band={r.band ?? "none"}
                      aria-pressed={r.id === sel}
                      onclick={() => pickCheck(r.id)}
                    >
                      <span
                        class="dot"
                        style="background:{BAND_COLOR[
                          off ? 'none' : (r.band ?? 'none')
                        ]}"
                      ></span>
                      <span class="rl">{r.label}</span>
                      <span class="rv">{r.value}</span>
                    </button>
                  {:else}
                    <div
                      class="row"
                      class:fault={r.kind === "fault"}
                      data-testid="review-row-{r.id}"
                      data-kind={r.kind}
                      data-band={r.band ?? "none"}
                    >
                      {#if r.kind === "fault"}<span class="flag">FAULT</span
                        >{:else}<span class="dot hollow"></span>{/if}
                      <span class="rl">{r.label}</span>
                      <span class="rv">{r.value}</span>
                    </div>
                  {/if}
                  {#if r.hint}<p class="hint" data-testid="review-hint-{r.id}">
                      {r.hint}
                    </p>{/if}
                </div>
              {/each}
              {#if rows.length === 0}<p class="dim">
                  Nothing measured here.
                </p>{/if}
            </div>
          {:else}
            <p class="dim between">
              Between keyframes: tap one to see its checks.
            </p>
          {/if}
        {/if}
        <p class="legend" aria-hidden="true">
          <span><i style="background:{BAND_COLOR.green}"></i>0 in zone</span>
          <span><i style="background:{BAND_COLOR.yellow}"></i>1–3 close</span>
          <span><i style="background:{BAND_COLOR.red}"></i>4+ far</span>
        </p>
      </div>
    {/if}

    <div class="below">
      {#if unavailable}
        <p class="dim" data-testid="review-reanalysis-unavailable">
          {REANALYSIS_UNAVAILABLE}: this shot was saved without the pose data
          the checks need.
        </p>
      {/if}
      {#if framesProgress}<p
          class="frames-progress"
          data-testid="review-frames-progress"
        >
          {framesProgress}
        </p>{/if}
      {#if showClipInfo && clipInfo}
        <p class="clip-info" data-testid="review-clip-info">
          {#if clipProblem}Video can't reach every frame of this shot ·
          {/if}clip {fmtSec(clipInfo.duration)}, seekable to {fmtSec(
            clipInfo.seekableEnd,
          )}{#if clipInfo.expectedEnd !== null}, shot ends at {fmtSec(
              clipInfo.expectedEnd,
            )}{/if}{#if clipMeta}
            · {clipMeta.mime || "?"} · {(clipMeta.bytes / 1e6).toFixed(2)} MB{/if}
        </p>
      {/if}
      {#if debugVideo}
        <div class="video-debug" data-testid="review-video-debug">
          <pre>{debugText()}</pre>
          <div class="row">
            {#if clipUrl}
              <a
                class="dbg-btn"
                href={clipUrl}
                download="shot-{shotId}.{clipMeta?.mime.includes('mp4')
                  ? 'mp4'
                  : 'webm'}"
                data-testid="review-video-download">Download clip</a
              >
            {/if}
            <button class="dbg-btn" onclick={() => void copyDebug()}
              >{copied ? "Copied" : "Copy details"}</button
            >
          </div>
        </div>
      {/if}
    </div>

    <FocusSheet bind:open={sheetOpen} {focus} onchange={changeFocus} />
  {:else}
    <p class="dim">Loading…</p>
  {/if}
</main>

<style>
  .review {
    --ok: #3ddc84;
    --warn: #ffc24b;
    --bad: #ff5c5c;
    --zone: #60a5fa;
    max-width: 560px;
    margin: 0 auto;
    padding: var(--sc-space-3) var(--sc-space-4) var(--sc-space-4);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .back {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  h1 {
    margin: 0;
    font-size: 18px;
    line-height: 1.2;
  }
  .title .sub {
    font-size: 12.5px;
    color: var(--sc-text-dim);
  }
  .pill {
    flex: none;
    min-height: 36px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--sc-card);
    border: 1px solid var(--sc-border);
  }
  .tabs button {
    min-height: 44px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--sc-text-dim);
    font-size: 15px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
  }
  .tabs button.on {
    background: #2a303c;
    color: var(--sc-text);
  }
  .tab-score {
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    color: var(--sc-text-dim);
  }
  .tab-score[data-band="green"] {
    color: var(--ok);
  }
  .tab-score[data-band="yellow"] {
    color: var(--warn);
  }
  .tab-score[data-band="red"] {
    color: var(--bad);
  }
  .stage {
    position: relative;
    height: min(440px, calc(100dvh - 330px));
    min-height: 300px;
    background: #000;
    border-radius: var(--sc-radius);
    overflow: hidden;
    display: grid;
    place-content: center;
  }
  .clip {
    position: absolute;
    object-fit: fill;
    background: #000;
  }
  .skeleton {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .approx {
    position: absolute;
    right: 8px;
    top: 8px;
    padding: 2px 6px;
    border-radius: 6px;
    background: rgb(0 0 0 / 60%);
    color: #cbd5e1;
    font-size: 10px;
  }
  .no-poses {
    padding: var(--sc-space-4);
    text-align: center;
  }
  .badge {
    position: absolute;
    left: 10px;
    top: 10px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgb(15 17 21 / 80%);
    color: var(--sc-text);
    font-size: 12.5px;
    font-weight: 700;
    pointer-events: none;
  }
  .play {
    position: absolute;
    right: 10px;
    bottom: 10px;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: none;
    background: rgb(15 17 21 / 80%);
    color: var(--sc-text);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .play:disabled {
    opacity: 0.5;
  }
  .scrubber {
    position: relative;
    padding-top: 6px;
  }
  .track {
    position: absolute;
    left: 8px;
    right: 8px;
    top: 0;
    height: 10px;
    pointer-events: none;
  }
  .tick {
    position: absolute;
    top: 0;
    width: 3px;
    height: 10px;
    margin-left: -1.5px;
    border-radius: 2px;
    background: rgb(255 255 255 / 45%);
  }
  .tick.fault {
    background: var(--bad);
  }
  .scrubber input {
    width: 100%;
    accent-color: #ff7a29;
    min-height: 28px;
  }
  .style-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .style-chip {
    padding: 5px 12px;
    border-radius: 999px;
    background: rgb(96 165 250 / 14%);
    color: #bcd6fb;
    font-size: 13px;
  }
  .info {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text-dim);
    font-weight: 700;
    font-style: italic;
    font-family: Georgia, serif;
    cursor: pointer;
  }
  .card {
    background: var(--sc-card);
    border: 1px solid var(--sc-border);
    border-radius: 14px;
    padding: 12px;
  }
  .style-info p {
    margin: 0 0 6px;
    font-size: 13px;
    line-height: 1.4;
  }
  .style-info p.on b {
    color: var(--zone);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .timeline {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .tl-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tl-label {
    flex: none;
    width: 56px;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--sc-text-dim);
  }
  .tl-track {
    position: relative;
    flex: 1;
    height: 18px;
    border-radius: 4px;
    background: rgb(255 255 255 / 4%);
  }
  .tl-leg {
    position: absolute;
    top: 3px;
    width: 4px;
    height: 12px;
    margin-left: -2px;
    border-radius: 2px;
    background: #98a2b3;
  }
  .tl-leg.on {
    background: var(--sc-text);
  }
  .tl-hand {
    position: absolute;
    top: 2px;
    width: 14px;
    height: 14px;
    margin-left: -7px;
    padding: 0;
    border-radius: 50%;
    border: 2px solid #0f1115;
    cursor: pointer;
  }
  .tl-hand.on {
    outline: 2px solid var(--sc-text);
  }
  .tl-zone {
    position: absolute;
    top: 4px;
    height: 10px;
    border-radius: 3px;
    background: rgb(96 165 250 / 30%);
  }
  .tl-zone.style {
    background: repeating-linear-gradient(
      45deg,
      rgb(96 165 250 / 25%) 0 4px,
      transparent 4px 8px
    );
  }
  .tl-zone.on {
    background: var(--zone);
  }
  .tl-playhead {
    position: absolute;
    top: 8px;
    bottom: 8px;
    width: 2px;
    margin-left: -1px;
    background: #ff7a29;
    pointer-events: none;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: 6px;
    min-height: 44px;
    padding: 6px 10px;
    border-radius: 12px;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text);
    text-align: left;
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--sc-text);
    background: #232936;
  }
  .chip.off,
  .item.off {
    opacity: 0.55;
  }
  .chip .cn {
    font-size: 13px;
    font-weight: 700;
  }
  .chip small {
    grid-column: 2;
    font-size: 11.5px;
    color: var(--sc-text-dim);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex: none;
  }
  .dot.hollow {
    border: 2px solid var(--zone);
    width: 8px;
    height: 8px;
  }
  .detail .sentence {
    margin: 0 0 4px;
    font-size: 16px;
    font-weight: 700;
  }
  .detail p.dim {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
  }
  .kfs {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
  }
  .kf {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-height: 44px;
    padding: 6px 2px;
    border-radius: 12px;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text-dim);
    cursor: pointer;
  }
  .kf.on {
    border-color: var(--sc-text);
    color: var(--sc-text);
    background: #232936;
  }
  .kf:disabled {
    opacity: 0.4;
  }
  .kf svg {
    width: 30px;
    height: 33px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
  }
  .kf svg circle {
    fill: currentColor;
    stroke: none;
  }
  .kf .kn {
    font-size: 11px;
    font-weight: 600;
  }
  .kf .mark {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .rows {
    display: flex;
    flex-direction: column;
    padding: 4px 12px;
  }
  .rows .row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--sc-text);
    font-size: 14px;
    text-align: left;
    width: 100%;
  }
  button.row {
    cursor: pointer;
  }
  .rows .item {
    border-bottom: 1px solid var(--sc-border);
  }
  .rows .item:last-child {
    border-bottom: none;
  }
  .rows .row.on .rl {
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .rl {
    flex: 1;
  }
  .rv {
    color: var(--sc-text-dim);
    font-variant-numeric: tabular-nums;
    font-size: 13px;
  }
  .row[data-band="red"] .rv {
    color: var(--bad);
  }
  .row[data-band="yellow"] .rv {
    color: var(--warn);
  }
  .row.fault .rl {
    font-weight: 700;
  }
  .flag {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.05em;
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--bad);
    color: #10131a;
  }
  .hint {
    margin: -6px 0 10px 20px;
    font-size: 12.5px;
    line-height: 1.35;
    color: var(--sc-text-dim);
  }
  .between {
    margin: 0;
    font-size: 13px;
  }
  .legend {
    display: flex;
    gap: 14px;
    margin: 0;
    font-size: 11.5px;
    color: var(--sc-text-dim);
  }
  .legend i {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 5px;
  }
  .below {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .frames-progress {
    margin: 0;
    font-size: 0.78rem;
    color: var(--sc-text-dim);
  }
  .video-debug {
    margin-top: 0.5rem;
    font-size: 11px;
    color: var(--sc-text-dim);
  }
  .video-debug pre {
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0 0 6px;
  }
  .video-debug .row {
    display: flex;
    gap: 8px;
  }
  .dbg-btn {
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 6px;
    border: 1px solid var(--sc-border);
    background: var(--sc-card);
    color: var(--sc-text);
    text-decoration: none;
  }
  .clip-info {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--sc-text-dim);
  }
  .dim {
    color: var(--sc-text-dim);
  }
</style>
