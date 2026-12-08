/**
 * Legs and ball as positions, not event-vs-event timings
 * (docs/sequencing-redesign-confirmation.md):
 *
 * - Leg drive: where the hips are in the player's own dip, from the hip's
 *   height above the ankle over the leg's length (same frame, so moving
 *   toward / away from the camera doesn't matter). 0 = hips at their lowest,
 *   100 = their highest point of the shot, −100 = standing before the dip.
 *   Anchored on the hips' lowest point (`hipsLowest`), not the knee-angle
 *   minimum, which can sit hundreds of ms away on a flat bottom.
 * - Ball arrival: the ball slowing down at set point. After its fastest
 *   upward speed (wrist against the head, so a body that dips or rises
 *   doesn't move it), the first point where the speed falls below
 *   `SLOWDOWN_FRACTION` of that peak. Never after the set point keyframe: a
 *   shot without a pause arrives and releases together.
 *
 * Pure.
 */
import type { ShotSignals } from "../v3/signals";
import { valueAt, type ShotEvents } from "../v3/events";

/** The ball has arrived once its upward speed falls below this share of its peak. */
export const SLOWDOWN_FRACTION = 0.5;

/** Hip height above the ankle ÷ leg length, per sample (null: not tracked). */
export function legHeightSeries(sig: ShotSignals): (number | null)[] {
  const { hip, knee, ankle } = sig.pos;
  return sig.t.map((_, i) => {
    const hx = hip.x[i],
      hy = hip.y[i],
      kx = knee.x[i],
      ky = knee.y[i];
    const ax = ankle.x[i],
      ay = ankle.y[i];
    if ([hx, hy, kx, ky, ax, ay].some((v) => v === null || v === undefined))
      return null;
    const len =
      Math.hypot(hx! - kx!, hy! - ky!) + Math.hypot(kx! - ax!, ky! - ay!);
    return len > 0 ? (ay! - hy!) / len : null;
  });
}

/** Mean over ±2 samples (missing neighbours are skipped). */
function mean5(s: readonly (number | null)[]): (number | null)[] {
  return s.map((v, i) => {
    if (v === null) return null;
    let acc = 0;
    let n = 0;
    for (let k = -2; k <= 2; k++) {
      const w = s[i + k];
      if (w !== null && w !== undefined) {
        acc += w;
        n++;
      }
    }
    return acc / n;
  });
}

function extremeIn(
  s: readonly (number | null)[],
  from: number,
  to: number,
  kind: "max" | "min",
): number | null {
  let at: number | null = null;
  const lo = Math.max(0, Math.ceil(from));
  const hi = Math.min(s.length - 1, Math.floor(to));
  for (let i = lo; i <= hi; i++) {
    const v = s[i];
    if (v === null || v === undefined) continue;
    if (at === null || (kind === "max" ? v > s[at]! : v < s[at]!)) at = i;
  }
  return at;
}

/** Samples in `seconds` at this shot's sample rate. */
function samples(sig: ShotSignals, seconds: number): number {
  const n = sig.t.length;
  if (n < 2) return 0;
  const dt = (sig.t[n - 1]! - sig.t[0]!) / (n - 1);
  return dt > 0 ? Math.round(seconds / dt) : 0;
}

/**
 * The legs' height signal for a shot: hip above ankle ÷ leg length where the
 * legs are tracked through the dip, else the hip's height on screen (the
 * ankles can be out of frame). Leg drive is a share of the player's own dip,
 * so either reads the same.
 */
function legSignal(
  sig: ShotSignals,
  from: number,
  to: number,
): { r: (number | null)[]; signal: "ratio" | "hip" } {
  const ratio = legHeightSeries(sig);
  const lo = Math.max(0, Math.ceil(from));
  const hi = Math.min(ratio.length - 1, Math.floor(to));
  let have = 0;
  for (let i = lo; i <= hi; i++) if (ratio[i] !== null) have++;
  const whole = hi >= lo && have >= 0.9 * (hi - lo + 1);
  return whole
    ? { r: ratio, signal: "ratio" }
    : {
        r: sig.hipY.map((v) => (v === null || v === undefined ? null : -v)),
        signal: "hip",
      };
}

/**
 * Where the dip is searched for: from the ball starting down (else ~0.7 s
 * before it starts up) to the set point.
 */
function dipWindow(sig: ShotSignals, ev: ShotEvents): [number, number] | null {
  const end = ev.setPoint;
  const rise = ev.ballRiseStart ?? ev.ballLowest;
  if (end === null || rise === null) return null;
  const start = Math.min(
    ev.ballDropStart ?? rise - samples(sig, 0.67),
    rise - samples(sig, 0.17),
  );
  return [Math.max(0, start), end];
}

/**
 * A later dip counts as the shot's dip when it's at least this share as deep
 * as the deepest (a catch-and-hop dips twice; the legs drive from the last).
 */
export const LAST_DIP_SHARE = 0.5;

/** The dip the shot is driven from, in a legs' height series (index). */
function shotDip(
  sig: ShotSignals,
  r: readonly (number | null)[],
  w: [number, number],
): number | null {
  const deepest = extremeIn(r, w[0], w[1], "min");
  if (deepest === null) return null;
  const preAt = extremeIn(r, w[0] - samples(sig, 0.33), deepest, "max");
  const low = r[deepest]!;
  const pre = preAt === null ? low : r[preAt]!;
  const limit = low + (1 - LAST_DIP_SHARE) * (pre - low);
  const hi = Math.min(r.length - 1, Math.floor(w[1]));
  for (let i = hi; i > deepest; i--) {
    const v = r[i];
    const a = r[i - 1];
    const b = r[i + 1];
    if (v === null || v === undefined || a === null || a === undefined)
      continue;
    const localMin = v <= a && (b === null || b === undefined || v <= b);
    if (localMin && v <= limit) return i;
  }
  return deepest;
}

/**
 * The hips' lowest point in the dip (sample index; null: not found): the
 * bottom of the legs' height between the ball starting down and the set
 * point — of the last dip, when the player dips twice (`LAST_DIP_SHARE`).
 */
export function hipsLowest(sig: ShotSignals, ev: ShotEvents): number | null {
  const w = dipWindow(sig, ev);
  if (!w) return null;
  return shotDip(sig, legSignal(sig, w[0], w[1]).r, w);
}

/**
 * The legs' scale for a shot, stored for drawing (the review's hip band):
 * `signal` "ratio" = hip above ankle ÷ leg length (same frame), "hip" = the
 * hip's height on screen (−y, frame heights) when the ankles weren't
 * tracked. `low` = the hips' lowest, `top` = their highest point of the shot
 * (leg drive 100), `pre` = standing before the dip (−100).
 */
export interface LegDriveScale {
  readonly signal: "ratio" | "hip";
  readonly low: number;
  readonly top: number;
  readonly pre: number;
}

/** The legs' height a leg drive value stands for (inverse of the drive). */
export function legHeightAt(s: LegDriveScale, drive: number): number {
  return drive >= 0
    ? s.low + (drive / 100) * (s.top - s.low)
    : s.low + (-drive / 100) * (s.pre - s.low);
}

export interface LegDrive {
  readonly scale: LegDriveScale | null;
  /** Leg drive at a sample index (null: not measurable). */
  readonly at: (x: number | null) => number | null;
}

/**
 * Leg drive for a shot (see the file comment); `at` gives null when the
 * hips' lowest point or the legs aren't tracked.
 */
export function legDrive(sig: ShotSignals, ev: ShotEvents): LegDrive {
  const none: LegDrive = { scale: null, at: () => null };
  const w = dipWindow(sig, ev);
  if (!w) return none;
  const { r, signal } = legSignal(sig, w[0], w[1]);
  const lowAt = shotDip(sig, r, w);
  if (lowAt === null) return none;
  const low = r[lowAt]!;
  const end = ev.armExtended ?? w[1];
  const topAt = extremeIn(r, lowAt, end + samples(sig, 0.17), "max");
  const preAt = extremeIn(r, w[0] - samples(sig, 0.33), lowAt, "max");
  const top = topAt === null ? null : r[topAt]!;
  const pre = preAt === null ? null : r[preAt]!;
  return {
    scale:
      top !== null && top > low
        ? {
            signal,
            low,
            top,
            pre: pre !== null && pre > low ? pre : low,
          }
        : null,
    at: (x) => {
      if (x === null) return null;
      const v = valueAt(r, x);
      if (v === null) return null;
      if (x >= lowAt)
        return top !== null && top > low
          ? (100 * (v - low)) / (top - low)
          : null;
      return pre !== null && pre > low ? (-100 * (v - low)) / (pre - low) : 0;
    },
  };
}

/** Leg drive at a sample index (`legDrive(sig, ev).at`). */
export function legDriveAt(
  sig: ShotSignals,
  ev: ShotEvents,
): (x: number | null) => number | null {
  return legDrive(sig, ev).at;
}

/**
 * The ball arriving at set point (sample index; see the file comment):
 * between the ball starting up and the set point keyframe; the set point
 * itself when the ball never slows before it.
 */
export function ballArrival(sig: ShotSignals, ev: ShotEvents): number | null {
  const sp = ev.setPoint;
  if (sp === null) return null;
  // From the ball's lowest point (the rise start on screen can come late
  // when the body rises with the ball); without either, the second before
  // the set point.
  const from = Math.min(
    ev.ballLowest ?? Infinity,
    ev.ballRiseStart ?? Infinity,
    sp - 1,
  );
  if (!Number.isFinite(from)) return sp;
  if (from >= sp) return sp;
  // Wrist height above the head (up +), per sample, averaged over ±2
  // samples: the speed of a fast wrist is noisy, and a sharp peak would put
  // the half-speed point too early.
  const h = mean5(
    sig.pos.wrist.y.map((w, i) => {
      const hd = sig.pos.head.y[i];
      return w === null || hd === null || hd === undefined ? null : hd - w;
    }),
  );
  const v = (i: number) => {
    const a = h[i - 1],
      b = h[i + 1];
    return a === null || a === undefined || b === null || b === undefined
      ? null
      : (b - a) / 2;
  };
  const a = Math.max(1, Math.floor(from));
  const b = Math.min(h.length - 2, Math.round(sp));
  let ip = -1;
  let pk = 0;
  for (let i = a; i <= b; i++) {
    const x = v(i);
    if (x !== null && x > pk) {
      pk = x;
      ip = i;
    }
  }
  if (ip < 0) return sp;
  const limit = SLOWDOWN_FRACTION * pk;
  let prev = pk;
  for (let i = ip + 1; i <= b; i++) {
    const x = v(i);
    if (x === null) continue;
    if (x < limit) {
      const at = i - 1 + (prev - limit) / (prev - x);
      return Math.min(at, sp);
    }
    prev = x;
  }
  return sp;
}
