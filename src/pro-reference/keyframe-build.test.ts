import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYFRAME_BUILD_CONFIG,
  buildProKeyframeTargets,
  checkExclusion,
  keyframeAngleLimit,
  keyframeBuildConfig,
  keyframeLabelEvents,
  scoreAttempt,
  type KeyframeAttemptValues,
} from "./keyframe-build";

/** n attempts for a player, each check's value = base[id] + a small wobble. */
function shots(
  player: string,
  n: number,
  base: Record<string, number>,
  wobble: number,
  angle = 0,
): KeyframeAttemptValues[] {
  return Array.from({ length: n }, (_, i) => ({
    player,
    clip: "c1",
    shotNumber: i + 1,
    angle,
    values: Object.fromEntries(
      Object.entries(base).map(([k, v]) => [
        k,
        v + (wobble * (((i * 7) % 5) - 2)) / 2,
      ]),
    ),
  }));
}

const players = {
  a: { name: "A", shootingHand: "right" as const },
  b: { name: "B", shootingHand: "right" as const },
  c: { name: "C", shootingHand: "left" as const },
};

describe("keyframe angle limits", () => {
  it("arm checks need a squarer view than in-plane checks", () => {
    expect(keyframeAngleLimit("load.knee_bend")).toBe(25);
    expect(keyframeAngleLimit("setPoint.elbow_bend")).toBe(15);
    expect(keyframeAngleLimit("release.wrist_hinge")).toBe(15);
    expect(keyframeAngleLimit("setPoint.hold")).toBe(25);
    expect(keyframeAngleLimit("load.knee_bend", { "load.knee_bend": 10 })).toBe(
      10,
    );
    expect(keyframeAngleLimit("nonsense.id")).toBe(0);
    // A check-wide override applies to every keyframe; a full id wins over it.
    expect(keyframeAngleLimit("rise.back", { back: 40 })).toBe(40);
    expect(keyframeAngleLimit("rise.back", { back: 40, "rise.back": 30 })).toBe(
      30,
    );
  });

  it("checkExclusion: unreliable, flagged, over the angle limit", () => {
    const primary = {
      checks: {
        "load.knee_bend": { value: 120, reliable: true },
        "setPoint.elbow_bend": { value: 80, reliable: true },
        "rise.back": { value: NaN, reliable: false, note: "not measurable" },
      },
    } as never;
    const m = { primary, angle: 20 };
    expect(checkExclusion(m, "load.knee_bend", {})).toBeNull();
    expect(checkExclusion(m, "setPoint.elbow_bend", {})).toBe(
      "over camera-angle limit",
    );
    expect(checkExclusion(m, "rise.back", {})).toBe("not measurable");
    expect(
      checkExclusion(m, "load.knee_bend", { "load.knee_bend": "hidden" }),
    ).toBe("flagged: hidden");
  });
});

describe("keyframe labels → events", () => {
  it("maps the reviewer's keyframes onto the events they replace", () => {
    expect(
      keyframeLabelEvents({ setup: 10, load: 20, setPoint: 30, release: 33 }),
    ).toEqual({
      ballDropStart: 10,
      ballRiseStart: 20,
      ballLowest: 20,
      setPoint: 30,
      armExtended: 33,
    });
    // Old v3 label keys and Rise (derived) are not keyframe overrides.
    expect(keyframeLabelEvents({ set_point: 30, rise: 25 })).toEqual({});
  });
});

describe("buildProKeyframeTargets", () => {
  const base = { "load.knee_bend": 120, "setPoint.elbow_bend": 80 };

  it("bands are pooled percentiles with every pro counting equally", () => {
    const attempts = [
      ...shots("a", 20, { ...base, "load.knee_bend": 110 }, 2),
      ...shots("b", 4, { ...base, "load.knee_bend": 130 }, 2),
      ...shots("c", 4, { ...base, "load.knee_bend": 120 }, 2),
    ];
    const r = buildProKeyframeTargets({ attempts, players, generatedAt: "t" });
    const t = r.targets.checks["load.knee_bend"]!;
    // A pro with 5× the shots doesn't drag the median to their value.
    expect(t.ideal).toBeGreaterThan(115);
    expect(t.ideal).toBeLessThan(125);
    expect(t.passMin).toBeLessThan(t.ideal);
    expect(t.passMax).toBeGreaterThan(t.ideal);
    expect(t.players).toBe(3);
    expect(t.keyframe).toBe("load");
    expect(t.check).toBe("knee_bend");
    expect(r.targets.catalog).toBe("keyframes");
    expect(r.profiles.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(r.profiles[0]!.checks["load.knee_bend"]!.value).toBeCloseTo(110, 0);
  });

  it("pros who disagree far more than they vary → style, unscored", () => {
    const attempts = [
      ...shots("a", 6, { ...base, "setPoint.elbow_bend": 60 }, 1),
      ...shots("b", 6, { ...base, "setPoint.elbow_bend": 80 }, 1),
      ...shots("c", 6, { ...base, "setPoint.elbow_bend": 100 }, 1),
    ];
    const r = buildProKeyframeTargets({ attempts, players });
    expect(r.targets.checks["setPoint.elbow_bend"]!.style).toBe(true);
    expect(r.targets.checks["setPoint.elbow_bend"]!.scored).toBe(false);
    // Same knee bend for everyone (only shot-to-shot wobble): scored.
    expect(r.targets.checks["load.knee_bend"]!.style).toBe(false);
    expect(r.targets.checks["load.knee_bend"]!.scored).toBe(true);
    const scoredStyle = buildProKeyframeTargets({
      attempts,
      players,
      config: { ...DEFAULT_KEYFRAME_BUILD_CONFIG, styleScored: true },
    });
    expect(scoredStyle.targets.checks["setPoint.elbow_bend"]!.scored).toBe(
      true,
    );
  });

  it("a pro needs minValuesPerPlayer values of a check to count", () => {
    const attempts = [
      ...shots("a", 5, base, 1),
      ...shots("b", 5, base, 1),
      ...shots("c", 2, { ...base, "load.knee_bend": 170 }, 1),
    ];
    const r = buildProKeyframeTargets({ attempts, players });
    expect(r.targets.checks["load.knee_bend"]!.players).toBe(2);
    expect(r.targets.checks["load.knee_bend"]!.passMax).toBeLessThan(130);
  });

  it("spread is floored per unit; overrides from a pro build survive", () => {
    const attempts = [...shots("a", 5, base, 0), ...shots("b", 5, base, 0)];
    const first = buildProKeyframeTargets({ attempts, players });
    expect(first.targets.checks["load.knee_bend"]!.rampSd).toBe(3);
    const prev = {
      checks: {
        "load.knee_bend": {
          ...first.targets.checks["load.knee_bend"]!,
          override: { passMin: 100, passMax: 140 },
        },
      },
    };
    const again = buildProKeyframeTargets({
      attempts,
      players,
      previous: prev,
    });
    expect(again.targets.checks["load.knee_bend"]!.override).toEqual({
      passMin: 100,
      passMax: 140,
    });
  });

  it("is deterministic", () => {
    const attempts = [...shots("a", 5, base, 2), ...shots("b", 6, base, 3, 10)];
    const a = buildProKeyframeTargets({ attempts, players, generatedAt: "t" });
    const b = buildProKeyframeTargets({ attempts, players, generatedAt: "t" });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("config merges over defaults", () => {
    const c = keyframeBuildConfig({ percentiles: { default: [0.1, 0.9] } });
    expect(c.percentiles.default).toEqual([0.1, 0.9]);
    expect(c.styleRatio).toBe(DEFAULT_KEYFRAME_BUILD_CONFIG.styleRatio);
  });
});

describe("scoreAttempt (the app's rule)", () => {
  it("check → keyframe mean → overall mean", () => {
    const targets = {
      checks: {
        "load.knee_bend": {
          keyframe: "load",
          check: "knee_bend",
          unit: "deg",
          scored: true,
          ideal: 120,
          sd: 3,
          passMin: 115,
          passMax: 125,
          rampSd: 5,
          n: 10,
        },
        "load.back": {
          keyframe: "load",
          check: "back",
          unit: "deg",
          scored: true,
          ideal: 10,
          sd: 3,
          passMin: 5,
          passMax: 15,
          rampSd: 5,
          n: 10,
        },
        "release.elbow_bend": {
          keyframe: "release",
          check: "elbow_bend",
          unit: "deg",
          scored: false,
          ideal: 170,
          sd: 3,
          passMin: 165,
          passMax: 175,
          rampSd: 5,
          n: 10,
        },
      },
    } as never;
    const card = scoreAttempt(
      { "load.knee_bend": 135, "load.back": 10, "release.elbow_bend": 100 },
      targets,
    );
    expect(card.checks["load.knee_bend"]).toBeCloseTo(2);
    expect(card.checks["load.back"]).toBe(0);
    expect(card.checks["release.elbow_bend"]).toBeUndefined();
    expect(card.keyframes.load).toBeCloseTo(1);
    expect(card.keyframes.release).toBeNull();
    expect(card.overall).toBeCloseTo(1);
  });
});
