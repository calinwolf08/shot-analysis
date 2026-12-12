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
  pointsBand,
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
/**
 * The fixtures' base shot sits deep: its knees at Set point (84°) are past
 * the 100° floor (D33), said on most of them.
 */
const KNEES = "Knees, at set point, too bent by 2.";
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
    expect(itemPoints(item("load.load_depth", 0.8))).toBe(100);
    // D35: hips clearly still going down at set point (below −10): at most
    // a fault's points, less the further down.
    expect(itemPoints(item("arrival.leg_drive", -19, 2.8))).toBe(31);
    expect(itemPoints(item("arrival.leg_drive", -6, 0.2))).toBeCloseTo(78);
    // Colors follow the ideal band: green only inside it.
    expect(pointsBand(100)).toBe("green");
    expect(pointsBand(90)).toBe("yellow");
    expect(pointsBand(40)).toBe("red");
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

  // The fixtures' base shot sits deep: knees 84° at Set point (past the
  // 100° floor) and 89° at Rise (just past 90°); release hands are hidden;
  // the other items in or near their ideal bands.
  it("the base shot: ¾ mean + ¼ worst (the knees at set point)", () => {
    const s = scoreShot(fixture("seq-base"), targets);
    expect(s.score).toBe(85.9);
    expect(s.form.standards).toHaveLength(27);
    expect(s.keyframes).toEqual([
      "setup",
      "load",
      "arrival",
      "setPoint",
      "release",
    ]);
    expect(
      s.form.standards.find((r) => r.id === "arrival.knee_bend")!.direction,
    ).toBe("low");
    expect(
      s.form.standards.find((r) => r.id === "load.load_depth"),
    ).toBeUndefined();
    expect(s.form.faults.every((f) => f.fails === false)).toBe(true);
    expect(s.style).toBe("one-motion");
  });

  it("a late release: legs straight as the release starts and a long hold", () => {
    const s = scoreShot(fixture("seq-release-late"), targets);
    const legs = s.form.standards.find((r) => r.id === "setPoint.leg_drive")!;
    expect(legs.direction).toBe("high");
    expect(legs.score).toBeGreaterThan(3);
    expect(
      s.form.standards.find((r) => r.id === "arrival.hold")!.score,
    ).toBeGreaterThan(0);
    expect(s.score).toBe(73.8);
  });

  it("set at the bottom: legs still going down when the ball arrives", () => {
    const s = scoreShot(fixture("style-two-motion-bottom"), targets);
    const legs = s.form.standards.find((r) => r.id === "arrival.leg_drive")!;
    expect(legs.value).toBeLessThan(0);
    expect(legs.direction).toBe("low");
  });

  it("a failing fault counts 40 points (and is the worst item)", () => {
    const s = scoreShot(fixture("fault-shoulder-shrug"), targets);
    expect(s.form.faults.find((f) => f.id === "shoulder_shrug")!.fails).toBe(
      true,
    );
    expect(s.score).toBe(79.9);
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
    // The base shot's deep sit (knees 84° at Set point) is in most fixtures.
    ["seq-base", KNEES],
    ["seq-dip-early", KNEES],
    ["seq-dip-late", KNEES],
    // The rise starts later, deeper in the dip: the knees at Rise instead.
    ["seq-rise-late", "Knees, at rise, too bent by 1."],
    // Set at the bottom: the hips still going down as the ball reaches set
    // point, and the knees still bent at the release and finish.
    [
      "style-two-motion-bottom",
      "Legs, at set point, too slow by 5. Knees, at finish, too bent by 3. Hips, at release, too far back by 2.",
    ],
    [
      "seq-release-late",
      "Legs, at release, too far ahead by 6. Knees, at set point, too bent by 3. Hold, at set point, too long by 2.",
    ],
    // Set point 4 frames late: the legs are straight when the release starts.
    [
      "seq-set-point-late",
      "Legs, at release, too far ahead by 6. Knees, at set point, too bent by 1. Hold, at set point, too long by 1.",
    ],
    // Set point early: the head drifts, and the knees are still bent at the
    // finish.
    [
      "seq-set-point-early",
      "Head, at finish, drifted forward. Knees, at finish, too bent by 5. Hips, at release, too far back by 2.",
    ],
    [
      "style-set-and-hold",
      "Legs, at release, too far ahead by 6. Hold, at set point, too long by 4. Knees, at set point, too bent by 3.",
    ],
    ["seq-rise-early", "Knees, at set point, too bent by 3."],
    [
      "fault-shoulder-shrug",
      "Shoulders, at rise, shrugged. Knees, at set point, too bent by 3.",
    ],
    [
      "fault-elbow-hitch",
      "Elbow, at set point, hitched. Knees, at set point, too bent by 3. Hold, at set point, too long by 1.",
    ],
    ["fault-head-drift", `Head, at finish, drifted forward. ${KNEES}`],
    ["fault-lean-back", `${KNEES} Leaning, at finish, too far back by 1.`],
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
    expect(spoken("seq-set-point-late", focus)).toBe(
      "Knees, at set point, too bent by 1. Hold, at set point, too long by 1.",
    );
    expect(scoreShot(fixture("seq-set-point-late"), targets).score).toBe(74.2);
  });
  it("faults off", () => {
    expect(
      spoken("fault-elbow-hitch", { ...DEFAULT_FOCUS, faults: false }),
    ).toBe("Knees, at set point, too bent by 3. Hold, at set point, too long by 1.");
  });
  it("at most 3 items, one per body part, faults → form", () => {
    const shot = fixture("fault-elbow-hitch");
    const worse: ShotKeyframes = {
      ...shot,
      checks: {
        ...shot.checks,
        "arrival.elbow_bend": {
          ...shot.checks["arrival.elbow_bend"]!,
          value: 130,
        },
        "arrival.hand_height": {
          ...shot.checks["arrival.hand_height"]!,
          value: -0.8,
        },
        "release.hand_height": {
          ...shot.checks["release.hand_height"]!,
          value: 0.1,
        },
        "load.knee_bend": { ...shot.checks["load.knee_bend"]!, value: 60 },
      },
    };
    const items = readbackItems(scoreShot(worse, targets), DEFAULT_FOCUS);
    expect(items.map((i) => i.area)).toEqual(["fault", "form", "form"]);
    // The elbow fault takes the elbow; the knees at Rise (60°, 3.75 out)
    // before one hands item (set point −0.8 is 3.5 out; release hands are
    // hidden).
    expect(items.map((i) => i.id)).toEqual([
      "elbow_hitch",
      "load.knee_bend",
      "arrival.hand_height",
    ]);
    expect(items[0]!.band).toBe("red");
  });
});

describe("form wording", () => {
  const r = (phrase: string, keyframe: string, score: number) =>
    ({ phrase, keyframe, score, name: "x" }) as never;
  it("splits the catalog phrase and drops the aside", () => {
    expect(formText(r("Hands too low", "setPoint", 2.2))).toBe(
      "Hands, at release, too low by 3.",
    );
    expect(formText(r("Hips too low (dip too deep)", "load", 1))).toBe(
      "Hips, at rise, too low by 1.",
    );
    expect(formText(r("Elbow too straight", "release", 30))).toBe(
      "Elbow, at finish, too straight by 10.",
    );
  });
});

describe("focus migration", () => {
  it("nothing saved: Auto, everything", () => {
    expect(resolveFocus(null, null)).toEqual(DEFAULT_FOCUS);
  });
  it("the old filter set to every check: Auto (moved checks renamed, D33)", () => {
    expect(
      resolveFocus(
        null,
        STANDARD_CHECK_KEYS.map((id) =>
          id === "arrival.hold"
            ? "setPoint.hold"
            : id === "load.knee_bend"
              ? "load.load_depth"
              : id,
        ),
      ),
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
        "arrival.hold",
        "setPoint.leg_drive",
        "release.knee_bend",
        "release.elbow_bend",
        "release.hand_height",
        "release.back",
      ],
      faults: true,
    });
  });
  it("an old filter of style checks only: every standard", () => {
    expect(resolveFocus(null, ["setup.leg_drive"])).toEqual(DEFAULT_FOCUS);
  });
  it("legacy focus areas map through the old filter", () => {
    expect(resolveFocus(null, null, ["set-point"]).form).toEqual([
      "arrival.knee_bend",
      "arrival.leg_drive",
      "arrival.hand_height",
      "arrival.hold",
      "arrival.elbow_bend",
      "arrival.back",
      "arrival.hips_over_knees",
      "setPoint.leg_drive",
      "setPoint.back",
      "setPoint.hips_over_knees",
      "setPoint.hand_height",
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
