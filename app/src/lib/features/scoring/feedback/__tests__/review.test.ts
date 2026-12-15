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
  DEFAULT_FOCUS,
  faultKeyframes,
  formRows,
  keyframeBand,
  openingKeyframe,
  plainValue,
  scoreShot,
} from "..";

const APP = join(__dirname, "../../../../../..");
const GEN = join(APP, "src-tests/fixtures/poses/generated");
const targets = JSON.parse(
  readFileSync(
    join(APP, "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
function fixture(id: string): ShotKeyframes {
  const p = JSON.parse(readFileSync(join(GEN, `${id}.json`), "utf8"));
  return keyframesForPoses(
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
}
const score = (id: string) => scoreShot(fixture(id), targets);

describe("opening keyframe", () => {
  it("the worst item's keyframe", () => {
    // The base shot waits at set point while its legs rise (3 since D42),
    // behind its knees at Set point (4).
    expect(openingKeyframe(score("seq-base"))).toBe("arrival");
    // A long wait on straight legs: Release.
    expect(openingKeyframe(score("seq-release-late"))).toBe("setPoint");
    // With the wait unchecked, the next worst item's keyframe.
    const noWait = {
      ...DEFAULT_FOCUS,
      form: STANDARD_CHECK_KEYS.filter((k) => k !== "setPoint.ball_wait"),
    };
    expect(openingKeyframe(score("fault-shoulder-shrug"), noWait)).toBe("load");
    expect(openingKeyframe(score("fault-head-drift"), noWait)).toBe("release");
    // The base shot's knees at Set point (84°, past the 100° floor).
    expect(openingKeyframe(score("seq-base"), noWait)).toBe("arrival");
    // Legs straight before the release starts: Set point.
    expect(openingKeyframe(score("seq-set-point-late"), DEFAULT_FOCUS)).toBe(
      "setPoint",
    );
  });
});

describe("the keyframes (D33)", () => {
  it("always the same five, Set point (internal arrival) included", () => {
    expect(score("seq-base").keyframes).toEqual([
      "setup",
      "load",
      "arrival",
      "setPoint",
      "release",
    ]);
    const late = score("seq-release-late");
    const rows = formRows(late, "arrival");
    // Inside the zone: green, "in zone" (D36: no "slightly").
    expect(rows.find((r) => r.id === "arrival.leg_drive")).toMatchObject({
      label: "Legs driving",
      band: "green",
      value: "in zone",
    });
    const bottom = score("style-two-motion-bottom");
    expect(
      formRows(bottom, "arrival").find((r) => r.id === "arrival.leg_drive"),
    ).toMatchObject({
      id: "arrival.leg_drive",
      value: "too slow by 10",
      band: "red",
    });
    expect(keyframeBand(bottom, "arrival")).toBe("red");
  });
  it("the ball passing the chest (internal rise) isn't shown or scored", () => {
    const s = score("seq-base");
    expect(s.form.standards.some((r) => r.keyframe === "rise")).toBe(false);
    expect(s.form.style.some((r) => r.keyframe === "rise")).toBe(false);
  });
});

describe("form rows", () => {
  it("a fault shows on its keyframe first, red", () => {
    const s = score("fault-shoulder-shrug");
    const rows = formRows(s, "load");
    expect(rows[0]).toMatchObject({
      kind: "fault",
      label: "Shoulders",
      value: "shrugged",
      band: "red",
    });
    expect(
      rows.filter((r) => r.kind === "standard").map((r) => r.label),
    ).toEqual([
      "Hand height",
      "Ball close to body",
      "Knee bend",
      "Back posture",
      "Hips over knees",
      "Elbow height",
    ]);
    expect(
      rows.filter((r) => r.kind === "style").every((r) => r.band === null),
    ).toBe(true);
    expect(keyframeBand(s, "load")).toBe("red");
    expect(faultKeyframes(s)).toEqual(["load"]);
    expect(formRows(s, "release").some((r) => r.kind === "fault")).toBe(false);
  });
  it("standards read 'in zone' or the phrase with its score", () => {
    const rows = formRows(score("fault-lean-back"), "release");
    expect(rows.find((r) => r.id === "release.hand_forward")).toMatchObject({
      label: "Hand forward",
      value: "too far back by 1",
      band: "yellow",
    });
    expect(rows.find((r) => r.id === "release.hand_reach")).toMatchObject({
      label: "Hand height",
      value: "in zone",
      band: "green",
    });
    // The elbow angle is style since D37: shown, not scored.
    expect(rows.find((r) => r.id === "release.elbow_bend")).toMatchObject({
      kind: "style",
      band: null,
    });
  });
  it("release Hands (the arc) is hidden: no row or hint", () => {
    const shot = fixture("seq-base");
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
    // Release hands (the arc) is hidden: no row, however low.
    expect(
      formRows(scoreShot(low, targets), "release").find(
        (r) => r.id === "release.hand_height",
      ),
    ).toBeUndefined();
  });
  it("plain values", () => {
    expect(plainValue(152.4, "deg")).toBe("152°");
    expect(plainValue(0.4213, "torso")).toBe("0.42 torso");
    expect(plainValue(17.6, "pct")).toBe("18% of the shot");
    expect(plainValue(null, "deg")).toBe("not measured");
    expect(plainValue(-28.3, "drive")).toBe("still going down");
    expect(plainValue(72.4, "drive")).toBe("legs 72% up");
  });
});
