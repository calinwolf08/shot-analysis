import { describe, expect, it } from "vitest";
import {
  BACK_SPAN,
  checkGeometry,
  dotStacks,
  endAt,
  jointAt,
  nearestOnZone,
  placeCallout,
  poseIcons,
  WAIT_BAR_PER_S,
  type OverlayCheck,
  type OverlayLandmark,
  type Pt,
  type Zone,
} from "../keyframe-overlay";

const angle = (a: Pt, j: Pt, b: Pt) => {
  const u = { x: a.x - j.x, y: a.y - j.y };
  const v = { x: b.x - j.x, y: b.y - j.y };
  return Math.abs(
    (Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) * 180) / Math.PI,
  );
};
const inside = (z: Zone, p: Pt) => {
  if (z.kind === "ghost" || z.kind === "arrows" || z.kind === "wait")
    return false;
  if (z.kind === "wedge") {
    let c = false;
    const q = z.pts;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const a = q[i]!;
      const b = q[j]!;
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        c = !c;
    }
    return c;
  }
  return (
    p.x >= z.x - 1e-9 &&
    p.x <= z.x + z.w + 1e-9 &&
    p.y >= z.y - 1e-9 &&
    p.y <= z.y + z.h + 1e-9
  );
};

/** A right-handed player facing screen-right, side-on (right side near). */
function pose(): OverlayLandmark[] {
  const lm: OverlayLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 0,
  }));
  const set = (i: number, x: number, y: number) =>
    (lm[i] = { x, y, visibility: 0.9 });
  set(0, 0.56, 0.2); // nose
  set(8, 0.52, 0.2); // right ear
  set(11, 0.5, 0.3); // shoulders
  set(12, 0.5, 0.3);
  set(14, 0.58, 0.38); // right elbow
  set(16, 0.6, 0.28); // right wrist
  set(20, 0.63, 0.25); // right index
  set(23, 0.48, 0.55); // hips
  set(24, 0.48, 0.55);
  set(26, 0.56, 0.7); // right knee
  set(25, 0.56, 0.7);
  set(28, 0.5, 0.85); // right ankle
  set(27, 0.5, 0.85);
  set(32, 0.55, 0.87); // right foot index
  return lm;
}
const shot = {
  facing: 1 as const,
  nearSide: "right" as const,
  shootingSide: "right" as const,
  xScale: 1,
  lengths: { torso: 0.25, thigh: 0.17, arm: 0.2 },
  centreLine: true,
};
const check = (id: string, passMin: number, passMax: number): OverlayCheck => {
  const [keyframe, c] = id.split(".") as [
    OverlayCheck["keyframe"],
    OverlayCheck["check"],
  ];
  return { id, keyframe, check: c, passMin, passMax, score: 0 };
};

describe("target positions for angle checks", () => {
  it("jointAt puts the joint at the asked angle, both ends held", () => {
    const A = { x: 0, y: 1 };
    const B = { x: 0.1, y: 0 };
    const J = { x: 0.3, y: 0.5 };
    for (const d of [100, 140, 170]) {
      const j = jointAt(A, B, J, d);
      // B slides along the A→B line; recover it from the limb length.
      const lb = Math.hypot(B.x - J.x, B.y - J.y);
      const la = Math.hypot(J.x - A.x, J.y - A.y);
      expect(Math.hypot(j.x - A.x, j.y - A.y)).toBeCloseTo(la, 9);
      const u = {
        x: (B.x - A.x) / Math.hypot(B.x - A.x, B.y - A.y),
        y: (B.y - A.y) / Math.hypot(B.x - A.x, B.y - A.y),
      };
      const D = Math.sqrt(
        la * la + lb * lb - 2 * la * lb * Math.cos((d * Math.PI) / 180),
      );
      const b2 = { x: A.x + u.x * D, y: A.y + u.y * D };
      expect(angle(A, j, b2)).toBeCloseTo(d, 6);
      // Stays on the same side of the line as the real joint.
      expect(j.x).toBeGreaterThan(0);
    }
  });

  it("endAt swings the limb end to the asked angle", () => {
    const J = { x: 0, y: 0 };
    const R = { x: 0, y: 1 };
    const E = { x: 0.5, y: -0.5 };
    expect(angle(R, J, endAt(J, R, E, 120))).toBeCloseTo(120, 6);
  });
});

describe("checkGeometry", () => {
  const lm = pose();
  const raw = {
    knee: angle(lm[24]!, lm[26]!, lm[28]!),
    elbow: angle(lm[12]!, lm[14]!, lm[16]!),
    hinge: angle(lm[14]!, lm[16]!, lm[20]!),
  };

  it("knee bend: a box of knee positions, forward when it should bend more (D37)", () => {
    const v = raw.knee;
    const id = "rise.knee_bend";
    const knee = { x: lm[26]!.x, y: lm[26]!.y };
    const ok = checkGeometry(lm, shot, [check(id, v - 5, v + 5)])[id]!;
    expect(ok.dot).toEqual(knee);
    expect(ok.zone!.kind).toBe("box");
    expect(inside(ok.zone!, knee)).toBe(true);
    // More bent: the knee belongs further forward (screen-right) and lower.
    const bent = checkGeometry(lm, shot, [check(id, v - 40, v - 25)])[id]!;
    expect(inside(bent.zone!, knee)).toBe(false);
    if (bent.zone!.kind === "box") expect(bent.zone!.x).toBeGreaterThan(knee.x);
    // Straighter: back toward the ankle → hip line.
    const straight = checkGeometry(lm, shot, [check(id, v + 25, v + 40)])[id]!;
    expect(inside(straight.zone!, knee)).toBe(false);
    if (straight.zone!.kind === "box")
      expect(straight.zone!.x + straight.zone!.w).toBeLessThan(knee.x);
  });

  it("elbow angle is style: no dot or zone (D37)", () => {
    const g = checkGeometry(lm, shot, [
      check("rise.elbow_bend", raw.elbow - 5, raw.elbow + 5),
    ])["rise.elbow_bend"]!;
    expect(g.dot).toBeNull();
    expect(g.zone).toBeNull();
  });

  it("elbow: the upper arm's angle, drawn at the player's own arm (D38)", () => {
    const el = lm[14]!;
    const sh = lm[12]!;
    // Shoulder → elbow points 45° from straight down (forward and down).
    const lift = (Math.atan2(el.x - sh.x, el.y - sh.y) * 180) / Math.PI;
    expect(lift).toBeCloseTo(45, 6);
    const ok = checkGeometry(lm, shot, [
      check("arrival.elbow_lift", lift - 10, lift + 10),
    ])["arrival.elbow_lift"]!;
    expect(ok.joint).toBe("elbow");
    expect(ok.zone!.kind).toBe("box");
    expect(inside(ok.zone!, el)).toBe(true);
    // Elbow should be higher (pointing forward, 80–100°): the box is above
    // the elbow, at the shoulder's height, one upper arm in front.
    const low = checkGeometry(lm, shot, [check("arrival.elbow_lift", 80, 100)])[
      "arrival.elbow_lift"
    ]!.zone!;
    expect(inside(low, el)).toBe(false);
    if (low.kind === "box") {
      expect(low.y + low.h).toBeLessThan(el.y);
      const L = Math.hypot(el.x - sh.x, el.y - sh.y);
      // Holds the elbow pointing straight forward.
      expect(inside(low, { x: sh.x + L, y: sh.y })).toBe(true);
    }
  });

  it("ball keeps moving: a wait bar split by the legs, its circle above (D39, D42)", () => {
    const wr = lm[16]!;
    const waiting = {
      ...shot,
      ballWait: { down: 0, rising: 120, straight: 180, scored: 222.5 },
    };
    const c = {
      ...check("setPoint.ball_wait", -1000, 10),
      value: 222.5,
      score: 6,
    };
    const g = checkGeometry(lm, waiting, [c])["setPoint.ball_wait"]!;
    expect(g.joint).toBeNull();
    const z = g.zone!;
    expect(z.kind).toBe("wait");
    if (z.kind !== "wait") return;
    // Its length is the time the ball sat still (0.30 s), WAIT_BAR_PER_S
    // torsos a second; legs-down time (none here) is left out of the parts.
    expect(z.length).toBeCloseTo(0.3 * WAIT_BAR_PER_S * 0.25, 6);
    expect(z.ms).toBeCloseTo(300, 9);
    expect(z.parts).toEqual([
      { state: "rising", ms: 120 },
      { state: "straight", ms: 180 },
    ]);
    expect(z.dir).toBe(1);
    // Above and in front of the hand; the circle above the bar's start.
    expect(z.at.x).toBeGreaterThan(wr.x);
    expect(z.at.y).toBeLessThan(wr.y);
    expect(g.dot!.y).toBeLessThan(z.at.y);
    expect(g.dot!.x).toBeCloseTo(z.at.x, 9);
    // Straight through (no wait): no bar, the circle still off the wrist.
    const through = checkGeometry(
      lm,
      { ...shot, ballWait: { down: 0, rising: 0, straight: 0, scored: 0 } },
      [{ ...c, value: 0, score: 0 }],
    )["setPoint.ball_wait"]!;
    expect(through.zone!.kind === "wait" && through.zone!.length).toBe(0);
    expect(
      Math.hypot(through.dot!.x - wr.x, through.dot!.y - wr.y),
    ).toBeGreaterThan(0.05);
    // Not measured (an old shot without the split): nothing drawn.
    expect(checkGeometry(lm, shot, [c])["setPoint.ball_wait"]!.zone).toBeNull();
  });

  it("ball set before the legs drive: on the hip, a down arrow when it misses (D42)", () => {
    const hip = lm[24]!;
    const miss = checkGeometry(lm, shot, [
      { ...check("arrival.ball_early", -1000, 50), value: 125, score: 5 },
    ])["arrival.ball_early"]!;
    expect(miss.joint).toBe("hip");
    expect(miss.zone!.kind).toBe("arrows");
    if (miss.zone!.kind === "arrows") {
      expect(miss.zone!.words).toBe("legs still down");
      expect(miss.zone!.at.x).toBeCloseTo(hip.x, 6);
    }
    const ok = checkGeometry(lm, shot, [
      { ...check("arrival.ball_early", -1000, 50), value: 0, score: 0 },
    ])["arrival.ball_early"]!;
    expect(ok.joint).toBe("hip");
    expect(ok.zone).toBeNull();
  });

  it("hand forward and hand height at Set point: one box vs the head (D37)", () => {
    const wr = lm[16]!;
    const head = lm[8]!;
    const up = (head.y - wr.y) / 0.2;
    const fwd = (wr.x - head.x) / 0.2;
    const g = checkGeometry(lm, shot, [
      check("setPoint.hand_height", up - 0.1, up + 0.1),
      check("setPoint.hand_forward", fwd + 0.2, fwd + 0.4), // too far back
    ]);
    expect(g["setPoint.hand_height"]!.zone).toEqual(
      g["setPoint.hand_forward"]!.zone,
    );
    const box = g["setPoint.hand_forward"]!.zone!;
    expect(inside(box, wr)).toBe(false);
    if (box.kind === "box") expect(box.x).toBeGreaterThan(wr.x);
  });

  it("load depth: dot on the hip, a band of hip heights above the ankle", () => {
    // Hip 0.30 above the ankle; leg length 0.36 → 0.83.
    const tall = { ...shot, lengths: { ...shot.lengths, leg: 0.36 } };
    const ok = checkGeometry(lm, tall, [check("load.load_depth", 0.78, 0.88)])[
      "load.load_depth"
    ]!;
    expect(ok.joint).toBe("hip");
    expect(inside(ok.zone!, lm[24]!)).toBe(true);
    // Target 0.6–0.7: the band sits lower than the hip (sit deeper).
    const deeper = checkGeometry(lm, tall, [
      check("load.load_depth", 0.6, 0.7),
    ])["load.load_depth"]!.zone!;
    expect(inside(deeper, lm[24]!)).toBe(false);
    if (deeper.kind === "band") expect(deeper.y).toBeGreaterThan(lm[24]!.y);
    // Without the leg length (an older shot) there is no zone.
    expect(
      checkGeometry(lm, shot, [check("load.load_depth", 0.78, 0.88)])[
        "load.load_depth"
      ]!.zone,
    ).toBeNull();
  });

  it("leg drive: on the hip, a box of hip heights; still going down → arrows (D36)", () => {
    const leg =
      Math.hypot(lm[24]!.x - lm[26]!.x, lm[24]!.y - lm[26]!.y) +
      Math.hypot(lm[26]!.x - lm[28]!.x, lm[26]!.y - lm[28]!.y);
    const now = (lm[28]!.y - lm[24]!.y) / leg;
    // This frame is at drive 50: low and top straddle it.
    const legDrive = {
      signal: "ratio" as const,
      low: now - 0.1,
      top: now + 0.1,
      pre: now + 0.05,
    };
    const at = (value: number, score = 1, lo = -5, hi = 97) =>
      checkGeometry(lm, { ...shot, legDrive }, [
        { ...check("setPoint.leg_drive", lo, hi), value, score },
      ])["setPoint.leg_drive"]!;
    const hip = { x: lm[24]!.x, y: lm[24]!.y };
    // Too straight (limit 40, reading 50): the hips belong lower.
    const straight = at(50, 1, -5, 40);
    expect(straight.joint).toBe("hip");
    expect(straight.dot).toEqual(hip);
    expect(straight.zone!.kind).toBe("box");
    expect(inside(straight.zone!, hip)).toBe(false);
    if (straight.zone!.kind === "box")
      expect(straight.zone!.y).toBeGreaterThan(hip.y);
    expect(straight.label).toBe("legs too straight");
    // In zone: the box holds the hip, no label.
    const ok = at(50, 0);
    expect(inside(ok.zone!, hip)).toBe(true);
    expect(ok.label).toBeUndefined();
    // Hips still going down: arrows at the hip, no box.
    const down = at(-20);
    expect(down.zone!.kind).toBe("arrows");
    if (down.zone!.kind === "arrows") {
      expect(down.zone!.at).toEqual(hip);
      expect(down.zone!.size).toBeGreaterThan(0);
    }
    expect(down.dot).toEqual(hip);
    // With hips over knees: one shared box.
    const both = checkGeometry(lm, { ...shot, legDrive }, [
      { ...check("setPoint.leg_drive", -5, 97), value: 50, score: 0 },
      check("setPoint.hips_over_knees", -0.6, -0.4),
    ]);
    expect(both["setPoint.leg_drive"]!.zone).toEqual(
      both["setPoint.hips_over_knees"]!.zone,
    );
  });

  it("knee bend: labelled when too bent, the knee outside the box", () => {
    const real = angle(lm[24]!, lm[26]!, lm[28]!);
    const shin = lm[26]!;
    const g = (lo: number, value: number, score: number) =>
      checkGeometry(lm, shot, [
        { ...check("arrival.knee_bend", lo, 180), value, score },
      ])["arrival.knee_bend"]!;
    const bent = g(real + 20, real, 2);
    expect(bent.label).toBe("knees too bent");
    expect(inside(bent.zone!, shin)).toBe(false);
    const fine = g(real - 10, real, 0);
    expect(fine.label).toBeUndefined();
    expect(inside(fine.zone!, shin)).toBe(true);
  });

  it("hand height and ball close share one box where the hand should be (D35)", () => {
    const hc = { x: 0.48, y: 0.55 };
    // In arm lengths (D38).
    const height = (hc.y - lm[16]!.y) / 0.2;
    const close = (lm[16]!.x - hc.x) / 0.2;
    const gs = checkGeometry(lm, shot, [
      check("load.hand_height", height - 0.1, height + 0.1),
      check("load.ball_close", close + 0.3, close + 0.5), // ball too close
    ]);
    // One box for both: its height from hand height, how far forward from
    // ball close.
    expect(gs["load.hand_height"]!.zone).toEqual(gs["load.ball_close"]!.zone);
    const box = gs["load.ball_close"]!.zone!;
    expect(inside(box, lm[16]!)).toBe(false);
    if (box.kind === "box") {
      expect(box.x).toBeGreaterThan(lm[16]!.x);
      expect(box.y).toBeLessThan(lm[16]!.y);
      expect(box.y + box.h).toBeGreaterThan(lm[16]!.y);
    }
    // Both in range: the box holds the wrist.
    const ok = checkGeometry(lm, shot, [
      check("load.hand_height", height - 0.1, height + 0.1),
      check("load.ball_close", close - 0.1, close + 0.1),
    ]);
    expect(inside(ok["load.hand_height"]!.zone!, lm[16]!)).toBe(true);
    // Hand height alone: its own box, which misses a hand too low.
    const low = checkGeometry(lm, shot, [
      check("load.hand_height", height + 0.3, height + 0.5),
    ]);
    expect(inside(low["load.hand_height"]!.zone!, lm[16]!)).toBe(false);
    // No line to the head or hips: just the box.
    expect(low["load.hand_height"]!.limbs).toEqual([]);
  });

  it("a tiny band is padded away from an out-of-range joint, never over it", () => {
    // Hand just below a tiny height band: the padded box must not swallow it.
    const height = (0.55 - lm[16]!.y) / 0.2;
    const g = checkGeometry(lm, shot, [
      check("load.hand_height", height + 0.01, height + 0.02),
    ])["load.hand_height"]!;
    expect(inside(g.zone!, g.dot!)).toBe(false);
  });

  it("draws the stored measured joints when the shot has them", () => {
    const pts = {
      wrist: { x: 0.7, y: 0.3 },
      elbow: { x: 0.6, y: 0.4 },
      shoulder: { x: 0.5, y: 0.3 },
      index: { x: 0.72, y: 0.27 },
      hip: { x: 0.48, y: 0.55 },
      knee: { x: 0.56, y: 0.7 },
      ankle: { x: 0.5, y: 0.85 },
      head: { x: 0.52, y: 0.2 },
      hipCentre: { x: 0.48, y: 0.55 },
      shoulderCentre: { x: 0.5, y: 0.3 },
    };
    const g = checkGeometry(
      lm,
      {
        ...shot,
        points: {
          setup: null,
          load: null,
          rise: pts,
          arrival: null,
          setPoint: null,
          release: null,
        },
      },
      [check("rise.hand_height", 0, 0.1)],
    )["rise.hand_height"]!;
    expect(g.dot).toEqual({ x: 0.7, y: 0.3 });
  });

  it("back: a box of shoulder positions; hips: a box at hip height", () => {
    const lean = (Math.atan2(0.5 - 0.48, 0.55 - 0.3) * 180) / Math.PI;
    const g = checkGeometry(lm, shot, [
      check("rise.back", lean - 3, lean + 3),
      check("rise.hips_over_knees", -0.6, -0.4),
    ]);
    expect(g["rise.back"]!.zone!.kind).toBe("box");
    expect(inside(g["rise.back"]!.zone!, g["rise.back"]!.dot!)).toBe(true);
    // Should lean further forward: the box is in front of the shoulders.
    const fwd = checkGeometry(lm, shot, [
      check("rise.back", lean + 10, lean + 20),
    ])["rise.back"]!.zone!;
    expect(inside(fwd, lm[12]!)).toBe(false);
    if (fwd.kind === "box") expect(fwd.x).toBeGreaterThan(lm[12]!.x);
    // A one-sided limit (−5..90) draws only BACK_SPAN of it: the box spans
    // the shoulder positions from −5° to −5° + BACK_SPAN.
    const wide = checkGeometry(lm, shot, [check("release.back", -5, 90)])[
      "release.back"
    ]!.zone!;
    const R = Math.hypot(0.5 - 0.48, 0.55 - 0.3);
    if (wide.kind === "box") {
      const sin = (d: number) => Math.sin((d * Math.PI) / 180);
      expect(wide.w).toBeCloseTo(R * (sin(-5 + BACK_SPAN) - sin(-5)), 2);
    }
    const band = g["rise.hips_over_knees"]!.zone!;
    expect(band.kind).toBe("box");
    if (band.kind === "box") {
      expect(band.y).toBeLessThan(lm[24]!.y);
      expect(band.y + band.h).toBeGreaterThan(lm[24]!.y);
      expect(band.y + band.h).toBeLessThan(lm[26]!.y); // not down to the floor
      // hip − knee = −0.08 = −0.47 thighs: inside −0.6..−0.4.
      expect(inside(band, { x: lm[24]!.x, y: lm[24]!.y })).toBe(true);
    }
  });

  it("the hold has no dot or zone", () => {
    const g = checkGeometry(lm, shot, [check("setPoint.hold", 0, 0.07)])[
      "setPoint.hold"
    ]!;
    expect(g.dot).toBeNull();
    expect(g.zone).toBeNull();
  });

  it("mirrors for a player facing screen-left", () => {
    const m = lm.map((l) => ({ ...l, x: 1 - l.x }));
    const g = checkGeometry(m, { ...shot, facing: -1 }, [
      check("rise.hips_over_knees", -0.6, -0.4),
    ]);
    const band = g["rise.hips_over_knees"]!.zone!;
    expect(inside(band, { x: m[24]!.x, y: m[24]!.y })).toBe(true);
  });
});

describe("dot stacks, arrows and the callout", () => {
  it("stacks dots on the same joint, worst first, one circle (no overlap)", () => {
    const s = dotStacks([
      { id: "a", at: { x: 100, y: 100 }, score: 0 },
      { id: "b", at: { x: 104, y: 102 }, score: 3 },
      { id: "c", at: { x: 200, y: 100 }, score: 1 },
    ]);
    expect(s).toHaveLength(2);
    expect(s[0]!.ids).toEqual(["b", "a"]);
    expect(s[0]!.pos[0]).toEqual(s[0]!.pos[1]);
    expect(s[1]!.ids).toEqual(["c"]);
  });

  it("arrows to the zone's nearest edge, none from inside", () => {
    const rect = { kind: "rect" as const, x: 10, y: 10, w: 20, h: 20 };
    expect(nearestOnZone(rect, { x: 15, y: 15 })).toBeNull();
    expect(nearestOnZone(rect, { x: 50, y: 15 })).toEqual({ x: 30, y: 15 });
    const tri = {
      kind: "poly" as const,
      pts: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ],
    };
    expect(nearestOnZone(tri, { x: 1, y: 1 })).toBeNull();
    expect(nearestOnZone(tri, { x: -5, y: 5 })).toEqual({ x: 0, y: 5 });
  });

  it("puts the callout in free space, near its dot", () => {
    // Obstacles fill the left half; the dot is in the middle.
    const obstacles = [];
    for (let x = 0; x < 200; x += 10)
      for (let y = 0; y < 400; y += 10)
        obstacles.push({ x, y, weight: 5, radius: 6 });
    const p = placeCallout({ w: 120, h: 40 }, { x: 200, y: 200 }, obstacles, {
      x0: 0,
      y0: 0,
      x1: 400,
      y1: 400,
    });
    expect(p.x).toBeGreaterThanOrEqual(200);
    expect(Math.abs(p.y + 20 - 200)).toBeLessThan(80);
  });

  it("draws one stick figure per keyframe on a shared scale", () => {
    const icons = poseIcons([pose(), null, pose()], 1, "right");
    expect(icons[1]).toBeNull();
    expect(icons[0]!.lines.length).toBeGreaterThanOrEqual(5);
    for (const [a, b] of icons[0]!.lines) {
      for (const p of [a, b]) {
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(44);
      }
    }
  });
});
