import { describe, expect, it, vi } from "vitest";
import { createFakeAudio } from "$lib/shared/audio";
import {
  ALL_CHECK_KEYS,
  CHECK_DEFS,
  parseCheckKey,
  type KeyframeTarget,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import type {
  CheckResult,
  KeyframeScorecard,
} from "$lib/features/scoring/keyframes";
import type { ShotRecord } from "$lib/shared/db/repos";
import type { AnalyzeOptions } from "$lib/features/analysis";
import type {
  LiveShotPipeline,
  ProcessedShot,
  ShotStore,
} from "../../pipeline";
import type {
  CoordinatorEvents,
  LiveRepCoordinator,
} from "../../coordinator/coordinator";
import {
  ANALYZING_TEXT,
  CAPTURED_TEXT,
  LivePracticeStore,
  NOT_SCORED_TEXT,
  ON_TARGET_TEXT,
  WRONG_ANGLE_TEXT,
} from "../live-practice-store.svelte";
import type { RejectedShot } from "../../pipeline";

type EventName = keyof CoordinatorEvents;

function fakeCoordinator() {
  const listeners = new Map<EventName, Set<(p: unknown) => void>>();
  const coordinator = {
    state: "IDLE",
    start: vi.fn(),
    stop: vi.fn(),
    dismissFeedback: vi.fn(),
    pushFrame: vi.fn(),
    setArmed: vi.fn(),
    on(event: EventName, cb: (p: never) => void) {
      const set = listeners.get(event) ?? new Set();
      set.add(cb as (p: unknown) => void);
      listeners.set(event, set);
      return () => set.delete(cb as (p: unknown) => void);
    },
  } as unknown as LiveRepCoordinator;
  function emit<K extends EventName>(event: K, payload: CoordinatorEvents[K]) {
    for (const cb of listeners.get(event) ?? []) cb(payload);
  }
  return { coordinator, emit };
}

function shotRecord(id: string): ShotRecord {
  return {
    id,
    playerId: "p1",
    sessionId: null,
    videoId: null,
    shotIndex: 0,
    orientation: "side-left",
    startFrame: 0,
    endFrame: 29,
    overallConfidence: 0.9,
    excluded: false,
    analysis: {} as ShotRecord["analysis"],
    createdAt: 0,
  };
}

/** An off-target check ("setPoint.elbow_bend"), below its band by `score`. */
function worst(id: string, score = 3): CheckResult {
  const k = parseCheckKey(id)!;
  const def = CHECK_DEFS[k.check];
  return {
    id,
    keyframe: k.keyframe,
    phase: k.keyframe,
    check: k.check,
    part: def.part,
    name: def.name,
    label: def.name,
    unit: def.unit,
    value: -score,
    note: null,
    scored: true,
    score,
    direction: "low",
    magnitude: score,
    passMin: 0,
    passMax: 10,
    phrase: def.low,
    frame: null,
  };
}

function scorecard(
  overall: number,
  worstList: CheckResult[],
): KeyframeScorecard {
  return {
    overall,
    keyframes: [],
    checks: worstList,
    worst: worstList,
    measuredFraction: 1,
    belowCoverageGate: false,
  };
}

/** Every check: band 0..10, spread 1 (a value of −n scores n). */
const targets: KeyframeTargets = {
  version: 1,
  catalog: "keyframes",
  builtFrom: "test",
  shootingHand: "right",
  shots: 7,
  generatedAt: "x",
  notes: [],
  checks: Object.fromEntries(
    ALL_CHECK_KEYS.map((id) => {
      const k = parseCheckKey(id)!;
      const t: KeyframeTarget = {
        keyframe: k.keyframe,
        check: k.check,
        unit: "deg",
        scored: true,
        ideal: 5,
        sd: 1,
        passMin: 0,
        passMax: 10,
        rampSd: 1,
        n: 7,
      };
      return [id, t];
    }),
  ),
};

/** Stored keyframe checks: every check in range except `offs` (score 3 each). */
function keyframes(offs: readonly string[]): ShotKeyframes {
  return {
    schemaVersion: 9,
    keyframes: { setup: 1, load: 2, rise: 3, setPoint: 4, release: 5 },
    checks: Object.fromEntries(
      ALL_CHECK_KEYS.map((id) => {
        const k = parseCheckKey(id)!;
        const c = {
          keyframe: k.keyframe,
          check: k.check,
          unit: CHECK_DEFS[k.check].unit,
          value: offs.includes(id) ? -3 : 5,
          reliable: true,
          frame: 1,
        };
        return [id, c];
      }),
    ),
    facing: 1,
    nearSide: "right",
    shootingSide: "right",
    xScale: 0.5625,
    lengths: { torso: 0.3, thigh: 0.2 },
    centreLine: true,
    points: {
      setup: null,
      load: null,
      rise: null,
      setPoint: null,
      release: null,
    },
  };
}

/**
 * A processed shot whose scorecard has `overall` and `offs` off target. With
 * `stored`, the shot also carries its keyframe checks, so the store re-scores
 * it with the feedback filter.
 */
function processed(
  id: string,
  overall: number,
  offs: string[],
  stored = true,
): ProcessedShot {
  const w = offs.map((o) => worst(o));
  const shot = shotRecord(id);
  if (stored) {
    shot.analysis = {
      keyframes: keyframes(offs),
    } as unknown as ShotRecord["analysis"];
  }
  return { shot, scorecard: scorecard(overall, w), worst: w };
}

type Outcome =
  | ProcessedShot[]
  | { shots: ProcessedShot[]; rejected: RejectedShot[] };

function fakePipeline(results: Outcome[]): LiveShotPipeline {
  let call = 0;
  return {
    location: "device",
    process: vi.fn(async () => {
      const r = results[Math.min(call++, results.length - 1)]!;
      return Array.isArray(r) ? { shots: r, rejected: [] } : r;
    }),
  };
}

function fakeStore() {
  const excluded: string[] = [];
  const store: ShotStore = {
    save: vi.fn(),
    setExcluded: vi.fn(async (id: string) => {
      excluded.push(id);
    }),
  };
  return { store, excluded };
}

const opts: AnalyzeOptions = { shootingHand: "right", profile: "pro-form" };

function makeStore(
  results: Outcome[],
  audioOpts: { holdSpeech?: boolean } = {},
) {
  const { coordinator, emit } = fakeCoordinator();
  const pipeline = fakePipeline(results);
  const { store: shotStore, excluded } = fakeStore();
  const audio = createFakeAudio(audioOpts);
  const store = new LivePracticeStore({
    coordinator,
    pipeline,
    shotStore,
    audio,
    playerId: "p1",
    opts,
    fps: 30,
    targets,
  });
  store.start();
  return { store, emit, audio, pipeline, shotStore, excluded, coordinator };
}

function repEvent(): CoordinatorEvents["repResult"] {
  return {
    analysis: {
      shots: [],
    } as unknown as CoordinatorEvents["repResult"]["analysis"],
    window: { frames: [], startedAt: 0, endedAt: 1000, trigger: "settled" },
  };
}

describe("LivePracticeStore — per-shot cycle", () => {
  it("captured → analyzing → readback → ready, strictly in order", async () => {
    const { store, emit, audio, coordinator } = makeStore([
      [processed("s1", 3.4, ["setPoint.elbow_bend", "setPoint.hand_height"])],
    ]);
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));

    expect(audio.sequence).toEqual([
      "earcon:captured",
      `speak:${CAPTURED_TEXT}`,
      `speak:${ANALYZING_TEXT}`,
      "speak:Hands, at set point, too low by 3. Elbow, at set point, too bent by 3.",
      "earcon:ready",
    ]);
    expect(store.shots).toHaveLength(1);
    // Form: 6 standards at 10 points, 2 at 7 → 92.5. No sequencing zones in
    // these targets: nothing to score.
    expect(store.feedback?.formScore).toBe(92.5);
    expect(store.feedback?.sequencingScore).toBeNull();
    expect(store.feedback?.items.map((i) => i.band)).toEqual([
      "yellow",
      "yellow",
    ]);
    // Tracking resumed exactly once, at the end.
    expect(coordinator.dismissFeedback).toHaveBeenCalledTimes(1);
  });

  it("speaks up to 3 standards (one per body part), in the screen's words", async () => {
    const shot = processed("s1", 4, [
      "load.load_depth",
      "load.hips_over_knees", // hips again: one per body part
      "setPoint.hand_height",
      "release.hand_height", // hands again
      "setPoint.elbow_bend",
      "release.back", // 4th body part: past the 3
      "rise.knee_bend", // style: never spoken
    ]);
    const { store, emit, audio } = makeStore([[shot]]);
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(audio.sequence).toContain(
      "speak:Hips, at load, too low by 3. Hands, at set point, too low by 3. Elbow, at set point, too bent by 3.",
    );
    expect(store.feedback?.items.map((m) => m.id)).toEqual([
      "load.load_depth",
      "setPoint.hand_height",
      "setPoint.elbow_bend",
    ]);
  });

  it("the feedback focus limits the voice and the card, not the scores", async () => {
    const offs = [
      "load.load_depth",
      "setPoint.hand_height",
      "release.elbow_bend",
    ];
    const focused = makeStore([[processed("s1", 4, offs, true)]]);
    // Form → Set point area (the focus sheet's preset).
    focused.store.setFocus({
      lead: "form",
      sequencing: null,
      form: ["rise.ball_path", "setPoint.hand_height", "setPoint.elbow_bend"],
      faults: true,
    });
    focused.emit("repResult", repEvent());
    await vi.waitFor(() => expect(focused.store.cycle).toBe("tracking"));
    // Only set-point checks: the hands issue is coached, the others aren't.
    expect(focused.audio.sequence).toContain(
      "speak:Hands, at set point, too low by 3.",
    );
    expect(focused.store.feedback?.items.map((m) => m.id)).toEqual([
      "setPoint.hand_height",
    ]);

    const unfiltered = makeStore([[processed("s1", 4, offs, true)]]);
    unfiltered.emit("repResult", repEvent());
    await vi.waitFor(() => expect(unfiltered.store.cycle).toBe("tracking"));
    expect(unfiltered.store.feedback?.items).toHaveLength(3);
    // Unchecked checks still count: the same Form score either way.
    expect(focused.store.feedback?.formScore).toBe(88.8);
    expect(unfiltered.store.feedback?.formScore).toBe(88.8);
  });

  it("holds shot detection until the readback has FINISHED", async () => {
    const { store, emit, audio, coordinator } = makeStore(
      [[processed("s1", 2, ["setPoint.hand_height"])]],
      { holdSpeech: true },
    );
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("captured"));
    expect(coordinator.dismissFeedback).not.toHaveBeenCalled();

    const next = async () => {
      await vi.waitFor(() => expect(audio.speaking).toBe(1));
      audio.releaseSpeech();
    };
    await next(); // "Shot captured" done
    await vi.waitFor(() => expect(store.cycle).toBe("analyzing"));
    await vi.waitFor(() => expect(audio.speaking).toBe(1));
    expect(coordinator.dismissFeedback).not.toHaveBeenCalled();
    audio.releaseSpeech(); // "Analyzing" done
    await vi.waitFor(() => expect(store.cycle).toBe("readback"));
    expect(store.feedback).not.toBeNull();
    expect(coordinator.dismissFeedback).not.toHaveBeenCalled();

    await next(); // readback done
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(coordinator.dismissFeedback).toHaveBeenCalledTimes(1);
    // The card stays up until the next shot.
    expect(store.feedback?.index).toBe(1);
  });

  it("says 'All in zone.' instead of falling silent", async () => {
    const { store, emit, audio } = makeStore([[processed("s1", 1, [])]]);
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(audio.spoken.at(-1)).toBe(ON_TARGET_TEXT);
    expect(audio.earcons.at(-1)).toBe("ready");
  });

  it("announces a wrong-angle shot, stores nothing, resumes tracking", async () => {
    const { store, emit, audio, coordinator } = makeStore([
      {
        shots: [],
        rejected: [
          {
            reason: "orientation",
            orientation: "front",
            allowed: ["side-right"],
          },
        ],
      },
    ]);
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(store.wrongAngleFlash).toBe(true);
    expect(store.shots).toHaveLength(0);
    expect(audio.sequence.slice(-2)).toEqual([
      `speak:${WRONG_ANGLE_TEXT}`,
      "earcon:ready",
    ]);
    expect(coordinator.dismissFeedback).toHaveBeenCalledTimes(1);
  });

  it("an empty pipeline result is reported and releases tracking", async () => {
    const { store, emit, audio, coordinator } = makeStore([[]]);
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(store.noShotFlash).toBe(true);
    expect(audio.spoken).toContain(NOT_SCORED_TEXT);
    expect(coordinator.dismissFeedback).toHaveBeenCalled();
  });

  it("a pipeline error still ends the cycle and resumes tracking", async () => {
    const { store, emit, pipeline, coordinator } = makeStore([[]]);
    (pipeline.process as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("boom"),
    );
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    expect(store.error).toBe("boom");
    expect(coordinator.dismissFeedback).toHaveBeenCalled();
  });

  it("a non-shot motion only flashes (nothing was announced)", () => {
    const { store, emit, audio } = makeStore([[]]);
    emit("repAnalyzing", { frameCount: 10, trigger: "settled" });
    expect(audio.cancels).toBe(1); // cuts any positioning cue
    emit("noShot", {
      window: { frames: [], startedAt: 0, endedAt: 1, trigger: "settled" },
      reason: "no-shot-detected",
    });
    expect(store.noShotFlash).toBe(true);
    expect(audio.sequence).toEqual([]);
  });

  it("pausing mid-cycle abandons it without resuming tracking", async () => {
    const { store, emit, audio, coordinator } = makeStore(
      [[processed("s1", 2, ["setPoint.hand_height"])]],
      { holdSpeech: true },
    );
    emit("repResult", repEvent());
    await vi.waitFor(() => expect(store.cycle).toBe("captured"));
    store.pause();
    audio.releaseSpeech();
    await new Promise((r) => setTimeout(r, 10));
    expect(store.cycle).toBe("tracking");
    expect(store.phase).toBe("paused");
    expect(coordinator.stop).toHaveBeenCalled();
    expect(coordinator.dismissFeedback).not.toHaveBeenCalled();
    expect(audio.earcons).not.toContain("ready");
  });

  it("'Not a shot?' excludes, re-averages, and cuts its readback short", async () => {
    const { store, emit, audio, excluded } = makeStore(
      [[processed("s1", 4, ["setPoint.elbow_bend"])]],
      { holdSpeech: true },
    );
    emit("repResult", repEvent());
    const next = async () => {
      await vi.waitFor(() => expect(audio.speaking).toBe(1));
      audio.releaseSpeech();
    };
    await next(); // "Shot captured"
    await next(); // "Analyzing"
    await vi.waitFor(() => expect(store.cycle).toBe("readback"));

    await store.excludeShot(1);
    expect(excluded).toEqual(["s1"]);
    expect(store.shots[0]!.excluded).toBe(true);
    expect(store.shotCount).toBe(0);
    expect(store.average).toBeNull();
    expect(store.feedback).toBeNull();
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
  });

  it("forwards arming to the coordinator", () => {
    const { store, coordinator } = makeStore([[]]);
    store.setArmed(false);
    expect(coordinator.setArmed).toHaveBeenCalledWith(false);
  });

  it("pause stops the coordinator; resume restarts", () => {
    const { store, coordinator } = makeStore([[]]);
    store.pause();
    expect(store.phase).toBe("paused");
    expect(coordinator.stop).toHaveBeenCalled();
    store.resume();
    expect(store.phase).toBe("ready");
    expect(coordinator.start).toHaveBeenCalledTimes(2); // start() + resume()
  });

  it("continues today's shots (counter + average) and numbers new ones after them", async () => {
    const { coordinator } = fakeCoordinator();
    const earlier = processed("old", 5, ["setPoint.hand_height"]);
    const store = new LivePracticeStore({
      coordinator,
      pipeline: fakePipeline([[processed("s2", 3, [])]]),
      shotStore: fakeStore().store,
      audio: createFakeAudio(),
      playerId: "p1",
      opts,
      fps: 30,
      targets,
      initialShots: [
        {
          index: 1,
          shotId: "old",
          overall: 5,
          worst: earlier.worst,
          scorecard: earlier.scorecard,
          excluded: false,
        },
      ],
    });
    expect(store.shotCount).toBe(1);
    expect(store.average).toBe(5);
    expect(store.running).toBe(false);
    store.start();
    expect(store.running).toBe(true);
    store.stop();
    expect(store.running).toBe(false);
  });

  it("toggleMute mutes the audio service", () => {
    const { store, audio } = makeStore([[]]);
    expect(store.muted).toBe(false);
    store.toggleMute();
    expect(store.muted).toBe(true);
    expect(audio.isMuted()).toBe(true);
  });
});

describe("LivePracticeStore — full-rate refinement", () => {
  it("announces when the quick pass sees a shot, scores only from the full-rate result", async () => {
    const { store, emit, audio, pipeline } = makeStore([
      [processed("s1", 2, ["setPoint.hand_height"])],
    ]);
    emit("repRefining", { quickShots: 1 });
    await vi.waitFor(() => expect(store.cycle).toBe("analyzing"));
    // Nothing scored or shown yet: the full-rate pass is still running.
    expect(pipeline.process).not.toHaveBeenCalled();
    expect(store.feedback).toBeNull();
    const ev = repEvent();
    emit("repResult", { ...ev, window: { ...ev.window, fullRate: true } });
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
    // Announced once, then the readback.
    expect(audio.sequence).toEqual([
      "earcon:captured",
      `speak:${CAPTURED_TEXT}`,
      `speak:${ANALYZING_TEXT}`,
      "speak:Hands, at set point, too low by 3.",
      "earcon:ready",
    ]);
    expect(pipeline.process).toHaveBeenCalledTimes(1);
  });

  it("stays quiet while re-checking a rep the quick pass saw no shot in", () => {
    const { store, emit, audio } = makeStore([[]]);
    emit("repRefining", { quickShots: 0 });
    expect(audio.sequence).toEqual([]);
    expect(store.cycle).toBe("tracking");
  });

  it("says 'not scored' when the full-rate pass finds no shot after 'captured'", async () => {
    const { store, emit, audio } = makeStore([[]]);
    emit("repRefining", { quickShots: 1 });
    emit("noShot", {
      window: { frames: [], startedAt: 0, endedAt: 1, trigger: "settled" },
      reason: "no-shot-detected",
    });
    await vi.waitFor(() =>
      expect(audio.sequence).toContain(`speak:${NOT_SCORED_TEXT}`),
    );
    await vi.waitFor(() => expect(store.cycle).toBe("tracking"));
  });
});
