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
/** The fixtures' base shot loads past the 0.66 limit: said on every one. */
const HIPS = "Hips, at load, too low by 1.";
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

  // The fixtures' base shot dips to 0.640 load depth: in sequence, but just
  // past the 0.66 limit (too deep, 1 point; release hands are hidden).
  it("the base shot: Sequencing 100, Form (6 × 10 + 9) / 7", () => {
    const s = scoreShot(fixture("seq-base"), targets);
    expect(s.sequencing.score).toBe(100);
    expect(s.form.score).toBe(98.6);
    expect(s.form.standards).toHaveLength(7);
    expect(
      s.form.standards.find((r) => r.id === "load.load_depth")!.direction,
    ).toBe("low");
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

  it("a failing fault counts as red in Form: (6 × 10 + 9 + 6) / 8", () => {
    const s = scoreShot(fixture("fault-shoulder-shrug"), targets);
    expect(s.form.faults.find((f) => f.id === "shoulder_shrug")!.fails).toBe(
      true,
    );
    expect(s.form.score).toBe(93.8);
  });

  it("release hands (the arc) is hidden: not scored, shown or hinted, however low", () => {
    const shot = fixture("seq-base");
    expect(
      scoreShot(shot, targets).form.standards.find(
        (r) => r.id === "release.hand_height",
      ),
    ).toBeUndefined();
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
    expect(s.form.arcHint).toBeNull();
    expect(s.form.score).toBe(scoreShot(shot, targets).form.score);
    expect(ARC_HINT).toMatch(/arc/);
  });
});

describe("readback per fixture (Auto focus)", () => {
  const cases: [string, string][] = [
    // The base shot's deep load (0.640 < 0.66) is in every fixture.
    ["seq-base", HIPS],
    ["seq-dip-early", HIPS],
    ["seq-dip-late", HIPS],
    ["seq-rise-late", HIPS],
    // Set at the bottom: against the shoulder, the ball reaches set point
    // while the knees are still bending.
    [
      "style-two-motion-bottom",
      `Set point vs leg drive, early by 5. ${HIPS}`,
    ],
    [
      "seq-release-late",
      `Release out of sequence, starts after legs straight. ${HIPS}`,
    ],
    // Set point 4 frames late is in zone (+12 % of the shot); the release
    // moved with it.
    [
      "seq-set-point-late",
      `Release out of sequence, starts after legs straight. ${HIPS}`,
    ],
    [
      // The early hands shorten the shot (deepest knee bend → arm extended),
      // so its release reads early too (open question 26).
      "seq-set-point-early",
      "Set point vs leg drive, early by 3. Release vs legs straight, early by 1. Head, at release, drifted forward.",
    ],
    [
      "style-set-and-hold",
      `Release out of sequence, starts after legs straight. ${HIPS}`,
    ],
    [
      "seq-rise-early",
      `${HIPS} Ball, at rise, too far out from body by 1.`,
    ],
    ["fault-shoulder-shrug", `Shoulders, at load, shrugged. ${HIPS}`],
    ["fault-elbow-hitch", `Elbow, at rise, hitched. ${HIPS}`],
    ["fault-head-drift", `Head, at release, drifted forward. ${HIPS}`],
    [
      "fault-lean-back",
      `${HIPS} Leaning, at release, too far back by 1.`,
    ],
  ];
  it.each(cases)("%s", (id, line) => {
    expect(spoken(id)).toBe(line);
  });
});

describe("readback focus", () => {
  it("Form leads: sequencing is left out", () => {
    expect(
      spoken("seq-set-point-early", { ...DEFAULT_FOCUS, lead: "form" }),
    ).toBe(`Head, at release, drifted forward. ${HIPS}`);
  });
  it("Sequencing leads: faults and form are left out", () => {
    expect(
      spoken("fault-head-drift", { ...DEFAULT_FOCUS, lead: "sequencing" }),
    ).toBe(ALL_IN_ZONE);
  });
  it("an unchecked check isn't spoken, but still scores", () => {
    const focus = { ...DEFAULT_FOCUS, sequencing: ["seq.set_point"] };
    expect(spoken("seq-release-late", focus)).toBe(HIPS);
    expect(
      scoreShot(fixture("seq-release-late"), targets).sequencing.score,
    ).toBe(80);
  });
  it("faults off", () => {
    expect(
      spoken("fault-elbow-hitch", { ...DEFAULT_FOCUS, faults: false }),
    ).toBe(HIPS);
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
