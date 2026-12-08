import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_CHECK_KEYS,
  type KeyframeTarget,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import {
  FEEDBACK_PRESETS,
  checksForAreas,
  ensureKeyframes,
  hasKeyframes,
  normalizeChecks,
  resolveEnabled,
  scoreOne,
  wholeScore,
} from "..";
import type { ShotReviewPoses } from "$lib/shared/db/repos";

/** Every check: band 0..10, spread 1 (so a value of 10 + n scores n). */
function targets(): KeyframeTargets {
  const checks: Record<string, KeyframeTarget> = {};
  for (const id of ALL_CHECK_KEYS) {
    const [keyframe, check] = id.split(".") as [never, never];
    checks[id] = {
      keyframe,
      check,
      unit: "deg",
      scored: true,
      ideal: 5,
      sd: 1,
      passMin: 0,
      passMax: 10,
      rampSd: 1,
      n: 7,
    };
  }
  return {
    version: 1,
    catalog: "keyframes",
    builtFrom: "test",
    shootingHand: "right",
    shots: 7,
    generatedAt: "x",
    notes: [],
    checks,
  };
}

/** All checks in range, except the given values. */
function shot(values: Record<string, number> = {}): ShotKeyframes {
  const checks: Record<string, ShotKeyframes["checks"][string]> = {};
  for (const id of ALL_CHECK_KEYS) {
    const [keyframe, check] = id.split(".") as [never, never];
    checks[id] = {
      keyframe,
      check,
      unit: "deg",
      value: values[id] ?? 5,
      reliable: true,
      frame: 10,
    };
  }
  return {
    schemaVersion: 12,
    keyframes: {
      setup: 1,
      load: 2,
      rise: 3,
      arrival: 4,
      setPoint: 4,
      release: 5,
    },
    checks,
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
      arrival: null,
      setPoint: null,
      release: null,
    },
  };
}

describe("per-check scores", () => {
  it("scores 0 in the band, +1 per spread outside, with its direction and words", () => {
    const sh = shot({ "rise.knee_bend": -4.2, "release.hand_height": 11 });
    const knee = scoreOne("rise.knee_bend", sh, targets())!;
    expect(knee.score).toBeCloseTo(4.2, 6);
    expect(knee.direction).toBe("low");
    expect(knee.phrase).toBe("Knees too bent");
    expect(knee.keyframe).toBe("rise");
    const hands = scoreOne("release.hand_height", sh, targets())!;
    expect(hands.score).toBeCloseTo(1, 6);
    expect(hands.phrase).toBe("Hands too high");
    const back = scoreOne("load.back", sh, targets())!;
    expect(back.score).toBe(0);
    expect(back.phrase).toBeNull();
  });

  it("marks unmeasured checks and skips unknown ids", () => {
    const sh = shot();
    const checks = {
      ...sh.checks,
      "rise.knee_bend": {
        ...sh.checks["rise.knee_bend"]!,
        value: NaN,
        reliable: false,
      },
    };
    const r = scoreOne("rise.knee_bend", { checks }, targets())!;
    expect(r.value).toBeNull();
    expect(r.note).toBe("not measured");
    expect(scoreOne("nope.nothing", sh, targets())).toBeNull();
  });

  it("shows whole numbers rounded up, capped at 10", () => {
    expect(wholeScore(0)).toBe(0);
    expect(wholeScore(0.04)).toBe(1);
    expect(wholeScore(2.1)).toBe(3);
    expect(wholeScore(3)).toBe(3);
    expect(wholeScore(9.5)).toBe(10);
    expect(wholeScore(42)).toBe(10);
  });
});

describe("old feedback filter (read into the focus)", () => {
  it("presets only name real checks; 'All feedback' is everything", () => {
    for (const p of FEEDBACK_PRESETS) {
      expect(normalizeChecks(p.checks), p.id).toEqual([...p.checks]);
      expect(p.checks.length, p.id).toBeGreaterThan(0);
    }
    expect(FEEDBACK_PRESETS[0]!.checks).toEqual(ALL_CHECK_KEYS);
  });

  it("maps the old focus areas onto the checks at those keyframes", () => {
    const load = checksForAreas(["load"]);
    expect(
      load.every((id) => id.startsWith("setup.") || id.startsWith("load.")),
    ).toBe(true);
    expect(load).toContain("load.knee_bend");
    expect(checksForAreas(["rhythm"])).toEqual(["setPoint.hold"]);
    expect(checksForAreas(["elbow"])).toEqual(checksForAreas(["set-point"])); // legacy id
    expect(checksForAreas([])).toEqual([]);
  });

  it("prefers the saved filter, then the old areas, else everything", () => {
    expect(resolveEnabled(["rise.knee_bend", "nope"], ["load"])).toEqual(
      new Set(["rise.knee_bend"]),
    );
    expect(resolveEnabled(null, ["release"])).toEqual(
      new Set(checksForAreas(["release"])),
    );
    expect(resolveEnabled(null, [])).toBeNull();
    expect(resolveEnabled([], ["load"])).toEqual(new Set());
  });
});

describe("stored shots", () => {
  const root = join(
    __dirname,
    "../../../../../../../test-data/stephen-curry-1",
  );
  const P = JSON.parse(readFileSync(join(root, "poses.json"), "utf8")) as {
    width: number;
    height: number;
    fps?: number;
    frames: {
      frameIndex: number;
      timestamp: number;
      landmarks: { x: number; y: number; visibility: number }[] | null;
    }[];
  };
  const poses: ShotReviewPoses = {
    fps: 30,
    width: P.width,
    height: P.height,
    frames: P.frames.slice(130, 185).map((f, i) => ({
      frameIndex: i,
      t: f.timestamp,
      landmarks: f.landmarks ?? [],
    })),
  };

  it("computes keyframe checks from the pose track once, then keeps them", () => {
    const first = ensureKeyframes({} as never, poses, "right")!;
    expect(first.recomputed).toBe(true);
    expect(hasKeyframes(first.analysis)).toBe(true);
    expect(Object.keys(first.analysis.keyframes!.checks)).toHaveLength(39);
    const again = ensureKeyframes(first.analysis, poses, "right")!;
    expect(again.recomputed).toBe(false);
    expect(ensureKeyframes({} as never, null, "right")).toBeNull();
  });
});
