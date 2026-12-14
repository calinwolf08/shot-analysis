/**
 * A held set point must not end the rep: on the frames so far, the release
 * estimate sits at the newest high point, which is set point while the ball
 * is held there, so the rep used to end before the ball was released (and
 * the wait at set point, D39, read 0). The estimate now only counts once the
 * shooting arm has extended, or the wrist risen above set-point height, at or
 * after it (D40).
 */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it, vi } from "vitest";
import type { AnalysisResult } from "basketball-shot-analysis";
import type { LandmarkFrame } from "$lib/features/analysis";
import { createLiveRepCoordinator } from "../../coordinator/coordinator";
import {
  elbowAngle,
  keyframeRelease,
  RELEASE_ARM_EXTENDED_DEG,
  RELEASE_WRIST_HEIGHT_TORSO,
  wristHeight,
} from "../full-rate";

interface RawFixture {
  fps: number;
  width: number;
  height: number;
  frames: {
    frameIndex: number;
    poseConfidence?: number;
    landmarks: { x: number; y: number; visibility?: number }[] | null;
  }[];
}

function load(id: string) {
  const raw = JSON.parse(
    readFileSync(
      join(process.cwd(), "src-tests/fixtures/poses", `${id}.json`),
      "utf8",
    ),
  ) as RawFixture;
  const frames = raw.frames.map((f) => {
    const l = f.landmarks?.length ? f.landmarks : null;
    return {
      timestamp: (f.frameIndex * 1000) / raw.fps,
      landmarks: l,
      poseConfidence:
        f.poseConfidence ??
        (l ? l.reduce((a, p) => a + (p.visibility ?? 1), 0) / l.length : 0),
    } as unknown as LandmarkFrame;
  });
  return { raw, frames };
}

/** Source frame of the last frame in each rep window the coordinator ends. */
async function repEnds(id: string): Promise<number[]> {
  const { raw, frames } = load(id);
  const ends: number[] = [];
  const c = createLiveRepCoordinator(
    {
      analyze: async (fr) => {
        ends.push(Math.round((fr.at(-1)!.timestamp * raw.fps) / 1000));
        return { shots: [{}] } as unknown as AnalysisResult;
      },
      releaseAt: keyframeRelease({
        shootingHand: "right",
        aspect: () => raw.width / raw.height,
      }),
    },
    { shootingHand: "right" },
  );
  c.start();
  for (const f of frames) {
    c.pushFrame(f);
    if (c.state === "ANALYZING")
      await vi.waitFor(() => expect(c.state).not.toBe("ANALYZING"));
    if (c.state === "FEEDBACK") c.dismissFeedback();
  }
  return ends;
}

describe("elbowAngle", () => {
  const frame = (wrist: { x: number; y: number }) =>
    ({
      landmarks: Object.assign([], {
        12: { x: 0.5, y: 0.3 },
        14: { x: 0.5, y: 0.4 },
        16: wrist,
      }),
    }) as unknown as LandmarkFrame;
  it("straight is 180°, a right angle is 90° (aspect-corrected)", () => {
    expect(elbowAngle(frame({ x: 0.5, y: 0.5 }), "right", 1)).toBeCloseTo(180);
    expect(elbowAngle(frame({ x: 0.6, y: 0.4 }), "right", 1)).toBeCloseTo(90);
    // Half as wide as tall: 0.1 across is 0.05 of the height, so the
    // forearm leans further back toward the upper arm.
    expect(elbowAngle(frame({ x: 0.6, y: 0.3 }), "right", 0.5)).toBeLessThan(
      elbowAngle(frame({ x: 0.6, y: 0.3 }), "right", 1)!,
    );
  });
  it("null without the arm", () => {
    expect(
      elbowAngle({ landmarks: null } as unknown as LandmarkFrame, "right", 1),
    ).toBeNull();
  });
});

describe("wristHeight", () => {
  it("torso lengths above the shoulders", () => {
    const f = {
      landmarks: Object.assign([], {
        11: { x: 0.5, y: 0.4 },
        12: { x: 0.5, y: 0.4 },
        23: { x: 0.5, y: 0.6 },
        24: { x: 0.5, y: 0.6 },
        16: { x: 0.5, y: 0.25 },
      }),
    } as unknown as LandmarkFrame;
    expect(wristHeight(f, "right")).toBeCloseTo(0.75);
    expect(wristHeight(f, "left")).toBeNull();
  });
});

describe("a held set point doesn't end the rep (clip-1, rep 1)", () => {
  // Whole-clip keyframes: set point 228.7, release 242.6, finish 248.2.
  const id = "fault-clips/clip-1-rep1";

  it("no release while the ball is held at set point", () => {
    const { raw, frames } = load(id);
    const rel = keyframeRelease({
      shootingHand: "right",
      aspect: () => raw.width / raw.height,
    });
    // The frames so far, up to well into the hold (the arm still bent).
    expect(rel(frames.slice(165, 238))).toBeNull();
    // After the release, the arm extended: the release is found.
    const r = rel(frames.slice(165, 256));
    expect(r).not.toBeNull();
    expect((r! * raw.fps) / 1000).toBeGreaterThan(242);
  });

  it("the rep ends after the finish, not during the hold", async () => {
    const ends = await repEnds(id);
    expect(ends.some((e) => e >= 248 && e < 270)).toBe(true);
    expect(ends.some((e) => e >= 225 && e < 248)).toBe(false);
  });

  it("the hold is well short of both release signs", () => {
    const { raw, frames } = load(id);
    const hold = frames.slice(229, 242);
    const elbow = hold.map(
      (f) => elbowAngle(f, "right", raw.width / raw.height) ?? 0,
    );
    const wrist = hold.map((f) => wristHeight(f, "right") ?? 0);
    expect(Math.max(...elbow)).toBeLessThan(RELEASE_ARM_EXTENDED_DEG - 20);
    expect(Math.max(...wrist)).toBeLessThan(RELEASE_WRIST_HEIGHT_TORSO - 0.15);
  });
});

it("seven shots: the two with a wait aren't cut, the rest end as before", async () => {
  // Whole-clip finishes of the two reps that used to end before the release.
  // Its shots filmed from behind (elbow never straight in 2D) still end at
  // their release by the wrist's height, so no rep swallows the next shot.
  const ends = await repEnds("20190804_140654");
  expect(ends).toHaveLength(11);
  expect(ends.some((e) => e >= 643 && e < 665)).toBe(true);
  expect(ends.some((e) => e >= 774 && e < 795)).toBe(true);
  expect(ends.some((e) => e >= 630 && e < 643)).toBe(false);
  expect(ends.some((e) => e >= 755 && e < 774)).toBe(false);
});
