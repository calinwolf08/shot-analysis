import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  KEYFRAME_SCHEMA_VERSION,
  type PoseData,
} from "basketball-shot-analysis";
import { profileForLevel } from "$lib/features/assessment";
import type { AnalyzeOptions } from "$lib/features/analysis";
import type { KeyframeTargets } from "basketball-shot-analysis";
import {
  POSE_PAD_AFTER,
  POSE_PAD_BEFORE,
  ensureKeyframes,
  keyframesForPoses,
} from "$lib/features/scoring/keyframes";
import { scoreShot } from "$lib/features/scoring/feedback/score";
import {
  allowedOrientations,
  analyzeAndScore,
  handsCameDown,
} from "../core";

// Real assets (tests run with cwd = app/).
const targets = JSON.parse(
  readFileSync(
    join(process.cwd(), "static", "reference", "live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
const pose = JSON.parse(
  readFileSync(
    join(
      process.cwd(),
      "src-tests",
      "fixtures",
      "poses",
      "20201212_134104.json",
    ),
    "utf8",
  ),
) as PoseData;

const opts: AnalyzeOptions = {
  shootingHand: "right",
  profile: profileForLevel("high-school"),
};

describe("analyzeAndScore (isomorphic core)", () => {
  it("analyzes a pose window and scores each detected shot", () => {
    const { shots, rejected } = analyzeAndScore(pose, opts, targets);
    expect(shots.length).toBeGreaterThanOrEqual(1);
    expect(rejected).toEqual([]);
    // The fixture is side-on, shooting (right) arm nearest the camera.
    expect(shots[0]!.analysis.orientation).toBe("side-right");

    const { score, analysis, reviewPoses } = shots[0]!;
    // Sequencing and Form /100, from the shot's checks.
    for (const n of [score.sequencing.score, score.form.score]) {
      expect(n).not.toBeNull();
      expect(n!).toBeGreaterThanOrEqual(0);
      expect(n!).toBeLessThanOrEqual(100);
    }
    for (const c of score.form.standards) {
      if (c.score !== null) expect(c.score).toBeGreaterThanOrEqual(0);
    }
    // The shot's keyframes were found; the checks travel with the analysis.
    expect(analysis.keyframes).toBeDefined();
    expect(Object.values(analysis.keyframes!.keyframes)).not.toContain(null);
    expect(score).toEqual(scoreShot(analysis.keyframes!, targets));

    // Review poses: the shot's frame range plus context on each side (as far
    // as the window allows), aligned with the analysis indexes.
    const first = reviewPoses.frames[0]!.frameIndex;
    const last = reviewPoses.frames.at(-1)!.frameIndex;
    expect(first).toBe(
      Math.max(0, analysis.frameRange.start - POSE_PAD_BEFORE),
    );
    expect(last).toBeLessThanOrEqual(analysis.frameRange.end + POSE_PAD_AFTER);
    expect(last).toBeGreaterThan(analysis.frameRange.end);
    expect(reviewPoses.fps).toBe(pose.fps);
    // Real capture times (ms) travel with each frame.
    expect(typeof reviewPoses.frames[0]!.t).toBe("number");
    // The source size travels with the poses so the review can draw them
    // undistorted (the fixture is portrait 1080×1920).
    expect(reviewPoses.width).toBe(1080);
    expect(reviewPoses.height).toBe(1920);
  });

  it("a recompute from the stored pose track equals what live stored", () => {
    const { shots } = analyzeAndScore(pose, opts, targets);
    const { analysis, reviewPoses } = shots[0]!;
    // Round-trip the track through JSON, as storage does.
    const stored = JSON.parse(JSON.stringify(reviewPoses));
    const again = keyframesForPoses(stored, "right");
    for (const [id, c] of Object.entries(analysis.keyframes!.checks)) {
      const r = again.checks[id]!;
      expect(r.reliable, id).toBe(c.reliable);
      if (c.reliable) expect(r.value, id).toBeCloseTo(c.value, 6);
    }
    // And a shot stored before the keyframe checks is migrated to the same score.
    const { keyframes: _drop, ...old } = analysis;
    const migrated = ensureKeyframes(old, stored, "right")!;
    expect(migrated.recomputed).toBe(true);
    const a = scoreShot(migrated.analysis.keyframes!, targets);
    const b = scoreShot(analysis.keyframes!, targets);
    expect(a.sequencing.score!).toBeCloseTo(b.sequencing.score!, 6);
    expect(a.form.score!).toBeCloseTo(b.form.score!, 6);
    // An older definition is recomputed too…
    const outdated = {
      ...analysis,
      keyframes: { ...analysis.keyframes!, schemaVersion: 0 },
    } as unknown as typeof analysis;
    const refreshed = ensureKeyframes(outdated, stored, "right")!;
    expect(refreshed.recomputed).toBe(true);
    expect(refreshed.analysis.keyframes!.schemaVersion).toBe(
      KEYFRAME_SCHEMA_VERSION,
    );
    // A shot stored at schema 6 gains sequencing and the view check.
    const v6 = {
      ...analysis,
      keyframes: {
        ...analysis.keyframes!,
        schemaVersion: 6,
        sequencing: undefined,
        view: undefined,
      },
    } as unknown as typeof analysis;
    const up = ensureKeyframes(v6, stored, "right")!.analysis.keyframes!;
    expect(up.sequencing?.checks["seq.release"].offsetMs).not.toBeNull();
    expect(up.view).toEqual(analysis.keyframes!.view);
    expect(up.sequencing).toEqual(analysis.keyframes!.sequencing);
    // …but without a track it keeps what it has.
    expect(ensureKeyframes(outdated, null, "right")!.recomputed).toBe(false);
    // Already current → untouched; no pose track → can't migrate.
    expect(ensureKeyframes(analysis, null, "right")!.recomputed).toBe(false);
    expect(ensureKeyframes(old, null, "right")).toBeNull();
  });

  it("omits the size when the pose data doesn't know it (1×1 placeholder)", () => {
    const unknown: PoseData = { ...pose, width: 1, height: 1 };
    const { shots } = analyzeAndScore(unknown, opts, targets);
    expect(shots[0]!.reviewPoses.width).toBeUndefined();
  });

  it("returns no shots (not an error) for a window too short to detect one", () => {
    const tiny: PoseData = { ...pose, frames: pose.frames.slice(0, 3) };
    const { shots } = analyzeAndScore(tiny, opts, targets);
    expect(Array.isArray(shots)).toBe(true);
  });
});

describe("orientation gate", () => {
  const load = (id: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), "src-tests", "fixtures", "poses", `${id}.json`),
        "utf8",
      ),
    ) as PoseData;

  it("allows only the shooting-arm side", () => {
    expect(allowedOrientations("right")).toEqual(["side-right"]);
    expect(allowedOrientations("left")).toEqual(["side-left"]);
  });

  it("rejects the same side-right shot for a left-handed shooter", () => {
    const { shots, rejected } = analyzeAndScore(
      pose,
      { ...opts, shootingHand: "left" },
      targets,
    );
    expect(shots).toEqual([]);
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected[0]).toMatchObject({
      reason: "orientation",
      orientation: "side-right",
      allowed: ["side-left"],
    });
  });

  it("keeps only side-right shots from a mixed-angle session", () => {
    // Labeled: side-left, behind-left ×2, behind, behind-right, side-right ×2.
    const mixed = load("20190804_140654");
    const { shots, rejected } = analyzeAndScore(mixed, opts, targets);
    expect(shots.length).toBeGreaterThanOrEqual(1);
    expect(shots.every((s) => s.analysis.orientation === "side-right")).toBe(
      true,
    );
    expect(rejected.length).toBeGreaterThanOrEqual(3);
    expect(rejected.every((r) => r.orientation !== "side-right")).toBe(true);
  });

  it("reads the near side as the shooting side for an accepted shot", () => {
    const { shots } = analyzeAndScore(pose, opts, targets);
    expect(shots[0]!.analysis.keyframes!.nearSide).toBe("right");
  });
});

describe("one shot per rep (focusIndex)", () => {
  // Labeled: side-right [84-111], front [245-270], front-right [392-418].
  const multi = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        "src-tests",
        "fixtures",
        "poses",
        "20190103_180930.json",
      ),
      "utf8",
    ),
  ) as PoseData;

  it("without a focus, every detected shot is considered", () => {
    const { shots, rejected } = analyzeAndScore(multi, opts, targets);
    expect(shots.length + rejected.length).toBe(3);
  });

  it("keeps only the shot at the rep trigger", () => {
    const { shots, rejected } = analyzeAndScore(
      multi,
      opts,
      targets,
      undefined,
      95,
    );
    expect(shots).toHaveLength(1);
    expect(rejected).toEqual([]);
    expect(shots[0]!.analysis.orientation).toBe("side-right");
  });

  it("gates the focused shot alone (a front-on rep isn't replaced by another)", () => {
    const { shots, rejected } = analyzeAndScore(
      multi,
      opts,
      targets,
      undefined,
      255,
    );
    expect(shots).toEqual([]);
    expect(rejected).toHaveLength(1);
  });
});

describe("a rep whose start wasn't tracked (missedStartMs)", () => {
  // Cut the track just after the first shot's Setup: tracking began mid-dip.
  const first = analyzeAndScore(pose, opts, targets).shots[0]!;
  const setupFrame = first.reviewPoses.frames.find(
    (f) =>
      f.frameIndex >= Math.floor(first.analysis.keyframes!.keyframes.setup!),
  )!;
  const cutAt = pose.frames.findIndex(
    (f) => f.timestamp * 1000 > (setupFrame.t ?? 0) + 30,
  );
  const cut: PoseData = { ...pose, frames: pose.frames.slice(cutAt) };
  const setupChecks = (r: ReturnType<typeof analyzeAndScore>) =>
    Object.values(r.shots[0]!.analysis.keyframes!.checks).filter(
      (c) => c.keyframe === "setup",
    );

  it("leaves Setup unscored when it sits at the first tracked frame", () => {
    const r = analyzeAndScore(cut, opts, targets, undefined, undefined, 1000);
    expect(r.shots.length).toBeGreaterThan(0);
    const setup = setupChecks(r);
    expect(setup.length).toBeGreaterThan(0);
    expect(setup.every((c) => !c.reliable)).toBe(true);
    // The rest is still measured.
    expect(
      r.shots[0]!.analysis.keyframes!.checks["release.elbow_bend"]!.reliable,
    ).toBe(true);
  });

  it("scores Setup as usual when the whole pre-roll was tracked", () => {
    const r = analyzeAndScore(pose, opts, targets, undefined, undefined, 0);
    expect(setupChecks(r).some((c) => c.reliable)).toBe(true);
  });
});

describe("side-on view check", () => {
  it("rejects a shot whose guide arm is nearest the camera (not scored, not stored)", () => {
    // The side-right fixture with the arms' visibility swapped: the pose now
    // sees the guide (left) arm best, as from the guide-arm side.
    const swapped: PoseData = {
      ...pose,
      frames: pose.frames.map((f) => {
        if (!f.landmarks?.length) return f;
        const lm = f.landmarks.map((l) => ({ ...l }));
        for (const [r, l] of [
          [14, 13],
          [16, 15],
        ] as const) {
          const v = lm[r]!.visibility;
          lm[r]!.visibility = lm[l]!.visibility;
          lm[l]!.visibility = v;
        }
        return { ...f, landmarks: lm };
      }),
    };
    const { shots, rejected } = analyzeAndScore(swapped, opts, targets);
    expect(shots).toEqual([]);
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected.some((r) => r.reason === "view")).toBe(true);
  });
});

describe("handsCameDown (a held follow-through isn't a shot)", () => {
  // Shoulder (12) at y 0.4; the wrist (16) at the given y per frame.
  const frames = (ys: number[]) =>
    ys.map((y, i) => {
      const landmarks = Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        visibility: 1,
      }));
      landmarks[12] = { x: 0.5, y: 0.4, visibility: 1 };
      landmarks[16] = { x: 0.5, y, visibility: 1 };
      return { frameIndex: i, landmarks };
    });

  it("a shot brings the wrist up from below the shoulder", () => {
    expect(handsCameDown(frames([0.6, 0.5, 0.3, 0.2]), "right", 3)).toBe(true);
  });
  it("an arm held up the whole way never came down", () => {
    expect(handsCameDown(frames([0.2, 0.25, 0.2, 0.6]), "right", 2)).toBe(
      false,
    );
  });
});
