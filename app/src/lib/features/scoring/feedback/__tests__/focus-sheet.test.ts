import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  STANDARD_CHECK_KEYS,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import { keyframesForPoses } from "../../keyframes";
import {
  DEFAULT_FOCUS,
  FORM_PRESETS,
  activeFocusPreset,
  areaChecks,
  focusLabel,
  inFocus,
  openingKeyframe,
  readbackItems,
  resolveFocus,
  saveFocus,
  scoreShot,
  toggleCheck,
  withArea,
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
function score(id: string) {
  const p = JSON.parse(readFileSync(join(GEN, `${id}.json`), "utf8"));
  const k: ShotKeyframes = keyframesForPoses(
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
const preset = (id: string) => FORM_PRESETS.find((p) => p.id === id)!;

describe("focus presets", () => {
  it("form presets cover the standards and are all different", () => {
    expect(FORM_PRESETS.map((p) => p.id)).toEqual([
      "all",
      "legs",
      "timing",
      "set-point",
      "dip",
      "release",
      "posture",
    ]);
    for (const p of FORM_PRESETS)
      for (const id of p.checks) expect(STANDARD_CHECK_KEYS).toContain(id);
    const keys = FORM_PRESETS.map((p) => [...p.checks].sort().join());
    expect(new Set(keys).size).toBe(keys.length);
    expect(preset("release").checks).toEqual([
      "release.hand_reach",
      "release.hand_forward",
      "release.elbow_height",
      "release.elbow_forward",
      "release.back",
    ]);
    // Timing: where the legs are when the ball arrives and leaves, and the hold.
    expect([...preset("timing").checks].sort()).toEqual([
      "arrival.hold",
      "arrival.leg_drive",
      "setPoint.leg_drive",
    ]);
  });

  it("every check (null) is the All preset; an edit is Custom", () => {
    expect(activeFocusPreset(DEFAULT_FOCUS)?.id).toBe("all");
    const rel = withArea(DEFAULT_FOCUS, preset("release").checks);
    expect(activeFocusPreset(rel)?.id).toBe("release");
    expect(focusLabel(rel)).toBe("Release");
    const edited = toggleCheck(rel, "release.back");
    expect(activeFocusPreset(edited)).toBeNull();
    // Back on: the preset again; every check again: stored as null.
    expect(activeFocusPreset(toggleCheck(edited, "release.back"))?.id).toBe(
      "release",
    );
    expect(withArea(rel, STANDARD_CHECK_KEYS).form).toBeNull();
    expect(areaChecks(DEFAULT_FOCUS)).toEqual(STANDARD_CHECK_KEYS);
  });

  it("an older Sequencing pick is read as the Form checks it became", () => {
    const old: FeedbackFocus = {
      lead: "sequencing",
      sequencing: ["seq.release"],
      form: null,
      faults: true,
    };
    expect(resolveFocus(old, null).form).toEqual(["setPoint.leg_drive"]);
    const both: FeedbackFocus = {
      lead: "form",
      sequencing: null,
      form: ["release.back"],
      faults: false,
    };
    const f = resolveFocus(both, null);
    expect([...f.form!].sort()).toEqual([
      "arrival.hold",
      "arrival.leg_drive",
      "release.back",
      "setPoint.leg_drive",
    ]);
    expect(f.faults).toBe(false);
  });

  it("saving the focus retires the old per-check filter", async () => {
    const set = vi.fn(async () => {});
    await saveFocus({ set } as never, DEFAULT_FOCUS);
    expect(set).toHaveBeenCalledWith("feedbackFocus", {
      ...DEFAULT_FOCUS,
      sequencing: [],
    });
    expect(set).toHaveBeenCalledWith("feedbackChecks", null);
  });

  it("a saved focus reads back unchanged", async () => {
    let stored: unknown = null;
    const set = vi.fn(async (_k: string, v: unknown) => {
      if (_k === "feedbackFocus") stored = v;
    });
    const rel = withArea(DEFAULT_FOCUS, preset("release").checks);
    await saveFocus({ set } as never, rel);
    const back = resolveFocus(stored as FeedbackFocus, null);
    expect(activeFocusPreset(back)?.id).toBe("release");
    const off = toggleCheck(DEFAULT_FOCUS, "setPoint.leg_drive");
    await saveFocus({ set } as never, off);
    expect(
      inFocus(
        resolveFocus(stored as FeedbackFocus, null),
        "form",
        "setPoint.leg_drive",
      ),
    ).toBe(false);
  });
});

describe("the focus in review and readback", () => {
  const formRelease: FeedbackFocus = withArea(
    DEFAULT_FOCUS,
    preset("release").checks,
  );

  it("Release: only release items are spoken; review opens at Release", () => {
    const s = score("fault-lean-back");
    const items = readbackItems(s, formRelease);
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i.id).toMatch(/^release\.|^fault\.lean/);
    expect(openingKeyframe(s, formRelease)).toBe("release");
    // In zone at release: still opens on Release.
    expect(openingKeyframe(score("seq-base"), formRelease)).toBe("release");
  });

  it("an unchecked check isn't spoken, the score is unchanged", () => {
    const s = score("seq-release-late");
    const off = toggleCheck(DEFAULT_FOCUS, "setPoint.leg_drive");
    expect(inFocus(off, "form", "setPoint.leg_drive")).toBe(false);
    expect(readbackItems(s, DEFAULT_FOCUS).map((i) => i.id)).toContain(
      "setPoint.leg_drive",
    );
    expect(readbackItems(s, off).map((i) => i.id)).not.toContain(
      "setPoint.leg_drive",
    );
    // The score ignores the focus.
    expect(s.score).toBe(score("seq-release-late").score);
  });

  it("faults off: no fault spoken", () => {
    const s = score("fault-shoulder-shrug");
    const noFaults = { ...DEFAULT_FOCUS, faults: false };
    expect(readbackItems(s, noFaults).some((i) => i.area === "fault")).toBe(
      false,
    );
  });
});
