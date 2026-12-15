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
  IDEAL,
  readbackItems,
  readbackText,
  resolveFocus,
  scoreBand,
  scoreShot,
  checkGroup,
  groupedScores,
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
    const item = (id: string, value: number, score = 0) => ({
      id,
      value,
      score,
      passMin: -5,
      passMax: 97,
    });
    // D36: 100 in the zone (no ideal bands), −10 per ramp outside.
    expect(itemPoints(item("setPoint.leg_drive", 60))).toBe(100);
    expect(itemPoints(item("setPoint.leg_drive", 97))).toBe(100);
    expect(itemPoints(item("setPoint.leg_drive", 100, 1))).toBe(90);
    expect(itemPoints(item("setPoint.leg_drive", 100, 6))).toBe(40);
    expect(itemPoints(item("setPoint.leg_drive", 120, 46))).toBe(0);
    // Groups: the worst item each; Form = mean of the four form groups,
    // Timing = the Timing group (D41).
    expect(checkGroup("arrival.knee_bend")).toBe("depth");
    expect(checkGroup("setPoint.leg_drive")).toBe("timing");
    expect(checkGroup("arrival.hold")).toBe("timing");
    expect(checkGroup("setPoint.ball_wait")).toBe("timing");
    expect(checkGroup("load.back")).toBe("balance");
    expect(checkGroup("arrival.hips_over_knees")).toBe("balance");
    expect(checkGroup("arrival.elbow_lift")).toBe("elbow");
    expect(checkGroup("release.hand_forward")).toBe("ballPath");
    const g = groupedScores([
      { group: "depth", points: 70 },
      { group: "depth", points: 90 },
      { group: "balance", points: 100 },
      { group: "elbow", points: 40 },
      { group: "timing", points: 55 },
      { group: "timing", points: 100 },
    ]);
    expect(g.groups).toEqual({
      depth: 70,
      balance: 100,
      elbow: 40,
      ballPath: null,
      timing: 55,
    });
    expect(g.form).toBe(70); // (70 + 100 + 40) / 3: Ball path unmeasured
    expect(g.timing).toBe(55);
    expect(groupedScores([])).toEqual({
      form: null,
      timing: null,
      groups: {
        depth: null,
        balance: null,
        elbow: null,
        ballPath: null,
        timing: null,
      },
    });
    expect(scoreBand(80)).toBe("green");
    expect(scoreBand(79.9)).toBe("yellow");
    expect(scoreBand(60)).toBe("yellow");
    expect(scoreBand(59.9)).toBe("red");
    expect(scoreBand(null)).toBeNull();
    expect(itemBand(0)).toBe("green");
    expect(itemBand(0.2)).toBe("yellow");
    expect(itemBand(3)).toBe("yellow");
    expect(itemBand(3.1)).toBe("red");
    expect(IDEAL).toEqual({});
  });

  // The fixtures' base shot sits deep: knees 84° at Set point (past the
  // 100° floor) and 89° at Rise (just past 90°); release hands are hidden;
  // the other items in or near their ideal bands.
  it("the base shot: Form and Timing", () => {
    const s = scoreShot(fixture("seq-base"), targets);
    expect(s.scores).toMatchObject({ form: 82.2, timing: 76.3 });
    expect(s.form.standards).toHaveLength(32);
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
    expect(s.scores).toMatchObject({ form: 82.3, timing: 32.9 });
  });

  it("set at the bottom: legs still going down when the ball arrives", () => {
    const s = scoreShot(fixture("style-two-motion-bottom"), targets);
    const legs = s.form.standards.find((r) => r.id === "arrival.leg_drive")!;
    expect(legs.value).toBeLessThan(0);
    expect(legs.direction).toBe("low");
  });

  it("a failing fault caps its group at 40 (shrug → Elbow)", () => {
    const s = scoreShot(fixture("fault-shoulder-shrug"), targets);
    expect(s.form.faults.find((f) => f.id === "shoulder_shrug")!.fails).toBe(
      true,
    );
    expect(s.scores.groups.elbow).toBe(40);
    expect(s.scores).toMatchObject({ form: 72.8, timing: 74.2 });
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
    expect(s.scores).toEqual(scoreShot(shot, targets).scores);
    expect(ARC_HINT).toMatch(/arc/);
  });
});

describe("readback per fixture (Auto focus)", () => {
  // D36: the zone is the pros' 10th–90th percentile. The fixtures' base
  // shot sits deep (knees 84° at Set point) with the hips back and the trunk
  // forward there, said on most of them.
  // D38: hips over knees measured with straight legs too (the hips back at
  // Rise on most), and the hands in arm lengths (the ball close at Load).
  // D39: the base shot waits ~150 ms at set point (ball keeps moving, 5);
  // the late-release and set-and-hold shots wait longest. D42: the wait
  // counts half while the legs rise, so it drops behind the knees on most;
  // the two-motion and rise-early shots set the ball before the legs drive.
  // D43: the 9 range pros' zones allow deeper knees and less trunk lean at
  // Set point (0–4° there), so the lean leads and the knees drop to 2.
  const cases: [string, string][] = [
    [
      "seq-base",
      "Leaning, at set point, too far forward by 4. Ball, at release, waits too long by 3. Knees, at set point, too bent by 2.",
    ],
    [
      "seq-dip-early",
      "Leaning, at set point, too far forward by 4. Ball, at release, waits too long by 3. Knees, at set point, too bent by 2.",
    ],
    [
      "seq-dip-late",
      "Leaning, at set point, too far forward by 3. Ball, at release, waits too long by 3. Knees, at set point, too bent by 2.",
    ],
    [
      "seq-rise-late",
      "Leaning, at release, too far forward by 2. Hands, at set point, too far back by 1. Elbow, at load, too low by 1.",
    ],
    [
      "style-two-motion-bottom",
      "Legs, at set point, too slow by 10. Ball, at set point, set too early by 10. Leaning, at set point, too far forward by 6.",
    ],
    [
      "seq-release-late",
      "Ball, at release, waits too long by 7. Legs, at release, too far ahead by 6. Leaning, at set point, too far forward by 4.",
    ],
    [
      "seq-set-point-late",
      "Ball, at release, waits too long by 7. Legs, at release, too far ahead by 6. Leaning, at set point, too far forward by 2.",
    ],
    [
      "seq-set-point-early",
      "Head, at finish, drifted forward. Knees, at finish, too bent by 7. Leaning, at release, too far forward by 7.",
    ],
    [
      "style-set-and-hold",
      "Ball, at release, waits too long by 10. Legs, at release, too far ahead by 6. Leaning, at set point, too far forward by 4.",
    ],
    [
      "seq-rise-early",
      "Leaning, at set point, too far forward by 5. Ball, at set point, set too early by 4. Ball, at release, waits too long by 3.",
    ],
    [
      "fault-shoulder-shrug",
      "Shoulders, at rise, shrugged. Ball, at release, waits too long by 3. Leaning, at set point, too far forward by 3.",
    ],
    [
      "fault-elbow-hitch",
      "Elbow, at set point, hitched. Leaning, at set point, too far forward by 4. Ball, at release, waits too long by 4.",
    ],
    [
      "fault-head-drift",
      "Head, at finish, drifted forward. Leaning, at set point, too far forward by 4. Ball, at release, waits too long by 3.",
    ],
    [
      "fault-lean-back",
      "Leaning, at set point, too far forward by 4. Knees, at set point, too bent by 2. Ball, at release, waits too long by 2.",
    ],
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
      "Ball, at release, waits too long by 7. Leaning, at set point, too far forward by 2. Elbow, at rise, too high by 2.",
    );
    expect(
      scoreShot(fixture("seq-set-point-late"), targets).scores,
    ).toMatchObject({ form: 88.2, timing: 35.6 });
  });
  it("faults off", () => {
    expect(
      spoken("fault-elbow-hitch", { ...DEFAULT_FOCUS, faults: false }),
    ).toBe(
      "Leaning, at set point, too far forward by 4. Ball, at release, waits too long by 4. Knees, at set point, too bent by 3.",
    );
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
        "load.knee_bend": { ...shot.checks["load.knee_bend"]!, value: 40 },
      },
    };
    const items = readbackItems(scoreShot(worse, targets), DEFAULT_FOCUS);
    expect(items.map((i) => i.area)).toEqual(["fault", "form", "form"]);
    // The elbow fault takes the elbow; one hands item, the worst: the hands
    // at set point (−0.8 arm lengths) over the ball waiting at set point
    // (4 since D42: the legs were rising); the knees at Rise (40°, 6 out).
    expect(items.map((i) => i.id)).toEqual([
      "elbow_hitch",
      "arrival.hand_height",
      "load.knee_bend",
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
        "release.hand_reach",
        "release.hand_forward",
        "release.elbow_lift",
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
      "arrival.hand_forward",
      "arrival.hold",
      "arrival.elbow_lift",
      "arrival.back",
      "arrival.hips_over_knees",
      "arrival.ball_early",
      "setPoint.leg_drive",
      "setPoint.back",
      "setPoint.hips_over_knees",
      "setPoint.hand_height",
      "setPoint.hand_forward",
      "setPoint.elbow_lift",
      "setPoint.ball_wait",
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
