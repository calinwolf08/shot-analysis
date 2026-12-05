/**
 * Fault clips (reference-data/fault-clips): self-recorded form shots, one
 * practiced fault per clip. Each clip's side-on reps are scored through the
 * same core as live practice and must flag the clip's fault (manifest
 * `expect`); the reps filmed from the front or back are rejected; a held
 * follow-through isn't a shot.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { KeyframeTargets, PoseData } from "basketball-shot-analysis";
import { analyzeAndScore } from "../core";

const ROOT = resolve(process.cwd(), "../reference-data/fault-clips");
const targets = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;

interface Clip {
  clip: string;
  fault: string;
  shootingHand: "left" | "right";
  sideOnReps: { frames: [number, number] }[];
  expect: {
    check: string;
    direction?: "early" | "late" | "low" | "high";
    outOfSequence?: boolean;
  } | null;
}
const manifest = existsSync(`${ROOT}/manifest.json`)
  ? (JSON.parse(readFileSync(`${ROOT}/manifest.json`, "utf8")) as {
      clips: Clip[];
    })
  : { clips: [] };

/** The extractor stores timestamps in ms; PoseData carries seconds. */
function load(clip: string): PoseData {
  const raw = JSON.parse(
    readFileSync(`${ROOT}/${clip}/poses.json`, "utf8"),
  ) as PoseData;
  return {
    ...raw,
    frames: raw.frames.map((f) => ({ ...f, timestamp: f.timestamp / 1000 })),
  };
}

describe("fault clips", () => {
  it.skipIf(manifest.clips.length === 0)("manifest is present", () => {
    expect(manifest.clips).toHaveLength(7);
  });

  for (const c of manifest.clips) {
    it(`${c.clip}: ${c.fault}`, () => {
      const pose = load(c.clip);
      const { shots, rejected } = analyzeAndScore(
        pose,
        { shootingHand: c.shootingHand, profile: "pro-form" },
        targets,
      );
      // Every side-on rep is scored (and nothing else); the rest rejected.
      expect(shots).toHaveLength(c.sideOnReps.length);
      expect(rejected.length).toBeGreaterThan(0);
      const posed = pose.frames.filter((f) => f.landmarks?.length);
      for (const [i, s] of shots.entries()) {
        const at = posed[s.analysis.frameRange.start]!.frameIndex;
        const [a, b] = c.sideOnReps[i]!.frames;
        expect(at, `rep ${i + 1} start`).toBeGreaterThanOrEqual(a - 5);
        expect(at, `rep ${i + 1} start`).toBeLessThanOrEqual(b);
        const e = c.expect;
        if (!e) continue;
        const rep = `rep ${i + 1}`;
        if (e.check.startsWith("seq.")) {
          const q = s.score.sequencing.items.find((x) => x.id === e.check)!;
          expect(q.score, rep).toBeGreaterThan(0);
          if (e.outOfSequence) expect(q.outOfSequence, rep).toBe(true);
          if (e.direction) expect(q.direction, rep).toBe(e.direction);
        } else {
          const r = s.score.form.standards.find((x) => x.id === e.check)!;
          expect(r.score, rep).toBeGreaterThan(0);
          expect(r.direction, rep).toBe(e.direction);
        }
      }
    });
  }
});
