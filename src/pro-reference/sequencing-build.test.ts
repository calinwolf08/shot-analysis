import { describe, expect, it } from "vitest";
import {
  buildProSequenceThresholds,
  withSequencing,
  type SequenceAttempt,
} from "./sequencing-build";

const shot = (
  player: string,
  angle: number,
  gaps: Record<string, number>,
): SequenceAttempt => ({
  player,
  angle,
  gaps,
});

describe("buildProSequenceThresholds", () => {
  it("band = pooled percentiles with every pro weighted equally", () => {
    const attempts = [
      // Pro a has many shots at 0.10; b and c one each at 0.30 / 0.50.
      ...Array.from({ length: 10 }, () =>
        shot("a", 5, { "seq.leg_low__legs_rise": 0.1 }),
      ),
      shot("b", 5, { "seq.leg_low__legs_rise": 0.3 }),
      shot("c", 5, { "seq.leg_low__legs_rise": 0.5 }),
    ];
    const { metrics, report } = buildProSequenceThresholds(attempts);
    const m = metrics["seq.leg_low__legs_rise"]!;
    expect(m.category).toBe("sequencing");
    expect(m.reportedOnly).toBe(false);
    expect(m.weight).toBe(1);
    // Median is pro b's value, not pro a's (a doesn't outvote the others).
    expect(report[0]!.median).toBeCloseTo(0.3, 5);
    expect(m.band[0]).toBeLessThan(0.3);
    expect(m.band[1]).toBeGreaterThan(0.3);
  });

  it("angle-sensitive gaps use only shots within their limit", () => {
    const attempts = [
      shot("a", 10, { "seq.set_point__legs_extend": 0.2 }),
      shot("b", 15, { "seq.set_point__legs_extend": 0.2 }),
      shot("c", 20, { "seq.set_point__legs_extend": 0.2 }),
      shot("d", 40, { "seq.set_point__legs_extend": 0.9 }),
    ];
    const { metrics, report } = buildProSequenceThresholds(attempts);
    expect(report[0]!.shots).toBe(3);
    expect(metrics["seq.set_point__legs_extend"]!.band[1]).toBeCloseTo(0.2, 5);
  });

  it("gaps whose events coincide in most shots, or seen in too few pros, aren't scored", () => {
    const attempts = [
      shot("a", 5, {
        "seq.ball_low__ball_rise": 0,
        "seq.legs_rise__set_point": 0.1,
      }),
      shot("b", 5, {
        "seq.ball_low__ball_rise": 0,
        "seq.legs_rise__set_point": 0.2,
      }),
      shot("c", 5, { "seq.ball_low__ball_rise": 0 }),
      shot("c", 5, { "seq.ball_low__ball_rise": 0.04 }),
    ];
    const { metrics, report } = buildProSequenceThresholds(attempts);
    expect(metrics["seq.ball_low__ball_rise"]!.reportedOnly).toBe(true);
    expect(metrics["seq.ball_low__ball_rise"]!.weight).toBe(0);
    expect(report.find((r) => r.id === "seq.ball_low__ball_rise")!.why).toMatch(
      /same frame/,
    );
    expect(metrics["seq.legs_rise__set_point"]!.reportedOnly).toBe(true);
    expect(report.find((r) => r.id === "seq.legs_rise__set_point")!.why).toBe(
      "only 2 pros",
    );
  });

  it("withSequencing replaces only the sequencing entries", () => {
    const base = {
      version: 1,
      metrics: {
        "load.depth_drop": {
          band: [0, 1] as [number, number],
          weight: 1,
          tightness: 1,
          coverage: 1,
          category: "load",
          label: "Depth drop",
          reportedOnly: false,
        },
        "seq.old__gap": {
          band: [0, 1] as [number, number],
          weight: 1,
          tightness: 1,
          coverage: 1,
          category: "sequencing",
          label: "Old",
          reportedOnly: false,
        },
      },
    };
    const { metrics } = buildProSequenceThresholds([
      shot("a", 5, { "seq.leg_low__legs_rise": 0.1 }),
    ]);
    const out = withSequencing(base, metrics);
    expect(Object.keys(out.metrics)).toEqual([
      "load.depth_drop",
      "seq.leg_low__legs_rise",
    ]);
    expect(out.metrics["load.depth_drop"]).toBe(
      base.metrics["load.depth_drop"],
    );
  });
});
