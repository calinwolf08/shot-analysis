import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { EVENT_PAD_AFTER, EVENT_PAD_BEFORE } from "../v3/labeled";
import type { SignalFrame } from "../v3/signals";
import {
  ALL_CHECK_KEYS,
  CHECKS,
  CHECK_DEFS,
  KEYFRAMES,
  STANDARD_CHECK_KEYS,
  checkKey,
  checkKind,
  parseCheckKey,
} from "./catalog";
import { computeShotKeyframes, type ShotKeyframes } from "./measure";
import {
  BALL_MOVING_SPEED,
  LEGS_RISING,
  LEGS_STRAIGHT,
  RISING_WEIGHT,
  TURNAROUND_MS,
  legsState,
} from "./ball-wait";
import { MIN_RAMP, buildKeyframeTargets, scoreCheck } from "./targets";

type Lm = { x: number; y: number; z?: number; visibility: number };
type F = { frameIndex: number; timestamp: number; landmarks: Lm[] | null };

const root = path.resolve(__dirname, "../../../test-data/stephen-curry-1");
const P = JSON.parse(
  fs.readFileSync(path.join(root, "poses.json"), "utf8"),
) as {
  width: number;
  height: number;
  frames: F[];
};
const L = JSON.parse(
  fs.readFileSync(path.join(root, "labels.json"), "utf8"),
) as {
  shots: ({ startFrame: number; endFrame: number } & Record<string, number>)[];
};
const windowOf = (s: { startFrame: number; endFrame: number }) =>
  P.frames.slice(
    Math.max(0, s.startFrame - EVENT_PAD_BEFORE),
    s.endFrame + EVENT_PAD_AFTER + 1,
  );
const measure = (frames: F[], aspect = P.width / P.height) =>
  computeShotKeyframes(frames as SignalFrame[], {
    aspect,
    shootingHand: "right",
  });
const shots: ShotKeyframes[] = L.shots.map((s) => measure(windowOf(s)));

describe("keyframe catalog", () => {
  it("has the agreed 50 checks, every one with a name, help and both phrases", () => {
    // 30 form checks (five at Arrival too), leg drive at four keyframes; no
    // knee bend at Set point (D34: the leg drive says it).
    // D37: elbow position (height, forward) everywhere, hand forward at the
    // last three, and hand height vs shoulder at Finish. D38: one upper-arm
    // angle replaces elbow height and forward.
    expect(ALL_CHECK_KEYS).toHaveLength(50);
    expect(ALL_CHECK_KEYS).not.toContain("setPoint.knee_bend");
    for (const c of CHECKS) {
      const d = CHECK_DEFS[c];
      expect(d.name, c).toBeTruthy();
      expect(d.help, c).toBeTruthy();
      expect(d.low, c).toMatch(/ too /);
      expect(d.high, c).toMatch(/ too /);
      expect(d.keyframes.length, c).toBeGreaterThan(0);
    }
    expect(CHECK_DEFS.ball_close.keyframes).toEqual(["setup", "load"]);
    expect(CHECK_DEFS.hold.keyframes).toEqual(["arrival"]);
    expect(CHECK_DEFS.ball_path.keyframes).toEqual(["rise"]);
    expect(CHECK_DEFS.load_depth.keyframes).toEqual(["load"]);
    expect(CHECK_DEFS.leg_drive.keyframes).toEqual([
      "setup",
      "load",
      "arrival",
      "setPoint",
    ]);
    // Wrist hinge is gone: the pose model doesn't see the hand well enough.
    expect(CHECKS as readonly string[]).not.toContain("wrist_hinge");
  });

  it("33 standards (32 scored), all real checks; the rest are style", () => {
    // D33: a knee bend floor at each shown keyframe, the form standards, and
    // sequencing as positions: the legs when the ball reaches set point and
    // when the release starts, and the hold. D34: the back at Load; no knee
    // bend at Set point. D35: hand height, ball close, elbow, back and hips
    // over knees at every position they apply to. D37: elbow position replaces
    // the elbow angle; hand forward and hand reach. D38: the upper-arm angle
    // for the elbow; hand height at Load is style. D39: ball keeps moving
    // at Release.
    expect(STANDARD_CHECK_KEYS).toHaveLength(33);
    expect(STANDARD_CHECK_KEYS).toContain("setPoint.ball_wait");
    expect(STANDARD_CHECK_KEYS).toContain("setup.back");
    expect(STANDARD_CHECK_KEYS).toContain("setPoint.elbow_lift");
    expect(STANDARD_CHECK_KEYS).not.toContain("setup.hand_height");
    expect(STANDARD_CHECK_KEYS).toContain("release.hand_reach");
    expect(STANDARD_CHECK_KEYS).not.toContain("setPoint.elbow_bend");
    expect(STANDARD_CHECK_KEYS).not.toContain("setup.leg_drive");
    for (const k of STANDARD_CHECK_KEYS) {
      expect(ALL_CHECK_KEYS, k).toContain(k);
      expect(checkKind(k)).toBe("standard");
    }
    expect(checkKind("load.knee_bend")).toBe("standard");
    expect(checkKind("rise.knee_bend")).toBe("style");
    expect(checkKind("load.load_depth")).toBe("style");
    expect(checkKind("arrival.hold")).toBe("standard");
    expect(checkKind("arrival.leg_drive")).toBe("standard");
    expect(checkKind("load.leg_drive")).toBe("style");
  });

  it("parses only check ids that exist at that keyframe", () => {
    expect(parseCheckKey("rise.knee_bend")).toEqual({
      keyframe: "rise",
      check: "knee_bend",
    });
    expect(parseCheckKey("rise.ball_close")).toBeNull();
    expect(parseCheckKey("follow.knee_bend")).toBeNull();
    expect(parseCheckKey("load.head_pitch")).toBeNull();
    for (const k of ALL_CHECK_KEYS) {
      const p = parseCheckKey(k)!;
      expect(checkKey(p.keyframe, p.check)).toBe(k);
    }
  });
});

describe("keyframe detection (Curry reference shots)", () => {
  it("finds all six keyframes, in shot order", () => {
    for (const s of shots) {
      const kf = KEYFRAMES.map((k) => s.keyframes[k]);
      expect(kf.every((x) => x !== null)).toBe(true);
      for (let i = 1; i < kf.length; i++)
        expect(kf[i]!).toBeGreaterThanOrEqual(kf[i - 1]!);
    }
  });

  it("agrees with the hand labels where there are some", () => {
    // Labels are whole frames at 30 fps; fast moments can be a frame or two off.
    L.shots.forEach((label, i) => {
      const s = shots[i]!;
      expect(
        Math.abs(s.keyframes.setPoint! - label.set_point!),
        `shot ${i} set point`,
      ).toBeLessThanOrEqual(2);
      expect(
        Math.abs(s.keyframes.release! - label.arms_fully_extended!),
        `shot ${i} release`,
      ).toBeLessThanOrEqual(3);
    });
    // Load is v3's ball-rise start (the turn is often a flat stretch): same bar as v3.
    const nearLoad = L.shots.filter(
      (label, i) =>
        Math.abs(shots[i]!.keyframes.load! - label.ball_starts_upward!) <= 2,
    );
    expect(nearLoad.length / L.shots.length).toBeGreaterThanOrEqual(0.7);
  });

  it("measures (nearly) every check, and the hold is never negative", () => {
    for (const s of shots) {
      expect(Object.keys(s.checks).sort()).toEqual([...ALL_CHECK_KEYS].sort());
      const reliable = Object.values(s.checks).filter((c) => c.reliable).length;
      // The shooting elbow / wrist can be hidden at Setup (ball in front of the
      // body), and hips over knees is gated wherever the knees are straight (D35).
      expect(reliable).toBeGreaterThanOrEqual(32);
      expect(s.checks["arrival.hold"]!.value).toBeGreaterThanOrEqual(0);
    }
  });

  it("reads sensible positions at the extremes of the shot", () => {
    for (const s of shots) {
      const v = (id: string) => s.checks[id]!.value;
      // Knees bend into the load and straighten by the release.
      expect(v("load.knee_bend")).toBeLessThan(v("release.knee_bend"));
      // The elbow is folded at set point and nearly straight at release.
      expect(v("setPoint.elbow_bend")).toBeLessThan(100);
      expect(v("release.elbow_bend")).toBeGreaterThan(145);
      // Hands go from hip height to above the head.
      expect(v("release.hand_height")).toBeGreaterThan(0.3);
      // Ball path: read on the way up, in front of the body.
      const bp = s.checks["rise.ball_path"]!;
      expect(bp.reliable).toBe(true);
      expect(bp.value).toBeGreaterThan(0);
      expect(bp.value).toBeLessThan(1.2);
      expect(bp.frame!).toBeLessThanOrEqual(Math.ceil(s.keyframes.setPoint!));
      // Load depth: hips below straight-leg height, not absurdly low.
      expect(v("load.load_depth")).toBeGreaterThan(0.6);
      expect(v("load.load_depth")).toBeLessThan(1);
      // ... read at the deepest knee bend: no deeper than at Load.
      const ld = s.checks["load.load_depth"]!;
      expect(ld.frame).not.toBeNull();
      expect(ld.frame!).toBeLessThanOrEqual(Math.ceil(s.keyframes.release!));
    }
  });

  it("is independent of the canvas size and aspect (same pixels, other frame)", () => {
    const s = L.shots[1]!;
    const frames = windowOf(s);
    // Pad the canvas: 1920×1080 → 2400×1600, skeleton shifted by (200, 300) px.
    const to = { w: 2400, h: 1600 };
    const moved = frames.map((f) => ({
      ...f,
      landmarks: f.landmarks
        ? f.landmarks.map((l) => ({
            ...l,
            x: (l.x * P.width + 200) / to.w,
            y: (l.y * P.height + 300) / to.h,
          }))
        : null,
    }));
    const a = measure(frames);
    const b = measure(moved, to.w / to.h);
    for (const [id, c] of Object.entries(a.checks)) {
      const d = b.checks[id]!;
      expect(d.reliable, id).toBe(c.reliable);
      if (c.reliable)
        expect(Math.abs(d.value - c.value), id).toBeLessThan(
          1e-6 * Math.max(1, Math.abs(c.value)),
        );
    }
  });
});

describe("sequencing as positions (generated fixtures)", () => {
  const GEN = path.resolve(
    __dirname,
    "../../../app/src-tests/fixtures/poses/generated",
  );
  const gen = (id: string) => {
    const p = JSON.parse(
      fs.readFileSync(path.join(GEN, `${id}.json`), "utf8"),
    ) as { width: number; height: number; frames: F[] };
    return computeShotKeyframes(p.frames as SignalFrame[], {
      aspect: p.width / p.height,
      shootingHand: "right",
    });
  };
  const v = (k: ShotKeyframes, id: string) => k.checks[id]!.value;

  it("Rise is where the wrist passes chest height, where ball path is read", () => {
    for (const s of shots) {
      expect(s.checks["rise.ball_path"]!.frame).toBe(
        Math.round(s.keyframes.rise!),
      );
    }
  });

  it("leg drive: 0 at the hips' lowest, up to 100; before the dip negative", () => {
    const b = gen("seq-base");
    expect(v(b, "setup.leg_drive")).toBeLessThan(-50);
    expect(v(b, "setPoint.leg_drive")).toBeGreaterThan(
      v(b, "arrival.leg_drive"),
    );
    expect(v(b, "setPoint.leg_drive")).toBeLessThan(97);
  });

  it("a release after the legs are straight reads ~100 at Set point, with a long hold", () => {
    for (const id of ["seq-release-late", "style-set-and-hold"]) {
      const k = gen(id);
      expect(v(k, "setPoint.leg_drive"), id).toBeGreaterThan(98);
      expect(v(k, "arrival.hold"), id).toBeGreaterThan(
        v(gen("seq-base"), "arrival.hold"),
      );
    }
  });

  it("the hold runs from Arrival (the ball slowing down) to Set point", () => {
    for (const s of shots) {
      const { arrival, setPoint, rise } = s.keyframes;
      expect(arrival!).toBeLessThanOrEqual(setPoint!);
      expect(arrival!).toBeGreaterThanOrEqual(rise!);
      expect(v(s, "arrival.hold") > 0).toBe(arrival! < setPoint!);
    }
  });
});

describe("ball keeps moving (D39)", () => {
  const GEN = path.resolve(
    __dirname,
    "../../../app/src-tests/fixtures/poses/generated",
  );
  const gen = (id: string) => {
    const p = JSON.parse(
      fs.readFileSync(path.join(GEN, `${id}.json`), "utf8"),
    ) as { width: number; height: number; frames: F[] };
    return computeShotKeyframes(p.frames as SignalFrame[], {
      aspect: p.width / p.height,
      shootingHand: "right",
    });
  };
  const wait = (k: ShotKeyframes) => k.checks["setPoint.ball_wait"]!.value;

  it("0 when the ball goes straight through set point", () => {
    for (const s of shots) {
      const { arrival, setPoint } = s.keyframes;
      if (arrival === setPoint) expect(wait(s)).toBe(0);
    }
  });

  it("never longer than Set point → Release; a longer hold waits longer", () => {
    for (const id of ["seq-base", "seq-release-late", "style-set-and-hold"]) {
      const k = gen(id);
      const r = k.ballRise!;
      expect(r.moving).toBe(BALL_MOVING_SPEED);
      expect(r.frames).toHaveLength(r.speeds.length);
      expect(r.times).toHaveLength(r.frames.length);
      // Set point → Release in seconds (the stored times are per sample).
      const ms = ((k.keyframes.setPoint! - k.keyframes.arrival!) / 30) * 1000;
      expect(wait(k), id).toBeLessThanOrEqual(ms + 1);
    }
    expect(wait(gen("style-set-and-hold"))).toBeGreaterThan(
      wait(gen("seq-base")),
    );
    expect(wait(gen("seq-release-late"))).toBeGreaterThan(
      wait(gen("seq-base")),
    );
  });

  it("splits the wait by the legs (D42): down → Set point, rising half, straight fully", () => {
    expect(legsState(LEGS_RISING - 0.1)).toBe("down");
    expect(legsState(LEGS_RISING)).toBe("rising");
    expect(legsState(LEGS_STRAIGHT)).toBe("straight");
    for (const id of ["seq-base", "seq-release-late", "style-set-and-hold"]) {
      const k = gen(id);
      const w = k.ballWait!;
      expect(w, id).not.toBeNull();
      // The Release check is the scored part; Set point's is the legs-down part.
      expect(wait(k)).toBeCloseTo(w.scored, 6);
      expect(k.checks["arrival.ball_early"]!.value).toBeCloseTo(w.down, 6);
      // Never more than half the rising part plus the straight part, and the
      // turnover allowance comes off at most TURNAROUND_MS.
      const full = w.rising * RISING_WEIGHT + w.straight;
      expect(w.scored).toBeLessThanOrEqual(full + 1e-9);
      expect(w.scored).toBeGreaterThanOrEqual(full - TURNAROUND_MS - 1e-9);
    }
  });

  it("speeds in torso lengths a second: the ball rises fast before set point", () => {
    const k = gen("seq-base");
    const r = k.ballRise!;
    const before = r.speeds.filter(
      (v, i) => v !== null && r.frames[i]! < k.keyframes.arrival!,
    ) as number[];
    expect(Math.max(...before)).toBeGreaterThan(BALL_MOVING_SPEED);
  });
});

describe("keyframe stability (same motion, sampled differently)", () => {
  const kfOf = (k: ShotKeyframes) => KEYFRAMES.map((x) => k.keyframes[x]);
  it("is deterministic: the same pose data gives the same keyframes", () => {
    for (const s of L.shots) {
      const w = windowOf(s);
      expect(measure(w)).toEqual(measure(w.map((f) => ({ ...f }))));
    }
  });

  it("a dropped frame almost never moves a keyframe by more than a frame", () => {
    const shifts: number[] = [];
    for (const [i, s] of L.shots.entries()) {
      const w = windowOf(s);
      const ref = kfOf(shots[i]!);
      for (let d = 5; d < w.length - 5; d++) {
        const got = kfOf(measure(w.filter((_, j) => j !== d)));
        got.forEach((x, k) => {
          // Never appears or disappears.
          expect(x === null, `shot ${i} drop ${d} ${KEYFRAMES[k]}`).toBe(
            ref[k] === null,
          );
          if (x !== null) shifts.push(Math.abs(x - ref[k]!));
        });
      }
    }
    const within = shifts.filter((x) => x <= 1).length / shifts.length;
    expect(within).toBeGreaterThanOrEqual(0.95);
  });
});

describe("keyframe targets", () => {
  const targets = buildKeyframeTargets(shots, {
    builtFrom: "test",
    shootingHand: "right",
    generatedAt: "x",
  });

  it("has a target for every check; needs 3+ reference values to score", () => {
    expect(Object.keys(targets.checks).sort()).toEqual(
      [...ALL_CHECK_KEYS].sort(),
    );
    for (const t of Object.values(targets.checks)) {
      expect(t.scored).toBe(t.n >= 3);
      expect(t.passMin).toBeLessThanOrEqual(t.passMax);
      expect(t.rampSd).toBeGreaterThanOrEqual(MIN_RAMP[t.unit]);
    }
  });

  it("scores 0 inside the band and 1 per spread outside, with a direction", () => {
    const t = targets.checks["rise.knee_bend"]!;
    expect(
      scoreCheck(t, { value: (t.passMin + t.passMax) / 2, reliable: true }),
    ).toMatchObject({ score: 0, direction: null });
    const low = scoreCheck(t, {
      value: t.passMin - 2 * t.rampSd,
      reliable: true,
    });
    expect(low.direction).toBe("low");
    expect(low.score).toBeCloseTo(2, 6);
    expect(
      scoreCheck(t, { value: t.passMax + t.rampSd, reliable: true }).direction,
    ).toBe("high");
    expect(scoreCheck(t, { value: NaN, reliable: false }).score).toBeNull();
    expect(scoreCheck(t, undefined).score).toBeNull();
  });

  it("a coach-set override can set the score step too", () => {
    const t = {
      ...targets.checks["rise.ball_path"]!,
      override: { passMin: 0, passMax: 0.72, scored: true, rampSd: 0.04 },
    };
    expect(scoreCheck(t, { value: 0.6, reliable: true }).score).toBe(0);
    const pulled = scoreCheck(t, { value: 0.84, reliable: true });
    expect(pulled.direction).toBe("high");
    expect(pulled.score).toBeCloseTo(3, 6);
  });

  it("keeps hand-set overrides across rebuilds", () => {
    const prev = {
      checks: {
        ...targets.checks,
        "arrival.hold": {
          ...targets.checks["arrival.hold"]!,
          override: { passMax: 30 },
        },
      },
    };
    const again = buildKeyframeTargets(
      shots,
      { builtFrom: "test", shootingHand: "right" },
      prev,
    );
    expect(again.checks["arrival.hold"]!.override).toEqual({ passMax: 30 });
    expect(
      scoreCheck(again.checks["arrival.hold"]!, { value: 20, reliable: true })
        .score,
    ).toBe(0);
  });
});
