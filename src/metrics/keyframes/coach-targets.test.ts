import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { STANDARD_CHECK_KEYS, checkKind } from "./catalog";
import {
  applyCoachTargets,
  releaseHandsMin,
  type CoachTargets,
} from "./coach-targets";
import { scoreCheck, type KeyframeTargets } from "./targets";

const read = <T>(p: string): T =>
  JSON.parse(fs.readFileSync(path.resolve(p), "utf8")) as T;
const coach = read<CoachTargets>("reference-data/coach-targets.json");
const shipped = read<KeyframeTargets>(
  "app/static/reference/live-targets-keyframes.json",
);

describe("coach targets", () => {
  it("covers exactly the standards, each with a reason", () => {
    expect(Object.keys(coach.checks).sort()).toEqual(
      [...STANDARD_CHECK_KEYS].sort(),
    );
    for (const c of Object.values(coach.checks)) {
      expect(c.passMin).toBeLessThan(c.passMax);
      expect(c.rampSd).toBeGreaterThan(0);
      expect(c.reason.length).toBeGreaterThan(20);
    }
  });

  it("the app's targets file carries them: standards scored, style never", () => {
    for (const [id, t] of Object.entries(shipped.checks)) {
      const c = coach.checks[id];
      if (checkKind(id) === "standard") {
        expect(t.override).toEqual({
          passMin: c!.passMin,
          passMax: c!.passMax,
          rampSd: c!.rampSd,
          // Hidden standards (release hands, the arc) stay unscored.
          scored: !c!.hidden,
        });
      } else {
        expect(t.override).toEqual({ scored: false });
        // A style check never scores, however far off.
        const far = t.passMax + 100 * t.rampSd;
        expect(scoreCheck(t, { value: far, reliable: true }).scored).toBe(
          false,
        );
      }
    }
    expect(shipped.releaseHands).toEqual({
      intercept: coach.releaseHands.intercept,
      slope: coach.releaseHands.slope,
      setPointMin: coach.releaseHands.setPointMin,
      setPointMax: coach.releaseHands.setPointMax,
    });
  });

  it("ships the sequencing zones without their reasons", () => {
    for (const [id, z] of Object.entries(coach.sequencing)) {
      const { reason: _r, sheet: _s, ...zone } = z;
      void _r;
      void _s;
      expect(shipped.sequencing?.[id]).toEqual(zone);
    }
  });

  it("ships the fault thresholds without their reasons", () => {
    for (const [id, t] of Object.entries(coach.faults)) {
      expect(shipped.faults?.[id]).toEqual({
        passMin: t.passMin,
        passMax: t.passMax,
      });
    }
  });

  it("applying again (a rebuild) gives the same overrides", () => {
    const again = applyCoachTargets(shipped, coach);
    expect(again.checks).toEqual(shipped.checks);
  });

  it("refuses a missing standard or a target on a style check", () => {
    const { ["release.back"]: _gone, ...rest } = coach.checks;
    void _gone;
    expect(() =>
      applyCoachTargets(shipped, { ...coach, checks: rest }),
    ).toThrow(/release.back/);
    expect(() =>
      applyCoachTargets(shipped, {
        ...coach,
        checks: {
          ...coach.checks,
          "setup.leg_drive": coach.checks["release.back"]!,
        },
      }),
    ).toThrow(/setup.leg_drive/);
  });

  it("release hands minimum follows set point height, clamped", () => {
    const w = coach.releaseHands;
    expect(releaseHandsMin(w, 0)).toBeCloseTo(w.intercept);
    expect(releaseHandsMin(w, null)).toBeCloseTo(w.intercept);
    expect(releaseHandsMin(w, -0.3)).toBeLessThan(releaseHandsMin(w, 0.2));
    expect(releaseHandsMin(w, -5)).toBeCloseTo(
      releaseHandsMin(w, w.setPointMin),
    );
    expect(releaseHandsMin(w, 5)).toBeCloseTo(
      releaseHandsMin(w, w.setPointMax),
    );
  });
});
