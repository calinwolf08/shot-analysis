/**
 * Builds replay pose fixtures for the feedback v2 sequencing and fault checks
 * (docs/feedback-v2-plan.md, "Test data") from the single side-on fixture.
 *
 * Sequencing fixtures re-time the arms against the legs: the arm landmarks
 * (elbows, wrists, hands) play on a warped clock while the rest of the body
 * keeps its own. Each arm stays attached to its shoulder: an arm landmark is
 * the shoulder's position now plus the arm's offset from the shoulder at the
 * warped time. Hand events move; leg events don't.
 *
 * Fault fixtures add one fault to the base shot: a shoulder shrug during the
 * load, an elbow re-bend before release, a head drift, or a lean back at
 * release.
 *
 * Writes src-tests/fixtures/poses/generated/<id>.json, <id>.expected.json and
 * manifest.json. The expected file holds what the fixture was built to show
 * (the intended event shifts or fault) and the events detected on it, so
 * tests can check both that the shift landed and that the fixture never
 * changes silently.
 *
 * Run from app/: npx tsx scripts/make-sequencing-fixtures.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  frameAt,
  detectEvents,
  reachFraction,
  type ShotEvents,
} from "../../src/metrics/v3/events";
import { computeSignals, type ShotSignals } from "../../src/metrics/v3/signals";
import { resampleUniform } from "../../src/metrics/keyframes/measure";

const here = dirname(fileURLToPath(import.meta.url));
const posesDir = join(here, "..", "src-tests", "fixtures", "poses");
const outDir = join(posesDir, "generated");
export const BASE_FIXTURE = "20201212_134104";

interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
  confidence?: number;
}
interface Frame {
  frameIndex: number;
  timestamp: number;
  poseConfidence?: number;
  landmarks: Landmark[] | null;
}
export interface Fixture {
  video: string;
  fps: number;
  totalFrames: number;
  width: number;
  height: number;
  frames: Frame[];
  [k: string]: unknown;
}

/** Hand events (what the warp moves) and leg events (fixed), in frames. */
export const HAND_EVENTS = [
  "ballDropStart",
  "ballRiseStart",
  "setPointReached",
  "setPoint",
  "armExtended",
] as const;
export const LEG_EVENTS = [
  "hipDropStart",
  "kneesDeepest",
  "kneesStartStraightening",
  "kneesStraight",
] as const;
type HandEvent = (typeof HAND_EVENTS)[number];
type LegEvent = (typeof LEG_EVENTS)[number];
export type EventFrames = Record<HandEvent | LegEvent, number | null>;

/** Arm landmarks per side, each attached to its shoulder. */
const ARMS: readonly { shoulder: number; joints: readonly number[] }[] = [
  { shoulder: 11, joints: [13, 15, 17, 19, 21] },
  { shoulder: 12, joints: [14, 16, 18, 20, 22] },
];
const HEAD = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const UPPER_BODY = Array.from({ length: 23 }, (_, i) => i);

/**
 * A warp anchor only (the generator's, frozen so the committed fixtures stay
 * as they are): the first point after the ball's lowest where the hand has
 * covered 80% of its climb to its height at `setPoint`, never after it. The
 * app reads the ball's arrival from its slow-down instead (ballArrival).
 */
function setPointReached(sig: ShotSignals, ev: ShotEvents): number | null {
  const sp = ev.setPoint;
  if (sp === null) return null;
  const from = ev.ballLowest ?? ev.ballRiseStart;
  if (from === null || from >= sp) return sp;
  const at = reachFraction(sig.wristY, from, sp, 0.8);
  if (at === null) return sp;
  const lo = ev.ballRiseStart ?? from;
  return Math.max(Math.min(lo, sp), Math.min(sp, at));
}

/** Detected events of a fixture, as fractional source frames. */
export function eventFrames(fx: Fixture): EventFrames {
  const frames = fx.frames
    .filter((f) => f.landmarks && f.landmarks.length > 0)
    .map((f) => ({
      frameIndex: f.frameIndex,
      timestamp: f.timestamp,
      landmarks: f.landmarks!,
    }));
  const sig = computeSignals(resampleUniform(frames), {
    shootingHand: "right",
    aspect: fx.width / fx.height,
  });
  const ev: ShotEvents = detectEvents(sig);
  const at = (idx: number | null) =>
    idx === null ? null : round(frameAt(sig, idx), 1);
  return {
    ballDropStart: at(ev.ballDropStart),
    ballRiseStart: at(ev.ballRiseStart),
    setPointReached: at(setPointReached(sig, ev)),
    setPoint: at(ev.setPoint),
    armExtended: at(ev.armExtended),
    hipDropStart: at(ev.hipDropStart),
    kneesDeepest: at(ev.kneesDeepest),
    kneesStartStraightening: at(ev.kneesStartStraightening),
    kneesStraight: at(ev.kneesStraight),
  };
}

function round(v: number, dp: number): number {
  const k = 10 ** dp;
  return Math.round(v * k) / k;
}

/** The pose at a fractional frame: linear between the neighbouring frames. */
function poseAt(fx: Fixture, s: number): Landmark[] | null {
  const n = fx.frames.length;
  const c = Math.max(0, Math.min(n - 1, s));
  const a = Math.floor(c);
  const b = Math.min(n - 1, a + 1);
  const la = fx.frames[a]!.landmarks;
  const lb = fx.frames[b]!.landmarks;
  if (!la || !lb) return la ?? lb ?? null;
  const u = c - a;
  return la.map((p, j) => {
    const q = lb[j]!;
    return {
      x: p.x + u * (q.x - p.x),
      y: p.y + u * (q.y - p.y),
      z: p.z + u * (q.z - p.z),
      visibility: p.visibility + u * (q.visibility - p.visibility),
    };
  });
}

/** Piecewise-linear map through (from, to) points; flat outside them. */
function piecewise(points: readonly [number, number][], t: number): number {
  if (t <= points[0]![0]) return points[0]![1] + (t - points[0]![0]);
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    if (t <= x1) return y0 + ((t - x0) / (x1 - x0)) * (y1 - y0);
  }
  const [xl, yl] = points.at(-1)!;
  return yl + (t - xl);
}

function cloneFrames(fx: Fixture): Frame[] {
  return fx.frames.map((f) => ({
    ...f,
    landmarks: f.landmarks ? f.landmarks.map((l) => ({ ...l })) : null,
  }));
}

/**
 * Re-times the arms: `clock` maps an output frame to the source frame the arms
 * show at that moment (it may run backwards for a re-bend).
 */
export function warpArms(
  fx: Fixture,
  clock: (t: number) => number,
  attach: "shoulder" | "horizontal" = "shoulder",
): Frame[] {
  const out = cloneFrames(fx);
  for (const f of out) {
    if (!f.landmarks) continue;
    const src = poseAt(fx, clock(f.frameIndex));
    if (!src) continue;
    for (const arm of ARMS) {
      const sh = f.landmarks[arm.shoulder]!;
      const shSrc = src[arm.shoulder]!;
      for (const j of arm.joints) {
        const p = src[j]!;
        const l = f.landmarks[j]!;
        l.x = sh.x + (p.x - shSrc.x);
        l.y = attach === "shoulder" ? sh.y + (p.y - shSrc.y) : p.y;
        l.z = sh.z + (p.z - shSrc.z);
        l.visibility = p.visibility;
      }
    }
  }
  return out;
}

/**
 * A clock that moves hand events to new frames: anchors at every hand event
 * (unmoved ones stay put) and at the clip's ends, linear in between.
 */
export function shiftClock(
  base: EventFrames,
  shifts: Partial<Record<HandEvent, number>>,
  totalFrames: number,
): (t: number) => number {
  const pts: [number, number][] = [[0, 0]];
  for (const e of HAND_EVENTS) {
    const src = base[e];
    if (src === null) continue;
    pts.push([src + (shifts[e] ?? 0), src]);
  }
  pts.push([totalFrames - 1, totalFrames - 1]);
  pts.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < pts.length; i++) {
    if (pts[i]![0] <= pts[i - 1]![0] || pts[i]![1] < pts[i - 1]![1]) {
      throw new Error(`shifts reorder the hand events: ${JSON.stringify(pts)}`);
    }
  }
  return (t) => piecewise(pts, t);
}

/** Torso length (shoulder centre to hip centre) in pixels, mean over the clip. */
function torsoPx(fx: Fixture): number {
  let sum = 0;
  let n = 0;
  for (const f of fx.frames) {
    const l = f.landmarks;
    if (!l) continue;
    const sx = ((l[11]!.x + l[12]!.x) / 2) * fx.width;
    const sy = ((l[11]!.y + l[12]!.y) / 2) * fx.height;
    const hx = ((l[23]!.x + l[24]!.x) / 2) * fx.width;
    const hy = ((l[23]!.y + l[24]!.y) / 2) * fx.height;
    sum += Math.hypot(sx - hx, sy - hy);
    n++;
  }
  return sum / n;
}

/** +1 when the player faces image-right (nose ahead of the shoulders). */
function facing(fx: Fixture): 1 | -1 {
  let d = 0;
  for (const f of fx.frames) {
    const l = f.landmarks;
    if (!l) continue;
    d += l[0]!.x - (l[11]!.x + l[12]!.x) / 2;
  }
  return d >= 0 ? 1 : -1;
}

/** 0 before `from`, rising linearly to 1 at `to`, 1 after. */
function ramp(t: number, from: number, to: number): number {
  return Math.max(0, Math.min(1, (t - from) / (to - from)));
}

/** Moves landmarks by (dx, dy) pixels × ramp. */
function offsetPoints(
  fx: Fixture,
  frames: Frame[],
  joints: readonly number[],
  amount: (t: number) => { dx: number; dy: number },
): void {
  for (const f of frames) {
    if (!f.landmarks) continue;
    const { dx, dy } = amount(f.frameIndex);
    for (const j of joints) {
      f.landmarks[j]!.x += dx / fx.width;
      f.landmarks[j]!.y += dy / fx.height;
    }
  }
}

interface Variant {
  id: string;
  description: string;
  build: (fx: Fixture, base: EventFrames) => Frame[];
  intended: Record<string, unknown>;
}

const req = (v: number | null, name: string): number => {
  if (v === null) throw new Error(`base fixture has no ${name}`);
  return v;
};

function sequencingVariant(
  id: string,
  description: string,
  shifts: Partial<Record<HandEvent, number>>,
  style?: string,
): Variant {
  return {
    id,
    description,
    intended: {
      kind: "sequencing",
      shiftFrames: shifts,
      ...(style ? { style } : {}),
    },
    build: (fx, base) =>
      warpArms(fx, shiftClock(base, shifts, fx.frames.length)),
  };
}

/** Moves hand events to absolute frames (for the style fixtures). */
function styleVariant(
  id: string,
  description: string,
  style: string,
  target: (base: EventFrames) => Partial<Record<HandEvent, number>>,
): Variant {
  return {
    id,
    description,
    intended: { kind: "style", style },
    build: (fx, base) => {
      const to = target(base);
      const shifts: Partial<Record<HandEvent, number>> = {};
      for (const [e, f] of Object.entries(to) as [HandEvent, number][]) {
        shifts[e] = f - req(base[e], e);
      }
      return warpArms(fx, shiftClock(base, shifts, fx.frames.length));
    },
  };
}

export const VARIANTS: readonly Variant[] = [
  sequencingVariant(
    "seq-base",
    "The recorded shot, unchanged (one-motion).",
    {},
    "one-motion",
  ),
  sequencingVariant(
    "seq-dip-early",
    "Hands start dropping 10 frames earlier.",
    { ballDropStart: -10 },
  ),
  sequencingVariant(
    "seq-dip-late",
    "Hands start dropping 20 frames later: well after the legs start to bend.",
    { ballDropStart: 20 },
  ),
  sequencingVariant(
    "seq-rise-early",
    "Hands start rising about 5 frames earlier: well before the knees bottom out.",
    { ballRiseStart: -6 },
  ),
  sequencingVariant(
    "seq-rise-late",
    "Hands start rising about 4 frames later: after the knees bottom out.",
    { ballRiseStart: 6 },
  ),
  // The ball reaching set point is read from the hand's absolute height, which
  // the legs carry, so it only moves with the rest of the arm's late motion.
  sequencingVariant(
    "seq-set-point-early",
    "Ball reaches set point about 6 frames earlier (release moves with it).",
    { setPointReached: -6, setPoint: -6, armExtended: -6 },
  ),
  sequencingVariant(
    "seq-set-point-late",
    "Ball reaches set point about 3 frames later (release moves with it).",
    { setPointReached: 4, setPoint: 4, armExtended: 4 },
  ),
  sequencingVariant(
    "seq-release-late",
    "Release starts 3 frames later: just after the legs are straight.",
    { setPoint: 3, armExtended: 3 },
  ),
  styleVariant(
    "style-two-motion-bottom",
    "Ball set at the bottom: set point as the knees bottom out, release as the legs extend.",
    "two-motion-set-at-bottom",
    (b) => ({
      ballRiseStart: req(b.ballRiseStart, "ballRiseStart") - 8,
      setPointReached: req(b.kneesDeepest, "kneesDeepest"),
      setPoint: req(b.kneesStartStraightening, "kneesStartStraightening"),
      armExtended:
        req(b.kneesStartStraightening, "kneesStartStraightening") + 4,
    }),
  ),
  styleVariant(
    "style-set-and-hold",
    "Set and hold: release starts 6 frames late, well after the legs are straight. (8+ frames late and the app's shot detector no longer finds the shot in this clip.)",
    "two-motion-set-and-hold",
    (b) => ({
      setPoint: req(b.setPoint, "setPoint") + 6,
      armExtended: req(b.armExtended, "armExtended") + 6,
    }),
  ),
  {
    id: "fault-shoulder-shrug",
    description:
      "Shoulders (and arms) rise 0.12 torso during the load and stay up.",
    intended: {
      kind: "fault",
      fault: "shoulder_shrug",
      keyframe: "load",
      torso: 0.12,
    },
    build: (fx, base) => {
      const out = cloneFrames(fx);
      const end = req(base.ballRiseStart, "ballRiseStart");
      const T = torsoPx(fx);
      offsetPoints(
        fx,
        out,
        [11, 12, ...ARMS.flatMap((a) => a.joints)],
        (t) => ({
          dx: 0,
          dy: -0.12 * T * ramp(t, end - 12, end),
        }),
      );
      return out;
    },
  },
  {
    id: "fault-elbow-hitch",
    description:
      "After set point the elbow starts to extend, bends back to set point, then extends: release keeps its time.",
    intended: { kind: "fault", fault: "elbow_hitch", keyframe: "setPoint" },
    build: (fx, base) => {
      const rise = req(base.ballRiseStart, "ballRiseStart");
      const sp = req(base.setPoint, "setPoint");
      const ext = req(base.armExtended, "armExtended");
      if (sp - rise < 9)
        throw new Error("rise → set point too short for a hitch");
      // Output frame → arm source frame. The rise is played faster so the
      // hitch fits before set point's original time.
      const pts: [number, number][] = [
        [0, 0],
        [rise, rise],
        [sp - 6, sp],
        [sp - 3, sp + 0.6 * (ext - sp)],
        [sp, sp],
        [ext, ext],
        [fx.frames.length - 1, fx.frames.length - 1],
      ];
      return warpArms(fx, (t) => piecewise(pts, t));
    },
  },
  {
    id: "fault-head-drift",
    description: "The head drifts 0.25 torso forward between load and release.",
    intended: {
      kind: "fault",
      fault: "head_drift",
      from: "load",
      to: "release",
      torso: 0.25,
    },
    build: (fx, base) => {
      const out = cloneFrames(fx);
      const from = req(base.ballRiseStart, "ballRiseStart");
      const to = req(base.armExtended, "armExtended");
      const T = torsoPx(fx);
      const dir = facing(fx);
      offsetPoints(fx, out, HEAD, (t) => ({
        dx: dir * 0.25 * T * ramp(t, from, to),
        dy: 0,
      }));
      return out;
    },
  },
  {
    id: "fault-lean-back",
    description:
      "The upper body leans back 15° about the hips from set point to release, and stays.",
    intended: {
      kind: "fault",
      fault: "lean_back",
      keyframe: "release",
      degrees: 15,
    },
    build: (fx, base) => {
      const out = cloneFrames(fx);
      const from = req(base.setPoint, "setPoint");
      const to = req(base.armExtended, "armExtended");
      const dir = facing(fx);
      for (const f of out) {
        const l = f.landmarks;
        if (!l) continue;
        const th = ((15 * Math.PI) / 180) * ramp(f.frameIndex, from, to);
        if (th === 0) continue;
        const hx = ((l[23]!.x + l[24]!.x) / 2) * fx.width;
        const hy = ((l[23]!.y + l[24]!.y) / 2) * fx.height;
        // Rotate in pixels so the top of the body moves away from the facing
        // direction (back).
        const a = -dir * th;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (const j of UPPER_BODY) {
          const px = l[j]!.x * fx.width - hx;
          const py = l[j]!.y * fx.height - hy;
          l[j]!.x = (hx + px * c - py * s) / fx.width;
          l[j]!.y = (hy + px * s + py * c) / fx.height;
        }
      }
      return out;
    },
  },
  {
    id: "form-release-low",
    description:
      "Both arms rotate 20° forward and down about the shoulders from set point to release: the hands release low.",
    intended: {
      kind: "form",
      check: "release.hand_height",
      keyframe: "release",
      degrees: 20,
    },
    build: (fx, base) => {
      const out = cloneFrames(fx);
      const from = req(base.setPoint, "setPoint");
      const to = req(base.armExtended, "armExtended");
      const dir = facing(fx);
      for (const f of out) {
        const l = f.landmarks;
        if (!l) continue;
        const th = ((20 * Math.PI) / 180) * ramp(f.frameIndex, from, to);
        if (th === 0) continue;
        // Rotate in pixels toward the facing direction (the arm comes down
        // in front of the body).
        const a = dir * th;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (const arm of ARMS) {
          const sx = l[arm.shoulder]!.x * fx.width;
          const sy = l[arm.shoulder]!.y * fx.height;
          for (const j of arm.joints) {
            const px = l[j]!.x * fx.width - sx;
            const py = l[j]!.y * fx.height - sy;
            l[j]!.x = (sx + px * c - py * s) / fx.width;
            l[j]!.y = (sy + px * s + py * c) / fx.height;
          }
        }
      }
      return out;
    },
  },
];

/** Rounds landmark numbers to keep fixture files small. */
function compact(frames: Frame[]): Frame[] {
  return frames.map((f) => ({
    frameIndex: f.frameIndex,
    timestamp: f.timestamp,
    ...(f.poseConfidence !== undefined
      ? { poseConfidence: round(f.poseConfidence, 4) }
      : {}),
    landmarks: f.landmarks
      ? f.landmarks.map((l) => ({
          x: round(l.x, 5),
          y: round(l.y, 5),
          z: round(l.z, 5),
          visibility: round(l.visibility, 4),
        }))
      : null,
  }));
}

export interface Generated {
  id: string;
  fixture: Fixture;
  expected: Record<string, unknown> & {
    intended: Record<string, unknown>;
    baseEvents: EventFrames;
    detectedEvents: EventFrames;
  };
  manifest: {
    id: string;
    file: string;
    expectedShots: number;
    fps: number;
    totalFrames: number;
    description: string;
  };
}

/** Builds every fixture in memory (deterministic). */
export function generate(base: Fixture): Generated[] {
  const baseEvents = eventFrames(base);
  return VARIANTS.map((v) => {
    const fixture: Fixture = {
      ...base,
      video: `${v.id} (generated from ${BASE_FIXTURE})`,
      frames: compact(v.build(base, baseEvents)),
    };
    return {
      id: v.id,
      fixture,
      expected: {
        id: v.id,
        description: v.description,
        base: BASE_FIXTURE,
        intended: v.intended,
        baseEvents,
        detectedEvents: eventFrames(fixture),
      },
      manifest: {
        id: `generated/${v.id}`,
        file: `${v.id}.json`,
        expectedShots: 1,
        fps: base.fps,
        totalFrames: base.totalFrames,
        description: v.description,
      },
    };
  });
}

export function loadBase(): Fixture {
  return JSON.parse(
    readFileSync(join(posesDir, `${BASE_FIXTURE}.json`), "utf8"),
  ) as Fixture;
}

export const GENERATED_DIR = outDir;

function main(): void {
  const all = generate(loadBase());
  mkdirSync(outDir, { recursive: true });
  for (const g of all) {
    writeFileSync(join(outDir, `${g.id}.json`), JSON.stringify(g.fixture));
    writeFileSync(
      join(outDir, `${g.id}.expected.json`),
      JSON.stringify(g.expected, null, 2) + "\n",
    );
    const { baseEvents: be, detectedEvents: de } = g.expected;
    const moved = (e: HandEvent | LegEvent) => {
      const a = be[e];
      const b = de[e];
      return a === null || b === null
        ? "–"
        : (b - a >= 0 ? "+" : "") + (b - a).toFixed(1);
    };
    console.log(
      `${g.id.padEnd(26)} hands ${HAND_EVENTS.map(moved).join(" ")} | legs ${LEG_EVENTS.map(moved).join(" ")}`,
    );
  }
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(
      { base: BASE_FIXTURE, fixtures: all.map((g) => g.manifest) },
      null,
      2,
    ) + "\n",
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
