<script lang="ts">
  import type { LiveCapture } from "../debug/live-capture";
  import {
    CAMERA_ANGLE_WARN,
    createCameraAngleMonitor,
  } from "../setup/camera-angle-check";
  /**
   * Continuous, session-less practice loop (live redesign — step 6). Renders a
   * LivePracticeStore: live preview + skeleton overlay, per-shot feedback (the
   * Sequencing and Form scores /100 and the items read back, each tagged with
   * its area, plus a link to the shot's review), and today's shots with their
   * averages. No "End / summary" — you practice until you leave, and every
   * shot is already persisted.
   */
  import { onMount, untrack } from "svelte";
  import type {
    LandmarkFrame,
    LiveAnalysisSession,
  } from "$lib/features/analysis";
  import {
    createLiveFrameCapture,
    type FrameCaptureHandle,
  } from "$lib/shared/media/frame-capture";
  import type { AudioFeedbackService } from "$lib/shared/audio";
  import type { ShotClipStore } from "$lib/shared/media/shot-clip-store";
  import type { FullRateRefiner } from "../refine/full-rate";
  import {
    createShotClipRecorder,
    type ShotClipRecorder,
  } from "$lib/shared/media/shot-clip-recorder";
  import { Sheet } from "$lib/shared/ui";
  import {
    drawSkeleton,
    type SkeletonLandmark,
  } from "$lib/shared/ui/pose-skeleton";
  import {
    FocusSheet,
    LEAD_LABEL,
    type FeedbackFocus,
    MOVE_CAMERA,
    ALL_IN_ZONE,
    scoreBand,
  } from "$lib/features/scoring/feedback";
  import type { SideOrientation } from "../setup/angle-gate";
  import { createPresenceTracker, type PresenceState } from "./presence";
  import {
    CUE_TEXT,
    READY_TEXT,
    createReadinessGate,
    type ReadinessCue,
    type ReadinessState,
  } from "./readiness";
  import {
    createCuePacer,
    type CuePacer,
    type PacerSnapshot,
  } from "./cue-pacer";
  import { DEFAULT_LIVE_TUNING, type LiveTuning } from "../tuning";
  import type { LivePracticeStore } from "./live-practice-store.svelte";

  let {
    store,
    session = null,
    stream = null,
    audio = null,
    requiredOrientation = null,
    clipStore = null,
    refiner = null,
    onfeedbackchange = null,
    tuning = DEFAULT_LIVE_TUNING,
    debug = false,
    capture = null,
    needsStart = false,
    onstart = () => {},
    reviewHref = (id: string) => `/shots/${id}`,
  }: {
    store: LivePracticeStore;
    session?: LiveAnalysisSession | null;
    stream?: MediaStream | null;
    /** For spoken positioning cues (null in replay/e2e). */
    audio?: AudioFeedbackService | null;
    /** Required side-on orientation; enables the in-loop positioning gate. */
    requiredOrientation?: SideOrientation | null;
    /** Where per-shot clips are stored (null disables recording). */
    clipStore?: ShotClipStore | null;
    /** Full-rate re-detection from the clip (takes the clip itself). */
    refiner?: FullRateRefiner | null;
    /** Persist a feedback-filter change made from the in-loop sheet. */
    onfeedbackchange?: ((next: FeedbackFocus) => void) | null;
    /** Cue pacing + readiness thresholds (static/config/live-tuning.json). */
    tuning?: LiveTuning;
    /** Show the readiness/cue debug panel (dev/E2E only). */
    debug?: boolean;
    /** `?debug=capture` flight recorder: readiness + arming are logged. */
    capture?: LiveCapture | null;
    /** Show the one-time "Tap to start" overlay (audio unlock). */
    needsStart?: boolean;
    onstart?: () => void;
    /** Where a shot's review lives (keeps the route's query string). */
    reviewHref?: (shotId: string) => string;
  } = $props();

  let feedbackOpen = $state(false);

  /** The focus applies from the next shot on (same sheet as shot review). */
  function changeFeedback(next: FeedbackFocus) {
    store.setFocus(next);
    onfeedbackchange?.(next);
  }

  /** The in-loop positioning gate is active only with a real camera. */
  const gateActive = $derived(!!stream && !!requiredOrientation);

  let drawerOpen = $state(false);
  let videoEl = $state<HTMLVideoElement | null>(null);
  let overlayEl = $state<HTMLCanvasElement | null>(null);
  let frameCapture: FrameCaptureHandle | null = null;

  let presence = $state<PresenceState>("none");
  let latestFrame = $state<LandmarkFrame | null>(null);
  /** Estimated camera angle off side-on (null until measured). */
  let cameraAngle = $state<number | null>(null);
  const cameraMonitor = createCameraAngleMonitor();

  // In-loop positioning gate state (only meaningful when gateActive).
  let positioned = $state(false);
  let cue = $state<ReadinessCue>("full-body");
  let readiness = $state<ReadinessState | null>(null);
  let pacerSnap = $state<PacerSnapshot | null>(null);
  // Wall-clock pacing: what matters is how long the PLAYER has had to react.
  // (Re)created with the gate, from the tuning in effect for this session.
  let pacer: CuePacer | null = null;

  // Per-shot clip recording.
  let recorder = $state.raw<ShotClipRecorder | null>(null);
  // Shots already in the store at mount (today's history) have no clip to take.
  let savedShots = untrack(() => store.shots.length);
  /** Pre-roll kept before the rep start (matches the coordinator's window). */
  const CLIP_PRE_ROLL_MS = 1500;

  $effect(() => {
    if (!session) return;
    const tracker = createPresenceTracker();
    const gate = gateActive
      ? createReadinessGate({
          requiredOrientation: requiredOrientation!,
          tuning: tuning.readiness,
        })
      : null;
    pacer = gate ? createCuePacer(tuning.cues) : null;
    const unsubscribe = session.onFrame((frame) => {
      presence = tracker.update(frame);
      latestFrame = frame;
      const vw = videoEl?.videoWidth ?? 0;
      const vh = videoEl?.videoHeight ?? 0;
      if (vw && vh) cameraAngle = cameraMonitor.push(frame, vw / vh);
      if (gate) handleReadiness(gate.update(frame));
    });
    const decay = setInterval(() => (presence = tracker.evaluate()), 400);
    return () => {
      unsubscribe();
      clearInterval(decay);
    };
  });

  /**
   * Spoken + visual positioning coaching, only between shots. The visual
   * banner follows the gate live; speech is paced (hold → cooldown → repeat
   * limit) so the player has time to move before hearing the next cue.
   */
  let lastArmed: boolean | null = null;
  /** Last readiness logged to the capture (log only changes). */
  let lastLogged = "";
  function handleReadiness(s: ReadinessState): void {
    if (capture) {
      const key = `${s.positioned}|${s.cue}|${s.fullBodyOk}|${s.detected}|${Math.round(s.agreement * 10)}`;
      if (key !== lastLogged) {
        lastLogged = key;
        capture.event("readiness", {
          positioned: s.positioned,
          cue: s.cue,
          fullBodyOk: s.fullBodyOk,
          detected: s.detected,
          agreement: Math.round(s.agreement * 100) / 100,
        });
      }
    }
    positioned = s.positioned;
    cue = s.cue;
    if (debug) readiness = s;
    // Only coach between shots (never over the shot announcements).
    const coachable =
      store.running &&
      store.cycle === "tracking" &&
      store.phase !== "analyzing" &&
      store.phase !== "paused" &&
      !store.muted;
    const out = pacer?.update(s.cue, coachable) ?? null;
    if (out?.kind === "ready") {
      // Tone first, then the words (sequenced, never overlapping).
      void audio?.playEarcon("ready").then(() => audio?.speak(READY_TEXT));
    } else if (out?.kind === "cue") {
      void audio?.speak(CUE_TEXT[out.cue as keyof typeof CUE_TEXT]);
    }
    if (debug && pacer) pacerSnap = pacer.snapshot();
  }

  // Shot detection only starts while positioned (no gate → always armed).
  $effect(() => {
    const armed = gateActive ? positioned : true;
    if (capture && armed !== lastArmed) {
      lastArmed = armed;
      capture.event("armed", { armed, gateActive });
    }
    store.setArmed(armed);
  });

  // Keep a clip rolling while the player is positioned and between shots, so a
  // detected shot is captured. Positioning flickers as the shooting motion
  // starts, so only discard after the player has really left, and never while
  // a shot is in progress or being processed (segments are capped at 15 s, so
  // rolling a little longer costs nothing).
  const CLIP_DISCARD_AFTER_MS = 3000;
  let discardTimer: ReturnType<typeof setTimeout> | null = null;
  /** A shot is in progress, being analyzed, or being announced. */
  const shotInFlight = $derived(
    store.phase === "active" ||
      store.phase === "analyzing" ||
      store.phase === "feedback" ||
      store.cycle !== "tracking",
  );
  // Hold segment rotation for the whole shot, so a slow analysis can't
  // rotate away the segment that holds the shot's start.
  $effect(() => {
    recorder?.hold(shotInFlight);
  });
  $effect(() => {
    if (!clipStore || !recorder || !gateActive) return;
    const idle = store.running && !shotInFlight;
    if (positioned) {
      if (discardTimer) clearTimeout(discardTimer);
      discardTimer = null;
      if (idle && !recorder.recording) recorder.start();
    } else if (idle && recorder.recording && !discardTimer) {
      const r = recorder;
      discardTimer = setTimeout(() => {
        discardTimer = null;
        if (!positioned && !shotInFlight) r.discard();
      }, CLIP_DISCARD_AFTER_MS);
    }
  });

  // When a new shot is persisted, take the rolling clip and store it by shotId.
  $effect(() => {
    const n = store.shots.length;
    if (n > savedShots) {
      const entry = store.shots[n - 1];
      savedShots = n;
      if (entry) void saveClip(entry);
    }
  });

  /**
   * Keeps the segment covering this shot (from its pre-roll) and stores it
   * with its start on the pose-frame clock, so review seeks frame-exactly.
   */
  async function saveClip(entry: (typeof store.shots)[number]): Promise<void> {
    if (!clipStore) return;
    const cap = entry.capture;
    // Full-rate refinement already took this shot's clip (and restarted the
    // recorder); store that one.
    const taken = cap ? (refiner?.takeClip(cap.repStartTs) ?? null) : null;
    if (taken) {
      try {
        await clipStore.save(entry.shotId, {
          blob: taken.blob,
          mime: taken.mime,
          startFrameTs: taken.startTs - cap!.frameToWall,
        });
      } catch {
        /* local storage best-effort */
      }
      return;
    }
    if (!recorder || !recorder.recording) return;
    const fromWall = cap
      ? // The whole rep window (it holds the stored pose track), else a
        // fixed lead-in before the trigger.
        (cap.windowStartTs ?? cap.repStartTs - CLIP_PRE_ROLL_MS) +
        cap.frameToWall
      : Number.NEGATIVE_INFINITY;
    const take = await recorder.takeCovering(fromWall);
    // Roll again straight away (during the feedback), so a quick next shot
    // still has its lead-in on video. Positioning often flickers through the
    // shot itself, so don't wait for it; the discard timer handles leaving.
    if (gateActive && store.running) recorder.start();
    if (!take) return;
    try {
      await clipStore.save(entry.shotId, {
        blob: take.blob,
        mime: take.mime,
        startFrameTs: cap ? take.startTs - cap.frameToWall : null,
      });
    } catch {
      /* local storage best-effort */
    }
  }

  const badgeText = $derived(
    presence === "full"
      ? "Player fully in frame"
      : presence === "partial"
        ? "Player partially in frame"
        : "No player detected",
  );

  function coverProject(w: number, h: number) {
    const vw = videoEl?.videoWidth ?? 0;
    const vh = videoEl?.videoHeight ?? 0;
    if (!vw || !vh) return undefined;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const ox = (w - dw) / 2;
    const oy = (h - dh) / 2;
    return (l: SkeletonLandmark) => ({ x: ox + l.x * dw, y: oy + l.y * dh });
  }

  $effect(() => {
    const canvas = overlayEl;
    const frame = latestFrame;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = (canvas.width = canvas.clientWidth || canvas.width);
    const h = (canvas.height = canvas.clientHeight || canvas.height);
    ctx.clearRect(0, 0, w, h);
    if (!frame?.landmarks) return;
    const project = coverProject(w, h);
    drawSkeleton(ctx, frame.landmarks, w, h, {
      strokeStyle: "rgb(64 224 120 / 90%)",
      jointStyle: "rgb(255 255 255 / 90%)",
      lineWidth: 2,
      jointRadius: 2.5,
      ...(project ? { project } : {}),
    });
  });

  onMount(() => {
    if (videoEl && stream) {
      videoEl.srcObject = stream;
      videoEl.onloadedmetadata = () => {
        if (session && videoEl && !frameCapture) {
          frameCapture = createLiveFrameCapture(videoEl, session, {
            fps: session.fps,
          });
        }
      };
      // Cap 0 ("keep video for 0 shots") = don't record at all.
      if (clipStore && clipStore.cap > 0 && !recorder) {
        recorder = createShotClipRecorder(stream);
        // Roll again right after the refiner takes a shot's clip, so a quick
        // next shot still has its lead-in (the discard timer handles leaving).
        const r = recorder;
        refiner?.setRecorder(r, () => {
          if (gateActive && store.running) r?.start();
        });
      }
    }
    return () => {
      frameCapture?.stop();
      if (discardTimer) clearTimeout(discardTimer);
      recorder?.discard();
      refiner?.setRecorder(null);
    };
  });

  /** A /100 score with one decimal ("–": nothing measured). */
  const fmt100 = (s: number | null) => (s === null ? "–" : s.toFixed(1));
  /** Averages: whole numbers (the footer is tight). */
  const fmtAvg = (s: number | null) =>
    s === null ? "–" : String(Math.round(s));
  const avgs = $derived(store.averages);
  /** The latest shot's id (for its review link). */
  const feedbackShotId = $derived(
    store.shots.find((s) => s.index === store.feedback?.index)?.shotId ?? null,
  );
  /** The card items' area tags (CSS only, so the text matches what's spoken). */
  const AREA_TAG = {
    sequencing: "Sequencing",
    fault: "Fault",
    form: "Form",
  } as const;

  /**
   * One glanceable line mirroring what the player hears — for a spotter
   * watching the screen with the sound off.
   */
  const status = $derived.by(
    (): {
      state:
        | "paused"
        | "captured"
        | "analyzing"
        | "readback"
        | "ready"
        | "notready";
      text: string;
    } => {
      if (store.phase === "paused") return { state: "paused", text: "Paused" };
      if (store.cycle === "captured")
        return { state: "captured", text: "Shot captured" };
      if (store.cycle === "analyzing" || store.phase === "analyzing")
        return { state: "analyzing", text: "Analyzing…" };
      if (store.cycle === "readback")
        return {
          state: "readback",
          text: `Shot ${store.feedback?.index ?? ""} · Seq ${fmt100(store.feedback?.sequencingScore ?? null)} · Form ${fmt100(store.feedback?.formScore ?? null)}`,
        };
      if (gateActive && !positioned)
        return { state: "notready", text: "Get in position" };
      return { state: "ready", text: "Ready — take your shot" };
    },
  );
</script>

<main class="loop" data-testid="practice-loop">
  <div
    class="preview"
    class:full={!gateActive && presence === "full"}
    class:partial={!gateActive && presence === "partial"}
    class:ready={gateActive && positioned}
    class:notready={gateActive && !positioned}
    data-testid="pose-indicator"
    data-state={gateActive ? (positioned ? "ready" : "notready") : presence}
  >
    {#if stream}
      <video
        bind:this={videoEl}
        autoplay
        muted
        playsinline
        data-testid="loop-preview"
      ></video>
    {/if}
    <canvas
      bind:this={overlayEl}
      class="overlay"
      data-testid="live-pose-overlay"
      data-frame={latestFrame?.frameIndex ?? -1}
      aria-hidden="true"
    ></canvas>
    {#if gateActive}
      <div
        class="readiness"
        class:ok={positioned}
        data-testid="readiness"
        data-positioned={positioned}
      >
        {#if positioned}
          <span class="r-text" data-testid="readiness-ready">✓ In position</span
          >
        {:else}
          <span class="r-text" data-testid="readiness-cue"
            >{cue ? CUE_TEXT[cue] : "Getting ready…"}</span
          >
        {/if}
      </div>
      {#if debug && readiness}
        <dl class="ready-debug" data-testid="readiness-debug">
          <dt>body</dt>
          <dd data-testid="rd-body">{readiness.fullBodyOk ? "ok" : "no"}</dd>
          <dt>side</dt>
          <dd data-testid="rd-side">
            {readiness.detected} ({Math.round(readiness.agreement * 100)}% req)
          </dd>
          <dt>cue</dt>
          <dd data-testid="rd-cue">{readiness.cue ?? "ready"}</dd>
          {#if pacerSnap}
            <dt>held</dt>
            <dd>{(pacerSnap.heldMs / 1000).toFixed(1)}s</dd>
            <dt>cooldown</dt>
            <dd>{(pacerSnap.cooldownLeftMs / 1000).toFixed(1)}s</dd>
            <dt>last said</dt>
            <dd>{pacerSnap.lastSpoken ?? "–"}</dd>
          {/if}
        </dl>
      {/if}
    {:else}
      <div class="pose-badge">
        <span class="indicator-dot"></span>{badgeText}
      </div>
      {#if cameraAngle !== null && cameraAngle > CAMERA_ANGLE_WARN && store.phase !== "analyzing"}
        <div class="angle-hint" data-testid="camera-angle-warning">
          Phone ~{Math.round(cameraAngle)}° off side-on — point it square at
          your side for accurate metrics
        </div>
      {/if}
    {/if}
    <div class="hud-top">
      <button
        class="chip-btn feedback-chip"
        data-testid="practice-feedback"
        aria-label="Choose feedback"
        onclick={() => (feedbackOpen = true)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
          ><path d="M3 5h8M15 5h2M3 10h2M9 10h8M3 15h10" /><circle
            cx="13"
            cy="5"
            r="2"
          /><circle cx="7" cy="10" r="2" /><circle cx="15" cy="15" r="2" /></svg
        >
        <span class="feedback-text">Focus: {LEAD_LABEL[store.focus.lead]}</span>
      </button>
      <div class="controls">
        <button
          class="ctl"
          data-testid="practice-mute"
          aria-pressed={store.muted}
          aria-label={store.muted ? "Unmute" : "Mute"}
          onclick={() => store.toggleMute()}
        >
          {store.muted ? "🔇" : "🔊"}
        </button>
        {#if store.phase === "paused"}
          <button
            class="ctl"
            data-testid="practice-resume"
            aria-label="Resume"
            onclick={() => store.resume()}>▶</button
          >
        {:else}
          <button
            class="ctl"
            data-testid="practice-pause"
            aria-label="Pause"
            disabled={!store.running}
            onclick={() => store.pause()}>⏸</button
          >
        {/if}
      </div>
    </div>
    {#if needsStart}
      <div class="start-overlay">
        <button
          class="start-btn"
          data-testid="practice-start"
          onclick={onstart}
        >
          Tap to start
        </button>
        <p class="start-hint">
          Turns on voice feedback. Stand side-on, shooting arm toward the
          camera.
        </p>
      </div>
    {/if}
  </div>

  <section class="stage">
    <div
      class="status"
      data-testid="status-strip"
      data-state={status.state}
      role="status"
      aria-live="polite"
    >
      {#if status.state === "analyzing"}<span class="pulse"></span>{/if}
      {status.text}
    </div>
    {#if store.wrongAngleFlash}
      <p class="flash" data-testid="practice-wrong-angle">
        {MOVE_CAMERA}
      </p>
    {:else if store.noShotFlash}
      <p class="flash" data-testid="practice-no-shot">
        No shot detected — keep going
      </p>
    {/if}
    {#if store.feedback}
      {@const fb = store.feedback}
      <div class="feedback" data-testid="rep-feedback">
        <div class="scores">
          <p
            class="score sc-numeral"
            data-band={scoreBand(fb.sequencingScore) ?? "none"}
            data-testid="rep-score-sequencing"
          >
            <span class="score-label">Sequencing</span>
            {fmt100(fb.sequencingScore)}
          </p>
          <p
            class="score sc-numeral"
            data-band={scoreBand(fb.formScore) ?? "none"}
            data-testid="rep-score-form"
          >
            <span class="score-label">Form</span>
            {fmt100(fb.formScore)}
          </p>
        </div>
        <div class="fb-body">
          {#if fb.items.length > 0}
            <ul class="items">
              {#each fb.items as item (item.id)}
                <li
                  class="item"
                  data-testid="feedback-item"
                  data-band={item.band}
                  data-area={item.area}
                  data-tag={AREA_TAG[item.area]}
                >
                  {item.text}
                </li>
              {/each}
            </ul>
            {#if fb.arcHint}
              <p class="hint" data-testid="feedback-arc-hint">{fb.arcHint}</p>
            {/if}
          {:else}
            <p class="on-target" data-testid="feedback-all-in-zone">
              {ALL_IN_ZONE}
            </p>
          {/if}
          <div class="feedback-actions">
            {#if feedbackShotId}
              <a
                class="link"
                data-testid="rep-review"
                href={reviewHref(feedbackShotId)}
              >
                Review shot
              </a>
            {/if}
            <button
              class="link"
              data-testid="rep-not-a-shot"
              onclick={() => void store.excludeShot(fb.index)}
            >
              Not a shot?
            </button>
          </div>
        </div>
      </div>
    {/if}
  </section>

  <footer>
    <span class="rep-counter sc-numeral" data-testid="rep-counter">
      Shot {store.shotCount + 1}
    </span>
    <button
      class="drawer-toggle"
      data-testid="rep-drawer-toggle"
      onclick={() => (drawerOpen = true)}
    >
      Today ▴
    </button>
    <span class="avg" data-testid="session-average">
      avg Seq
      <strong
        class="sc-numeral"
        data-band={scoreBand(avgs.sequencing) ?? "none"}
        data-testid="session-avg-sequencing">{fmtAvg(avgs.sequencing)}</strong
      >
      · Form
      <strong
        class="sc-numeral"
        data-band={scoreBand(avgs.form) ?? "none"}
        data-testid="session-avg-form">{fmtAvg(avgs.form)}</strong
      >
    </span>
  </footer>

  <Sheet bind:open={drawerOpen} title="Today's shots">
    <section class="drawer" data-testid="rep-drawer">
      {#if store.shots.length === 0}
        <p class="dim">No shots yet today.</p>
      {:else}
        <ul>
          {#each [...store.shots].reverse() as shot (shot.index)}
            <li class:excluded={shot.excluded}>
              <a
                class="rep-row"
                data-testid="rep-row-{shot.index}"
                href={reviewHref(shot.shotId)}
              >
                <span class="rep-head">
                  <span class="rep-name">Shot {shot.index}</span>
                  <span class="rep-scores sc-numeral">
                    <span
                      data-band={scoreBand(shot.sequencingScore) ?? "none"}
                      data-testid="rep-row-sequencing"
                      >Seq {fmt100(shot.sequencingScore)}</span
                    >
                    <span
                      data-band={scoreBand(shot.formScore) ?? "none"}
                      data-testid="rep-row-form"
                      >Form {fmt100(shot.formScore)}</span
                    >
                  </span>
                </span>
                <span class="rep-note" data-testid="rep-row-note"
                  >{shot.items[0]?.text ?? ALL_IN_ZONE}</span
                >
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </Sheet>

  <FocusSheet
    bind:open={feedbackOpen}
    focus={store.focus}
    onchange={changeFeedback}
  />
</main>

<style>
  /*
   * Lives inside the tab layout: fills the viewport above the tab bar. The
   * camera preview takes the remaining height so the status strip and the
   * feedback card are always on screen (no scrolling mid-practice).
   */
  .loop {
    height: calc(100dvh - 84px - env(safe-area-inset-bottom));
    max-width: 560px;
    margin: 0 auto;
    padding: 10px 12px 6px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .preview {
    position: relative;
    flex: 1;
    min-height: 0;
    border-radius: var(--sc-radius);
    border: 3px solid var(--sc-fail);
    background: #000;
    overflow: hidden;
  }
  .preview.partial {
    border-color: var(--sc-warn);
  }
  .preview.full,
  .preview.ready {
    border-color: var(--sc-success);
  }
  .preview.notready {
    border-color: var(--sc-fail);
  }
  .preview video {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .preview .overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  /* Overlaid controls (feedback left, mute/pause right). */
  .hud-top {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
    pointer-events: none;
  }
  .hud-top > * {
    pointer-events: auto;
  }
  .chip-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 60%;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid rgb(255 255 255 / 25%);
    background: rgb(0 0 0 / 60%);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  .feedback-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .controls {
    display: flex;
    gap: 6px;
  }
  .ctl {
    width: 38px;
    height: 38px;
    border-radius: 50%;
    border: 1px solid rgb(255 255 255 / 25%);
    background: rgb(0 0 0 / 60%);
    color: #fff;
    font-size: 15px;
    cursor: pointer;
  }
  .ctl:disabled {
    opacity: 0.4;
  }

  /* Positioning pill: under the overlaid controls. */
  .readiness {
    position: absolute;
    top: 54px;
    left: 50%;
    transform: translateX(-50%);
    max-width: 90%;
    padding: 8px 14px;
    border-radius: 999px;
    background: rgb(0 0 0 / 68%);
    border: 1px solid var(--sc-fail);
    color: #fff;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
  }
  .readiness.ok {
    border-color: var(--sc-success);
    color: #bbf7d0;
  }
  .r-text {
    white-space: normal;
  }
  .ready-debug {
    position: absolute;
    left: 8px;
    bottom: 8px;
    margin: 0;
    padding: 6px 8px;
    display: grid;
    grid-template-columns: auto auto;
    gap: 0 8px;
    border-radius: 6px;
    background: rgb(0 0 0 / 70%);
    color: #e5e7eb;
    font:
      11px/1.4 ui-monospace,
      monospace;
  }
  .ready-debug dt {
    color: #9ca3af;
  }
  .ready-debug dd {
    margin: 0;
  }
  .angle-hint {
    position: absolute;
    left: 50%;
    bottom: 64px;
    transform: translateX(-50%);
    max-width: 90%;
    padding: 6px 10px;
    border-radius: 8px;
    background: rgb(120 53 15 / 85%);
    color: #fde68a;
    font-size: 12px;
    text-align: center;
    z-index: 3;
  }
  .pose-badge {
    position: absolute;
    bottom: 8px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: 999px;
    background: rgb(0 0 0 / 60%);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .indicator-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--sc-fail);
  }
  .preview.partial .indicator-dot {
    background: var(--sc-warn);
  }
  .preview.full .indicator-dot {
    background: var(--sc-success);
  }

  /* One-time "Tap to start" (audio unlock). */
  .start-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    background: rgb(0 0 0 / 55%);
    text-align: center;
  }
  .start-btn {
    padding: 18px 36px;
    border: none;
    border-radius: 999px;
    background: var(--sc-primary);
    color: #0b1220;
    font-size: 22px;
    font-weight: 800;
    cursor: pointer;
  }
  .start-hint {
    margin: 0;
    max-width: 280px;
    color: #e5e7eb;
    font-size: 14px;
  }

  .stage {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .status {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sc-space-3);
    padding: 10px 14px;
    border-radius: var(--sc-radius);
    font-size: 22px;
    font-weight: 800;
    color: #0b1220;
    background: var(--sc-success);
    /* Instant color: state changes must read at a glance. */
  }
  .status[data-state="notready"],
  .status[data-state="paused"] {
    background: var(--sc-card-raised);
    color: var(--sc-text-dim);
  }
  .status[data-state="captured"] {
    background: #60a5fa;
  }
  .status[data-state="analyzing"] {
    background: #fbbf24;
  }
  .status[data-state="readback"] {
    background: #c4b5fd;
  }
  .pulse {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #0b1220;
    animation: pulse 1s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.25;
      transform: scale(0.7);
    }
  }
  .flash {
    margin: 0;
    text-align: center;
    color: var(--sc-warn);
    font-weight: 600;
  }
  .feedback {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius);
    background: var(--sc-card);
  }
  .scores {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .score {
    margin: 0;
    font-size: 24px;
    font-weight: 800;
    line-height: 1;
    display: flex;
    flex-direction: column;
  }
  .score-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--sc-text-dim);
  }
  .score[data-band="green"] {
    color: #34d399;
  }
  .score[data-band="yellow"] {
    color: #fde047;
  }
  .score[data-band="red"] {
    color: #f87171;
  }
  .fb-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .items {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .item {
    padding-left: 14px;
    position: relative;
    font-size: 13px;
    font-weight: 600;
  }
  .item::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0.4em;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .item[data-band="yellow"]::before {
    background: #fde047;
  }
  .item[data-band="red"]::before {
    background: #f87171;
  }
  .item[data-band="green"]::before {
    background: #34d399;
  }
  .item::after {
    content: attr(data-tag);
    margin-left: 6px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    vertical-align: 1px;
    color: var(--sc-text-dim);
    border: 1px solid var(--sc-border);
  }
  .item[data-area="sequencing"]::after {
    color: #ff7a29;
    border-color: #ff7a2966;
  }
  .item[data-area="form"]::after {
    color: #60a5fa;
    border-color: #60a5fa66;
  }
  .item[data-area="fault"]::after {
    color: #f87171;
    border-color: #f8717166;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--sc-text-dim);
  }
  .on-target {
    margin: 0;
    font-weight: 700;
    color: var(--sc-success);
  }
  .feedback-actions {
    display: flex;
    gap: var(--sc-space-3);
  }
  .link {
    padding: 0;
    background: none;
    border: none;
    color: var(--sc-text-dim);
    font-size: 12px;
    text-decoration: underline;
    cursor: pointer;
  }
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sc-space-3);
    font-size: 14px;
  }
  .rep-counter {
    font-weight: 700;
  }
  .drawer-toggle {
    background: none;
    border: none;
    color: var(--sc-text-dim);
    cursor: pointer;
    font-size: 13px;
  }
  .avg {
    color: var(--sc-text-dim);
  }
  .avg strong {
    color: var(--sc-text);
  }
  .avg strong[data-band="green"] {
    color: #34d399;
  }
  .avg strong[data-band="yellow"] {
    color: #fde047;
  }
  .avg strong[data-band="red"] {
    color: #f87171;
  }
  .dim {
    color: var(--sc-text-dim);
  }
  .drawer ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2);
  }
  .rep-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 12px;
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius);
    background: var(--sc-card);
    font-size: 14px;
    color: inherit;
    text-decoration: none;
  }
  .rep-head {
    display: flex;
    justify-content: space-between;
    gap: var(--sc-space-3);
  }
  .rep-name {
    font-weight: 700;
  }
  .rep-scores {
    display: flex;
    gap: 10px;
    font-weight: 700;
  }
  .rep-note {
    font-size: 12px;
    color: var(--sc-text-dim);
  }
  .drawer li.excluded {
    opacity: 0.5;
  }
  .drawer li.excluded .rep-name {
    text-decoration: line-through;
  }
  .rep-scores [data-band="green"] {
    color: #34d399;
  }
  .rep-scores [data-band="yellow"] {
    color: #fde047;
  }
  .rep-scores [data-band="red"] {
    color: #f87171;
  }
</style>
