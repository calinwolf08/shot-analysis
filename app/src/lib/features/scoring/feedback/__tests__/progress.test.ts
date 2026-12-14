import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { KeyframeTargets } from "basketball-shot-analysis";
import { keyframesForPoses } from "../../keyframes";
import {
  dayStart,
  inRange,
  scoreShot,
  summarizeProgress,
  trendDescription,
  type ProgressShot,
} from "..";

const APP = join(__dirname, "../../../../../..");
const GEN = join(APP, "src-tests/fixtures/poses/generated");
const targets = JSON.parse(
  readFileSync(
    join(APP, "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
const cache = new Map<string, ReturnType<typeof scoreShot>>();
function score(id: string) {
  if (!cache.has(id)) {
    const p = JSON.parse(readFileSync(join(GEN, `${id}.json`), "utf8"));
    const k = keyframesForPoses(
      {
        fps: p.fps,
        width: p.width,
        height: p.height,
        frames: p.frames.map(
          (f: { frameIndex: number; timestamp: number; landmarks: [] }) => ({
            frameIndex: f.frameIndex,
            t: f.timestamp,
            landmarks: f.landmarks,
          }),
        ),
      },
      "right",
    );
    cache.set(id, scoreShot(k, targets));
  }
  return cache.get(id)!;
}

const NOW = new Date(2026, 11, 4, 18, 0).getTime();
const DAY = 86_400_000;
const at = (daysAgo: number, minute = 0) =>
  dayStart(NOW) - daysAgo * DAY + 10 * 3_600_000 + minute * 60_000;
const shot = (id: string, daysAgo: number, minute = 0): ProgressShot => ({
  createdAt: at(daysAgo, minute),
  score: score(id),
});

describe("progress ranges", () => {
  const shots = [
    shot("seq-release-late", 10),
    shot("seq-release-late", 10, 1),
    shot("fault-shoulder-shrug", 3),
    shot("seq-base", 0),
    shot("seq-base", 0, 1),
  ];
  it("Today, 7 days, Last 20, All time", () => {
    expect(inRange(shots, "today", NOW)).toHaveLength(2);
    expect(inRange(shots, "7d", NOW)).toHaveLength(3);
    expect(inRange(shots, "all", NOW)).toHaveLength(5);
    const many = Array.from({ length: 25 }, (_, i) => shot("seq-base", 30 - i));
    const last = inRange(many, "last20", NOW);
    expect(last).toHaveLength(20);
    expect(last[0]!.createdAt).toBe(at(25));
  });

  it("averages, change, trend per day", () => {
    const p = summarizeProgress(shots, "all", NOW);
    expect(p.shotCount).toBe(5);
    expect(p.dayCount).toBe(3);
    expect(p.trendBy).toBe("day");
    expect(p.trend).toHaveLength(3);
    for (const k of ["form", "timing"] as const) {
      const sc = [0, 1, 2, 3, 4].map((i) => shots[i]!.score.scores[k]!);
      expect(p[k]).toBeCloseTo(sc.reduce((a, b) => a + b) / 5, 1);
      // Last day vs first day.
      expect(p.change[k]).toBeCloseTo(sc[4]! - sc[0]!, 1);
    }
    expect(p.changeNote).toMatch(/^since [A-Z][a-z]{2} \d+$/);
    expect(trendDescription(p)).toMatch(
      /^Daily averages over 3 days: Form (rose|fell|held) from \d+ to \d+; Timing (rose|fell|held) from \d+ to \d+/,
    );
  });

  it("per shot for Today; too few to compare", () => {
    const p = summarizeProgress(shots, "today", NOW);
    expect(p.trendBy).toBe("shot");
    expect(p.trend).toHaveLength(2);
    expect(p.change).toEqual({ form: null, timing: null });
  });

  it("least consistent, most improved, faults", () => {
    // 4 late releases (legs straight at set point), then 4 in-zone shots.
    const s = [
      ...[0, 1, 2, 3].map((m) => shot("seq-release-late", 5, m)),
      ...[0, 1, 2, 3].map((m) => shot("seq-base", 1, m)),
      shot("fault-shoulder-shrug", 1, 9),
    ];
    const p = summarizeProgress(s, "all", NOW);
    // The fixtures sit deep: the knees at Set point (and, D36, other
    // checks) are out on every shot.
    expect(p.leastConsistent[0]!.inZone).toBe(0);
    const imp = p.mostImproved.find((x) => x.id === "setPoint.leg_drive");
    expect(imp).toBeDefined();
    expect(imp!.was).toBe(0);
    expect(imp!.inZone).toBe(1);
    expect(p.faults[0]).toMatchObject({
      id: "shoulder_shrug",
      count: 1,
      of: 9,
      label: "Shoulder shrug, at rise",
    });
  });

  it("empty range", () => {
    const p = summarizeProgress([], "7d", NOW);
    expect(p.shotCount).toBe(0);
    expect(p.form).toBeNull();
    expect(p.timing).toBeNull();
    expect(trendDescription(p)).toBe("No shots in this range.");
  });
});
