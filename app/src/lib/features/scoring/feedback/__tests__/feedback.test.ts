import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { KeyframeTargets, ShotKeyframes } from "basketball-shot-analysis";
import { keyframesForPoses } from "../../keyframes";
import {
  ALL_IN_ZONE,
  ARC_HINT,
  DEFAULT_FOCUS,
  formText,
  itemBand,
  itemPoints,
  readbackItems,
  readbackText,
  resolveFocus,
  scoreBand,
  scoreShot,
  tabScore,
  type FeedbackFocus,
} from "..";

const APP = join(__dirname, "../../../../../..");
const GEN = join(APP, "src-tests/fixtures/poses/generated");
const targets = JSON.parse(
  readFileSync(
    join(APP, "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;

const cache = new Map<string, ShotKeyframes>();
function fixture(id: string): ShotKeyframes {
  if (!cache.has(id)) {
    const p = JSON.parse(readFileSync(join(GEN, `${id}.json`), "utf8"));
    cache.set(
      id,
      keyframesForPoses(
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
      ),
    );
  }
  return cache.get(id)!;
}
const spoken = (id: string, focus: FeedbackFocus = DEFAULT_FOCUS) =>
  readbackText(readbackItems(scoreShot(fixture(id), targets), focus));

describe("scores /100", () => {
  it("item points, tab score and bands", () => {
    expect(itemPoints(0)).toBe(10);
    expect(itemPoints(2.1)).toBe(7); // shown 3
    expect(itemPoints(14)).toBe(0);
    expect(tabScore([10, 6])).toBe(80);
    expect(tabScore([10, 10, 9])).toBe(96.7);
    expect(tabScore([])).toBeNull();
    expect(scoreBand(80)).toBe("green");
    expect(scoreBand(79.9)).toBe("yellow");
    expect(scoreBand(60)).toBe("yellow");
    expect(scoreBand(59.9)).toBe("red");
    expect(scoreBand(null)).toBeNull();
    expect(itemBand(0)).toBe("green");
    expect(itemBand(0.2)).toBe("yellow");
    expect(itemBand(3)).toBe("yellow");
    expect(itemBand(3.1)).toBe("red");
  });

  it("the base shot is in zone: 100 / 100", () => {
    const s = scoreShot(fixture("seq-base"), targets);
    expect(s.sequencing.score).toBe(100);
    expect(s.form.score).toBe(100);
    expect(s.form.standards).toHaveLength(8);
    expect(s.form.faults.every((f) => f.fails === false)).toBe(true);
    expect(s.style).toBe("one-motion");
  });

  it("an out-of-sequence release counts as red (4): Sequencing 80", () => {
    const s = scoreShot(fixture("seq-release-late"), targets);
    const rel = s.sequencing.items.find((i) => i.id === "seq.release")!;
    expect(rel.outOfSequence).toBe(true);
    expect(rel.score).toBeGreaterThanOrEqual(4);
    expect(s.sequencing.score).toBe(80);
  });

  it("dip and rise are style: never scored", () => {
    const s = scoreShot(fixture("seq-dip-late"), targets);
    for (const id of ["seq.dip", "seq.rise"])
      expect(s.sequencing.items.find((i) => i.id === id)!.score).toBeNull();
    expect(s.sequencing.score).toBe(100);
  });

  it("a failing fault counts as red in Form: (8 × 10 + 6) / 9", () => {
    const s = scoreShot(fixture("fault-shoulder-shrug"), targets);
    expect(s.form.faults.find((f) => f.id === "shoulder_shrug")!.fails).toBe(
      true,
    );
    expect(s.form.score).toBe(95.6);
  });

  it("release hands: the minimum follows the set point, and the arc hint shows when low", () => {
    const shot = fixture("seq-base");
    const sp = shot.checks["setPoint.hand_height"]!.value;
    const rel = scoreShot(shot, targets).form.standards.find(
      (r) => r.id === "release.hand_height",
    )!;
    const w = targets.releaseHands!;
    const clamped = Math.min(w.setPointMax, Math.max(w.setPointMin, sp));
    expect(rel.passMin).toBeCloseTo(w.intercept + w.slope * clamped, 6);
    const low: ShotKeyframes = {
      ...shot,
      checks: {
        ...shot.checks,
        "release.hand_height": {
          ...shot.checks["release.hand_height"]!,
          value: 0.1,
        },
      },
    };
    const s = scoreShot(low, targets);
    expect(s.form.arcHint).toBe(ARC_HINT);
    expect(scoreShot(shot, targets).form.arcHint).toBeNull();
  });
});

describe("readback per fixture (Auto focus)", () => {
  const cases: [string, string][] = [
    ["seq-base", ALL_IN_ZONE],
    ["seq-dip-early", ALL_IN_ZONE],
    ["seq-dip-late", ALL_IN_ZONE],
    ["seq-rise-late", ALL_IN_ZONE],
    ["style-two-motion-bottom", ALL_IN_ZONE],
    [
      "seq-release-late",
      "Release out of sequence, starts after legs straight.",
    ],
    [
      "seq-set-point-late",
      "Release out of sequence, starts after legs straight. Set point vs leg drive, late by 1.",
    ],
    [
      "seq-set-point-early",
      "Set point vs leg drive, early by 1. Head, at release, drifted forward.",
    ],
    [
      "style-set-and-hold",
      "Release out of sequence, starts after legs straight. Set point vs leg drive, late by 1.",
    ],
    ["seq-rise-early", "Ball, at rise, too far out from body by 1."],
    ["fault-shoulder-shrug", "Shoulders, at load, shrugged."],
    ["fault-elbow-hitch", "Elbow, at rise, hitched."],
    ["fault-head-drift", "Head, at release, drifted forward."],
    ["fault-lean-back", "Leaning, at release, too far back by 1."],
  ];
  it.each(cases)("%s", (id, line) => {
    expect(spoken(id)).toBe(line);
  });
});

describe("readback focus", () => {
  it("Form leads: sequencing is left out", () => {
    expect(
      spoken("seq-set-point-early", { ...DEFAULT_FOCUS, lead: "form" }),
    ).toBe("Head, at release, drifted forward.");
  });
  it("Sequencing leads: faults and form are left out", () => {
    expect(
      spoken("fault-head-drift", { ...DEFAULT_FOCUS, lead: "sequencing" }),
    ).toBe(ALL_IN_ZONE);
  });
  it("an unchecked check isn't spoken, but still scores", () => {
    const focus = { ...DEFAULT_FOCUS, sequencing: ["seq.set_point"] };
    expect(spoken("seq-release-late", focus)).toBe(ALL_IN_ZONE);
    expect(
      scoreShot(fixture("seq-release-late"), targets).sequencing.score,
    ).toBe(80);
  });
  it("faults off", () => {
    expect(
      spoken("fault-elbow-hitch", { ...DEFAULT_FOCUS, faults: false }),
    ).toBe(ALL_IN_ZONE);
  });
  it("at most 3 items, one per body part, sequencing → faults → form", () => {
    const shot = fixture("fault-elbow-hitch");
    const worse: ShotKeyframes = {
      ...shot,
      checks: {
        ...shot.checks,
        "setPoint.elbow_bend": {
          ...shot.checks["setPoint.elbow_bend"]!,
          value: 130,
        },
        "setPoint.hand_height": {
          ...shot.checks["setPoint.hand_height"]!,
          value: -0.8,
        },
        "release.hand_height": {
          ...shot.checks["release.hand_height"]!,
          value: 0.1,
        },
        "load.load_depth": { ...shot.checks["load.load_depth"]!, value: 0.95 },
      },
    };
    const items = readbackItems(scoreShot(worse, targets), DEFAULT_FOCUS);
    expect(items.map((i) => i.area)).toEqual(["fault", "form", "form"]);
    // The elbow fault takes the elbow; one hands item (the worst: set point
    // −0.8 is 3.5 out, release 0.1 is 3.1 out).
    expect(items.map((i) => i.id)).toEqual([
      "elbow_hitch",
      "setPoint.hand_height",
      "load.load_depth",
    ]);
    expect(items[0]!.band).toBe("red");
  });
});

describe("form wording", () => {
  const r = (phrase: string, keyframe: string, score: number) =>
    ({ phrase, keyframe, score, name: "x" }) as never;
  it("splits the catalog phrase and drops the aside", () => {
    expect(formText(r("Hands too low", "setPoint", 2.2))).toBe(
      "Hands, at set point, too low by 3.",
    );
    expect(formText(r("Hips too low (dip too deep)", "load", 1))).toBe(
      "Hips, at load, too low by 1.",
    );
    expect(formText(r("Elbow too straight", "release", 30))).toBe(
      "Elbow, at release, too straight by 10.",
    );
  });
});

describe("focus migration", () => {
  it("nothing saved: Auto, everything", () => {
    expect(resolveFocus(null, null)).toEqual(DEFAULT_FOCUS);
  });
  it("the old filter set to every check: Auto", () => {
    expect(
      resolveFocus(null, [
        "load.load_depth",
        "load.hips_over_knees",
        "rise.ball_path",
        "setPoint.hand_height",
        "setPoint.elbow_bend",
        "release.elbow_bend",
        "release.hand_height",
        "release.back",
        "setup.knee_bend",
      ]),
    ).toEqual(DEFAULT_FOCUS);
  });
  it("the old Release preset: leads with Form, its standards", () => {
    expect(
      resolveFocus(null, [
        "release.hand_height",
        "release.elbow_bend",
        "release.back",
        "release.knee_bend",
      ]),
    ).toEqual({
      lead: "form",
      sequencing: null,
      form: ["release.elbow_bend", "release.hand_height", "release.back"],
      faults: true,
    });
  });
  it("an old filter of style checks only: Form, every standard", () => {
    expect(resolveFocus(null, ["setup.knee_bend"])).toEqual({
      ...DEFAULT_FOCUS,
      lead: "form",
    });
  });
  it("legacy focus areas map through the old filter", () => {
    expect(resolveFocus(null, null, ["set-point"]).form).toEqual([
      "setPoint.hand_height",
      "setPoint.elbow_bend",
    ]);
  });
  it("a saved focus wins; unknown ids dropped", () => {
    expect(
      resolveFocus(
        {
          lead: "sequencing",
          sequencing: ["seq.release", "seq.dip", "bogus"],
          form: null,
          faults: false,
        },
        ["release.back"],
      ),
    ).toEqual({
      lead: "sequencing",
      sequencing: ["seq.release"],
      form: null,
      faults: false,
    });
  });
});
