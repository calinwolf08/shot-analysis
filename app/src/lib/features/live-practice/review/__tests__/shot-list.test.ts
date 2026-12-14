import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  STANDARD_CHECK_KEYS,
  type KeyframeTargets,
} from "basketball-shot-analysis";
import { keyframesForPoses } from "$lib/features/scoring/keyframes";
import {
  ALL_IN_ZONE,
  DEFAULT_FOCUS,
  readbackItems,
  scoreShot,
} from "$lib/features/scoring/feedback";
import {
  REANALYSIS_UNAVAILABLE,
  dayLabel,
  groupByDay,
  shotNote,
  timeLabel,
} from "../shot-list";

const at = (y: number, mo: number, d: number, h = 12, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 11, 17, 15, 30);

describe("dayLabel", () => {
  it("names today and yesterday by local calendar day", () => {
    expect(dayLabel(at(2026, 11, 17, 0, 5), NOW)).toBe("Today");
    expect(dayLabel(at(2026, 11, 16, 23, 59), NOW)).toBe("Yesterday");
  });
  it("uses a short date otherwise, with the year only when different", () => {
    expect(dayLabel(at(2026, 11, 14), NOW)).toMatch(/Nov/);
    expect(dayLabel(at(2026, 11, 14), NOW)).not.toMatch(/2026/);
    expect(dayLabel(at(2025, 11, 14), NOW)).toMatch(/2025/);
  });
});

describe("timeLabel", () => {
  it("formats a clock time", () => {
    expect(timeLabel(at(2026, 11, 17, 16, 12))).toMatch(/4:12|16:12/);
  });
});

describe("groupByDay", () => {
  it("groups newest-first rows under day headers, preserving order", () => {
    const rows = [
      { id: "a", createdAt: at(2026, 11, 17, 15) },
      { id: "b", createdAt: at(2026, 11, 17, 9) },
      { id: "c", createdAt: at(2026, 11, 16, 20) },
      { id: "d", createdAt: at(2026, 11, 2, 8) },
    ];
    const groups = groupByDay(rows, NOW);
    expect(groups.map((g) => g.label.replace(/\d+/, "#"))).toEqual([
      "Today",
      "Yesterday",
      expect.stringMatching(/Nov/),
    ]);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([
      ["a", "b"],
      ["c"],
      ["d"],
    ]);
  });
});

describe("shotNote", () => {
  const APP = join(__dirname, "../../../../../..");
  const GEN = join(APP, "src-tests/fixtures/poses/generated");
  const targets = JSON.parse(
    readFileSync(
      join(APP, "static/reference/live-targets-keyframes.json"),
      "utf8",
    ),
  ) as KeyframeTargets;
  function score(id: string) {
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
    return scoreShot(k, targets);
  }

  it("is the first thing the readback says", () => {
    const s = score("seq-release-late");
    expect(shotNote(s, DEFAULT_FOCUS)).toBe(
      readbackItems(s, DEFAULT_FOCUS)[0]!.text,
    );
    // A late release: the ball waits at set point while the legs finish (D39).
    expect(shotNote(s, DEFAULT_FOCUS)).toMatch(
      /^Ball, at release, waits too long/,
    );
    expect(readbackItems(s, DEFAULT_FOCUS)[1]!.text).toMatch(
      /^Legs, at release/,
    );
  });
  it("follows the focus", () => {
    const s = score("seq-release-late");
    const noLegs = {
      ...DEFAULT_FOCUS,
      form: STANDARD_CHECK_KEYS.filter((k) => k !== "setPoint.leg_drive"),
    };
    expect(shotNote(s, noLegs)).not.toMatch(/^Legs/);
  });
  it("says all in zone when nothing in the focus is off", () => {
    const s = score("seq-release-late");
    const none = { ...DEFAULT_FOCUS, form: [], faults: false };
    expect(shotNote(s, none)).toBe(ALL_IN_ZONE);
  });
  it("flags an old shot that can't be re-analyzed", () => {
    expect(shotNote(null, DEFAULT_FOCUS)).toBe(REANALYSIS_UNAVAILABLE);
  });
});
