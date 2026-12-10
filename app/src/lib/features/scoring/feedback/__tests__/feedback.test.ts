import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  STANDARD_CHECK_KEYS,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import { keyframesForPoses } from "../../keyframes";
import {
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
  shotScore,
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
    const item = (id: string, value: number, score = 0) => ({
      id,
      value,
      score,
      passMin: -5,
      passMax: 97,
    });
    // setPoint.leg_drive: ideal 38–90, zone −5 to 97.
    expect(itemPoints(item("setPoint.leg_drive", 60))).toBe(100);
    expect(itemPoints(item("setPoint.leg_drive", 97))).toBeCloseTo(80);
    expect(itemPoints(item("setPoint.leg_drive", 93.5))).toBeCloseTo(90);
    expect(itemPoints(item("setPoint.leg_drive", 16.5))).toBeCloseTo(90);
    expect(itemPoints(item("setPoint.leg_drive", 100, 6))).toBeCloseTo(20);
    expect(itemPoints(item("setPoint.leg_drive", 120, 46))).toBe(0);
    // No ideal band: 100 anywhere in the zone.
    expect(itemPoints(item("load.hand_height", 50))).toBe(100);
    // ¾ mean + ¼ worst.
    expect(shotScore([100, 60])).toBe(75);
    expect(shotScore([100, 100, 90])).toBe(95);
    expect(shotScore([])).toBeNull();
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

  // The fixtures' base shot dips to 0.640 load depth: just past the 0.66
  // limit (73.5 points; release hands are hidden), the other items in or
  // near their ideal bands. Arrival is in zone, so it isn't shown or counted.
  it("the base shot: ¾ mean + ¼ worst (the load depth)", () => {
    const s = scoreShot(fixture("seq-base"), targets);
    expect(s.score).toBe(89.4);
    expect(s.form.standards).toHaveLength(9);
    expect(s.arrival).toBe(false);
    expect(s.keyframes).not.toContain("arrival");
    expect(
      s.form.standards.find((r) => r.id === "load.load_depth")!.direction,
    ).toBe("low");
    expect(s.form.faults.every((f) => f.fails === false)).toBe(true);
    expect(s.style).toBe("one-motion");
  });

  it("a late release: legs straight at set point and a long hold; Arrival shown", () => {
    const s = scoreShot(fixture("seq-release-late"), targets);
    const legs = s.form.standards.find((r) => r.id === "setPoint.leg_drive")!;
    expect(legs.direction).toBe("high");
    expect(legs.score).toBeGreaterThan(3);
    expect(
      s.form.standards.find((r) => r.id === "setPoint.hold")!.score,
    ).toBeGreaterThan(0);
    expect(s.arrival).toBe(true);
    expect(s.keyframes).toContain("arrival");
    expect(s.score).toBe(69.3);
  });

  it("set at the bottom: legs still going down when the ball arrives", () => {
    const s = scoreShot(fixture("style-two-motion-bottom"), targets);
    const legs = s.form.standards.find((r) => r.id === "arrival.leg_drive")!;
    expect(legs.value).toBeLessThan(0);
    expect(legs.direction).toBe("low");
    expect(s.arrival).toBe(true);
  });

  it("a failing fault counts 40 points (and is the worst item)", () => {
    const s = scoreShot(fixture("fault-shoulder-shrug"), targets);
    expect(s.form.faults.find((f) => f.id === "shoulder_shrug")!.fails).toBe(
      true,
    );
    expect(s.score).toBe(76.9);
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
    expect(s.score).toBe(scoreShot(shot, targets).score);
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
    // Set at the bottom: the ball waits at set point while the hips are
    // still going down.
    [
      "style-two-motion-bottom",
      `Hold, at set point, too long by 10. Legs, at arrival, too slow by 5. ${HIPS}`,
    ],
    [
      "seq-release-late",
      `Legs, at set point, too far ahead by 6. Hold, at set point, too long by 2. ${HIPS}`,
    ],
    // Set point 4 frames late: the legs are straight when the release starts.
    ["seq-set-point-late", `Legs, at set point, too far ahead by 6. ${HIPS}`],
    // Set point early: in zone (a short hold, legs still low) since the
    // redesign; the release's head drift is the fault left.
    ["seq-set-point-early", `Head, at release, drifted forward. ${HIPS}`],
    [
      "style-set-and-hold",
      `Legs, at set point, too far ahead by 6. Hold, at set point, too long by 4. ${HIPS}`,
    ],
    ["seq-rise-early", `Hold, at set point, too long by 4. ${HIPS}`],
    ["fault-shoulder-shrug", `Shoulders, at load, shrugged. ${HIPS}`],
    [
      "fault-elbow-hitch",
      `Elbow, at rise, hitched. Hold, at set point, too long by 3. ${HIPS}`,
    ],
    ["fault-head-drift", `Head, at release, drifted forward. ${HIPS}`],
    ["fault-lean-back", `${HIPS} Leaning, at release, too far back by 1.`],
  ];
  it.each(cases)("%s", (id, line) => {
    expect(spoken(id)).toBe(line);
  });
});

describe("readback focus", () => {
  it("an unchecked check isn't spoken, but still scores", () => {
    const focus = {
      ...DEFAULT_FOCUS,
      form: STANDARD_CHECK_KEYS.filter((k) => k !== "setPoint.leg_drive"),
    };
    expect(spoken("seq-set-point-late", focus)).toBe(HIPS);
    expect(scoreShot(fixture("seq-set-point-late"), targets).score).toBe(69.2);
  });
  it("faults off", () => {
    expect(
      spoken("fault-elbow-hitch", { ...DEFAULT_FOCUS, faults: false }),
    ).toBe(`Hold, at set point, too long by 3. ${HIPS}`);
  });
  it("at most 3 items, one per body part, faults → form", () => {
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
  it("the old Release preset: its standards, plus the checks that were Sequencing", () => {
    expect(
      resolveFocus(null, [
        "release.hand_height",
        "release.elbow_bend",
        "release.back",
        "release.knee_bend",
      ]),
    ).toEqual({
      lead: "auto",
      sequencing: null,
      form: [
        "arrival.leg_drive",
        "setPoint.hold",
        "setPoint.leg_drive",
        "release.elbow_bend",
        "release.hand_height",
        "release.back",
      ],
      faults: true,
    });
  });
  it("an old filter of style checks only: every standard", () => {
    expect(resolveFocus(null, ["setup.knee_bend"])).toEqual(DEFAULT_FOCUS);
  });
  it("legacy focus areas map through the old filter", () => {
    expect(resolveFocus(null, null, ["set-point"]).form).toEqual([
      "arrival.leg_drive",
      "setPoint.hand_height",
      "setPoint.hold",
      "setPoint.leg_drive",
      "setPoint.elbow_bend",
    ]);
  });
  it("a saved Sequencing focus is read as its Form checks; unknown ids dropped", () => {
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
      lead: "auto",
      sequencing: null,
      form: ["setPoint.leg_drive"],
      faults: false,
    });
  });
});
