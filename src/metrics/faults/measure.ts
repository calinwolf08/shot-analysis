/**
 * Fault measures (docs/feedback-v2-plan.md, Form changes): how much of each
 * fault a shot shows. Pass / fail against coach-set thresholds comes later
 * (Phase 3); these are the raw amounts, measured from the same smoothed
 * signals and events as the keyframe checks.
 *
 * - Shoulder shrug (Load): how much the gap between the head (near ear) and
 *   the shoulders shrinks from Setup to Load, in torso lengths (+ = shoulders
 *   up toward the ears).
 * - Elbow hitch (Rise → Set point): the biggest open-then-re-bend of the
 *   shooting elbow on the way up to set point, in degrees (0 = the elbow only
 *   folds until set point).
 * - Head drift (Load → Release): how far the head moves toward the facing
 *   direction relative to the shoulders, in torso lengths (+ = forward).
 */
import type { Keyframe } from "../keyframes/catalog";
import { valueAt, type ShotEvents } from "../v3/events";
import type { ShotSignals } from "../v3/signals";

export const FAULTS = ["shoulder_shrug", "elbow_hitch", "head_drift"] as const;
export type FaultId = (typeof FAULTS)[number];

export interface FaultMeasure {
  readonly id: FaultId;
  /** null: not measurable (a keyframe or a joint missing). */
  readonly value: number | null;
  readonly unit: "torso" | "deg";
  /** Sample indexes the amount is read between. */
  readonly from: number | null;
  readonly to: number | null;
}

export function faultMeasures(
  sig: ShotSignals,
  ev: ShotEvents,
  kf: Readonly<Record<Keyframe, number | null>>,
): Record<FaultId, FaultMeasure> {
  const torso = sig.segments.torso;
  const P = sig.pos;
  const y = (j: keyof typeof P, x: number) => valueAt(P[j].y, x);
  const xx = (j: keyof typeof P, x: number) => valueAt(P[j].x, x);

  // Shoulder shrug: head-to-shoulders gap, Setup vs Load.
  const gap = (x: number | null) => {
    if (x === null) return null;
    const h = y("head", x);
    const s = y("shoulderCentre", x);
    return h === null || s === null ? null : s - h;
  };
  const g0 = gap(kf.setup);
  const g1 = gap(kf.load);
  const shrug = g0 === null || g1 === null || !torso ? null : (g0 - g1) / torso;

  // Elbow hitch: largest bump (rise then fall) of the elbow angle between
  // the ball's lowest point and set point.
  let hitch: number | null = null;
  const a = ev.ballLowest ?? ev.ballRiseStart ?? kf.load;
  const b = ev.setPoint;
  if (a !== null && b !== null && b > a) {
    const s = sig.elbowAngle;
    const lo = Math.ceil(a);
    const hi = Math.floor(b);
    hitch = 0;
    for (let t = lo; t <= hi; t++) {
      const v = s[t];
      if (v === null || v === undefined) continue;
      let before = Infinity;
      for (let i = lo; i <= t; i++) {
        const w = s[i];
        if (w !== null && w !== undefined) before = Math.min(before, w);
      }
      let after = Infinity;
      for (let i = t; i <= hi; i++) {
        const w = s[i];
        if (w !== null && w !== undefined) after = Math.min(after, w);
      }
      hitch = Math.max(hitch, Math.min(v - before, v - after));
    }
  }

  // Head drift: head minus shoulders, toward facing, Load → Release. Against
  // the hips every shot reads the head moving back (the hips come forward as
  // the body un-hinges from the load); against the ground a panning camera
  // moves it. A lean of the whole body is the No lean back standard.
  const rel = (x: number | null) => {
    if (x === null) return null;
    const h = xx("head", x);
    const c = xx("shoulderCentre", x);
    return h === null || c === null ? null : sig.facing * (h - c);
  };
  const r0 = rel(kf.load);
  const r1 = rel(kf.release);
  const drift = r0 === null || r1 === null || !torso ? null : (r1 - r0) / torso;

  return {
    shoulder_shrug: {
      id: "shoulder_shrug",
      value: shrug,
      unit: "torso",
      from: kf.setup,
      to: kf.load,
    },
    elbow_hitch: {
      id: "elbow_hitch",
      value: hitch,
      unit: "deg",
      from: a,
      to: b,
    },
    head_drift: {
      id: "head_drift",
      value: drift,
      unit: "torso",
      from: kf.load,
      to: kf.release,
    },
  };
}
