import { describe, expect, it } from "vitest";
import { detectEvents } from "./events";
import type { ShotSignals } from "./signals";

/**
 * Knees start bending: the start of the dip that ends at the deepest knee
 * bend. The steps of a catch-and-shoot (each a smaller knee bend) come
 * before it and must not be taken for it; a dip whose start was not seen
 * (legs hidden) has no start. Synthetic signals (30 fps) with known answers.
 */
function path(points: [number, number][], n: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const j = points.findIndex(([f]) => f >= i);
    if (j <= 0) out.push(points[Math.max(0, j)]![1]);
    else {
      const [f0, v0] = points[j - 1]!;
      const [f1, v1] = points[j]!;
      out.push(v0 + ((v1 - v0) * (i - f0)) / (f1 - f0));
    }
  }
  return out;
}

const N = 70;
function signals(knee: (number | null)[]): ShotSignals {
  // Hand: dips to frame 40, rises from 42 to its peak at 58, stays up.
  const wristY = Array.from({ length: N }, (_, i) =>
    i <= 40
      ? 0.5 + (i / 40) * 0.06
      : i <= 42
        ? 0.56
        : i <= 58
          ? 0.56 - (i - 42) * 0.016
          : 0.304,
  );
  // Hips lowest at the deepest knee bend (frame 44).
  const hipY = Array.from(
    { length: N },
    (_, i) => 0.6 + 0.04 * Math.max(0, 1 - Math.abs(i - 44) / 10),
  );
  const elbow = path(
    [
      [0, 150],
      [40, 150],
      [48, 70],
      [58, 172],
      [70, 172],
    ],
    N,
  );
  return {
    frameIndex: Array.from({ length: N }, (_, i) => i),
    t: Array.from({ length: N }, (_, i) => i / 30),
    wristY,
    hipY,
    kneeAngle: knee,
    elbowAngle: elbow,
  } as unknown as ShotSignals;
}

describe("knees start bending", () => {
  it("a standing shot: the start of the one dip", () => {
    const knee = path(
      [
        [0, 172],
        [34, 172],
        [44, 110],
        [54, 175],
        [70, 175],
      ],
      N,
    );
    const ev = detectEvents(signals(knee));
    expect(ev.kneesDeepest!).toBeCloseTo(44, 0);
    expect(ev.kneesStartBending!).toBeGreaterThanOrEqual(33);
    expect(ev.kneesStartBending!).toBeLessThanOrEqual(35.5);
  });

  it("after steps (catch-and-shoot): the final dip, not a step", () => {
    // Two steps, the second bending faster than the dip (knees to 135° in
    // 3 frames, back to 168°), then the dip.
    const knee = path(
      [
        [0, 170],
        [8, 140],
        [14, 168],
        [22, 168],
        [25, 135],
        [30, 168],
        [36, 165],
        [44, 110],
        [54, 175],
        [70, 175],
      ],
      N,
    );
    const ev = detectEvents(signals(knee));
    expect(ev.kneesStartBending!).toBeGreaterThan(29);
    expect(ev.kneesStartBending!).toBeLessThan(37);
  });

  it("a slow settle before a quick dip: the quick dip's start", () => {
    // Knees ease from 172° to 166° over 20 frames (a settle, not the dip).
    const knee = path(
      [
        [0, 172],
        [16, 172],
        [36, 166],
        [44, 110],
        [54, 175],
        [70, 175],
      ],
      N,
    );
    const ev = detectEvents(signals(knee));
    expect(ev.kneesStartBending!).toBeGreaterThan(33);
    expect(ev.kneesStartBending!).toBeLessThan(37);
  });

  it("legs hidden until mid-dip: no start", () => {
    const knee = path(
      [
        [0, 172],
        [34, 172],
        [44, 110],
        [54, 175],
        [70, 175],
      ],
      N,
    ).map((v, i) => (i < 39 ? null : v));
    const ev = detectEvents(signals(knee));
    expect(ev.kneesDeepest).not.toBeNull();
    expect(ev.kneesStartBending).toBeNull();
  });

  it("a wobble at the bottom: the legs drive from the second bottom", () => {
    // Down to 151° (40), up to 157° (43), down to 151° again (47), then the
    // drive to 176° (54). Frames like a real shallow dip (Klay Thompson #4).
    const knee = path(
      [
        [0, 170],
        [34, 170],
        [40, 151],
        [43, 157],
        [47, 151],
        [54, 176],
        [70, 176],
      ],
      N,
    );
    const ev = detectEvents(signals(knee));
    expect(ev.kneesDeepest!).toBeGreaterThan(46);
    expect(ev.kneesStraight!).toBeGreaterThan(50);
    expect(ev.kneesStartBending!).toBeLessThan(36);
  });

  it("a plateau in the air is not a wobble: straight before it", () => {
    // Down to 133° (44), up to 164° (49), a flat 161–164° (49–55: the
    // jump), then 176° (58). The legs were straight at the plateau.
    const knee = path(
      [
        [0, 172],
        [34, 172],
        [44, 133],
        [49, 164],
        [52, 161],
        [55, 164],
        [58, 176],
        [70, 176],
      ],
      N,
    );
    const ev = detectEvents(signals(knee));
    expect(ev.kneesDeepest!).toBeCloseTo(44, 0);
    expect(ev.kneesStraight!).toBeLessThan(49);
  });
});
