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
  SEQUENCING_PRESETS,
  activeFocusPreset,
  areaChecks,
  inFocus,
  openingKeyframe,
  openingSequencingCheck,
  openingTab,
  readbackItems,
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
const preset = (area: "form" | "sequencing", id: string) =>
  (area === "form" ? FORM_PRESETS : SEQUENCING_PRESETS).find(
    (p) => p.id === id,
  )!;

describe("focus presets", () => {
  it("form presets cover the standards and are all different", () => {
    expect(FORM_PRESETS.map((p) => p.id)).toEqual([
      "all",
      "legs",
      "set-point",
      "dip",
      "release",
      "posture",
    ]);
    for (const p of FORM_PRESETS)
      for (const id of p.checks) expect(STANDARD_CHECK_KEYS).toContain(id);
    const keys = FORM_PRESETS.map((p) => [...p.checks].sort().join());
    expect(new Set(keys).size).toBe(keys.length);
    expect(preset("form", "release").checks).toEqual([
      "release.elbow_bend",
      "release.hand_height",
      "release.back",
    ]);
  });

  it("every check (null) is the All preset; an edit is Custom", () => {
    expect(activeFocusPreset(DEFAULT_FOCUS, "form")?.id).toBe("all");
    expect(activeFocusPreset(DEFAULT_FOCUS, "sequencing")?.id).toBe("all");
    const rel = withArea(
      DEFAULT_FOCUS,
      "form",
      preset("form", "release").checks,
    );
    expect(activeFocusPreset(rel, "form")?.id).toBe("release");
    const edited = toggleCheck(rel, "form", "release.back");
    expect(activeFocusPreset(edited, "form")).toBeNull();
    // Back on: the preset again; every check again: stored as null.
    expect(
      activeFocusPreset(toggleCheck(edited, "form", "release.back"), "form")
        ?.id,
    ).toBe("release");
    expect(withArea(rel, "form", STANDARD_CHECK_KEYS).form).toBeNull();
    expect(areaChecks(DEFAULT_FOCUS, "sequencing")).toEqual([
      "seq.set_point",
      "seq.release",
    ]);
  });

  it("saving the focus retires the old per-check filter", async () => {
    const set = vi.fn(async () => {});
    await saveFocus({ set } as never, DEFAULT_FOCUS);
    expect(set).toHaveBeenCalledWith("feedbackFocus", DEFAULT_FOCUS);
    expect(set).toHaveBeenCalledWith("feedbackChecks", null);
  });
});

describe("the focus in review and readback", () => {
  const formRelease: FeedbackFocus = withArea(
    { ...DEFAULT_FOCUS, lead: "form" },
    "form",
    preset("form", "release").checks,
  );

  it("Form → Release: only release items are spoken; review opens on Form at Release", () => {
    const s = score("fault-lean-back");
    const items = readbackItems(s, formRelease);
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i.id).toMatch(/^release\.|^fault\.lean/);
    expect(openingTab(s, formRelease)).toBe("form");
    expect(openingKeyframe(s, formRelease)).toBe("release");
    // In zone at release: still opens on Release.
    expect(openingKeyframe(score("seq-base"), formRelease)).toBe("release");
  });

  it("an unchecked sequencing check isn't spoken or opened, the score is unchanged", () => {
    const s = score("seq-release-late");
    const off = toggleCheck(DEFAULT_FOCUS, "sequencing", "seq.release");
    expect(inFocus(off, "sequencing", "seq.release")).toBe(false);
    expect(readbackItems(s, DEFAULT_FOCUS).map((i) => i.id)).toContain(
      "seq.release",
    );
    expect(readbackItems(s, off).map((i) => i.id)).not.toContain("seq.release");
    expect(openingSequencingCheck(s, DEFAULT_FOCUS)).toBe("seq.release");
    expect(openingSequencingCheck(s, off)).not.toBe("seq.release");
    // Scores ignore the focus.
    expect(s.sequencing.score).toBe(score("seq-release-late").sequencing.score);
  });

  it("faults off: no fault spoken or opened on", () => {
    const s = score("fault-shoulder-shrug");
    const noFaults = { ...DEFAULT_FOCUS, faults: false };
    expect(readbackItems(s, noFaults).some((i) => i.area === "fault")).toBe(
      false,
    );
    // The deep load (the fixtures' base) is left: Form.
    expect(openingTab(s, noFaults)).toBe("form");
  });

  it("back to Auto restores the priority order", () => {
    const s = score("seq-release-late");
    const auto = { ...formRelease, lead: "auto" as const };
    expect(readbackItems(s, { ...DEFAULT_FOCUS }).map((i) => i.id)).toEqual(
      readbackItems(s, { ...auto, form: null }).map((i) => i.id),
    );
    expect(readbackItems(s, DEFAULT_FOCUS)[0]!.area).toBe("sequencing");
  });
});
