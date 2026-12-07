import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { KeyframeTargets, ShotKeyframes } from "basketball-shot-analysis";
import { keyframesForPoses } from "../../keyframes";
import {
  DEFAULT_FOCUS,
  faultKeyframes,
  formRows,
  keyframeBand,
  offsetWords,
  openingKeyframe,
  openingSequencingCheck,
  openingTab,
  plainValue,
  readbackItems,
  scoreShot,
  sequencingChip,
  timelineModel,
  zoneWords,
  pctWords,
  pctZoneWords,
} from "..";

const APP = join(__dirname, "../../../../../..");
const GEN = join(APP, "src-tests/fixtures/poses/generated");
const targets = JSON.parse(
  readFileSync(
    join(APP, "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
const fps = 30;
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

describe("opening tab", () => {
  it("Auto: the tab with the worst item; Sequencing on ties", () => {
    // The base shot is in sequence; its only item is the deep load (Form).
    expect(openingTab(score("seq-base"), DEFAULT_FOCUS)).toBe("form");
    expect(openingTab(score("seq-release-late"), DEFAULT_FOCUS)).toBe(
      "sequencing",
    );
    expect(openingTab(score("fault-shoulder-shrug"), DEFAULT_FOCUS)).toBe(
      "form",
    );
  });
  it("a chosen lead wins", () => {
    const f = { ...DEFAULT_FOCUS, lead: "form" as const };
    expect(openingTab(score("seq-release-late"), f)).toBe("form");
    const s = { ...DEFAULT_FOCUS, lead: "sequencing" as const };
    expect(openingTab(score("fault-shoulder-shrug"), s)).toBe("sequencing");
  });
  it("opening keyframe and chip", () => {
    expect(openingKeyframe(score("fault-shoulder-shrug"))).toBe("load");
    expect(openingKeyframe(score("fault-head-drift"))).toBe("release");
    expect(openingKeyframe(score("seq-base"))).toBe("load");
    expect(openingSequencingCheck(score("seq-release-late"))).toBe(
      "seq.release",
    );
    expect(openingSequencingCheck(score("seq-base"))).toBe("seq.set_point");
  });
});

describe("sequencing chips", () => {
  it("in zone, out of sequence, early, style", () => {
    const base = score("seq-base").sequencing.items;
    const sp = sequencingChip(base.find((s) => s.id === "seq.set_point")!);
    expect(sp).toMatchObject({ label: "in zone", band: "green" });
    expect(sp.sentence).toBe("Set point vs leg drive, in zone.");
    expect(sp.explanation).toMatch(
      /^The ball reached set point \d+% of the shot (before|after) your leg drive started \(0\.\d\d s (before|after)\)\. In zone: from 42% of the shot before to 45% after\.$/,
    );

    const late = score("seq-release-late").sequencing.items;
    const rel = sequencingChip(late.find((s) => s.id === "seq.release")!);
    expect(rel).toMatchObject({ label: "out of sequence", band: "red" });
    expect(rel.sentence).toBe(
      "Release out of sequence, starts after legs straight.",
    );
    expect(rel.explanation).toContain("after your legs straightened");

    const early = score("seq-set-point-early").sequencing.items;
    const e = sequencingChip(early.find((s) => s.id === "seq.set_point")!);
    expect(e).toMatchObject({ label: "early 3", band: "yellow" });
    expect(e.sentence).toBe("Set point vs leg drive, early by 3.");

    const dip = sequencingChip(base.find((s) => s.id === "seq.dip")!);
    expect(dip.band).toBe("style");
    expect(dip.label).toBe("early"); // the catch: hands drop first (D6)
    expect(dip.explanation).toContain("not scored");
  });
  it("the chip sentence matches the readback", () => {
    for (const id of ["seq-release-late", "seq-set-point-early"]) {
      const s = score(id);
      for (const item of readbackItems(s, DEFAULT_FOCUS).filter(
        (i) => i.area === "sequencing",
      )) {
        const chip = sequencingChip(
          s.sequencing.items.find((x) => x.id === item.id)!,
        );
        expect(chip.sentence).toBe(item.text);
      }
    }
  });
  it("words for offsets and zones", () => {
    expect(offsetWords(-200)).toBe("0.20 s before");
    expect(offsetWords(50)).toBe("0.05 s after");
    expect(offsetWords(2)).toBe("together");
    expect(zoneWords(-400, 30)).toBe("from 0.40 s before to 0.03 s after");
    expect(zoneWords(-100, -30)).toBe("0.03–0.10 s before");
    expect(zoneWords(20, 90)).toBe("0.02–0.09 s after");
    expect(pctWords(-9.4)).toBe("9% of the shot before");
    expect(pctWords(0.4)).toBe("together");
    expect(pctZoneWords(-42, 45)).toBe("from 42% of the shot before to 45% after");
    expect(pctZoneWords(5, 30)).toBe("5%–30% of the shot after");
  });
});

describe("timeline", () => {
  it("places each zone by its leg event", () => {
    const s = score("seq-base");
    const tl = timelineModel(s.sequencing.items, (f) => f / fps)!;
    expect(tl.legs).toHaveLength(4);
    expect(tl.hands).toHaveLength(4);
    for (const z of tl.zones) {
      const leg = tl.legs.find((l) => l.id === z.id)!;
      const item = s.sequencing.items.find((i) => i.id === z.id)!;
      expect(z.from).toBeCloseTo(leg.t + item.zone!.passMin / 1000, 6);
      expect(z.to).toBeCloseTo(leg.t + item.zone!.passMax / 1000, 6);
    }
    const all = [
      ...tl.legs.map((e) => e.t),
      ...tl.hands.map((e) => e.t),
      ...tl.zones.flatMap((z) => [z.from, z.to]),
    ];
    expect(Math.min(...all)).toBeCloseTo(0.1, 6);
    expect(Math.max(...all)).toBeCloseTo(tl.duration - 0.1, 6);
    expect(tl.zones.filter((z) => z.scored).map((z) => z.id)).toEqual([
      "seq.set_point",
      "seq.release",
    ]);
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
    ).toEqual(["Load depth", "Hips over knees"]);
    expect(
      rows.filter((r) => r.kind === "style").every((r) => r.band === null),
    ).toBe(true);
    expect(keyframeBand(s, "load")).toBe("red");
    expect(faultKeyframes(s)).toEqual(["load"]);
    expect(formRows(s, "release").some((r) => r.kind === "fault")).toBe(false);
  });
  it("standards read 'in zone' or the phrase with its score", () => {
    const rows = formRows(score("fault-lean-back"), "release");
    expect(rows.find((r) => r.id === "release.back")).toMatchObject({
      label: "No lean back",
      value: "too far back by 1",
      band: "yellow",
    });
    expect(rows.find((r) => r.id === "release.elbow_bend")).toMatchObject({
      label: "Arm extension",
      value: "in zone",
      band: "green",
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
  });
});
