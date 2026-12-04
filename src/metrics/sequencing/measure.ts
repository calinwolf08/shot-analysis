/**
 * Sequencing (docs/feedback-v2-plan.md): when each hand event happens
 * relative to its leg event, and the shot's style. Measured on the same even
 * time grid and events as the keyframes, so it's just as stable to dropped
 * frames and sampling phase.
 */
import {
  computeSignals,
  type ShotSignals,
  type SignalFrame,
} from "../v3/signals";
import { detectEvents, frameAt, timeAt, type ShotEvents } from "../v3/events";
import { overrideEvents } from "../v3/metrics";
import {
  resampleUniform,
  setPointReached,
  type KeyframeOptions,
} from "../keyframes/measure";

export const SEQUENCING_CHECKS = [
  "seq.dip",
  "seq.rise",
  "seq.set_point",
  "seq.release",
] as const;
export type SequencingCheckId = (typeof SEQUENCING_CHECKS)[number];

export type HandEvent =
  | "ballDropStart"
  | "ballRiseStart"
  | "setPointReached"
  | "setPoint";
export type LegEvent =
  | "kneesStartBending"
  | "kneesDeepest"
  | "kneesStartStraightening"
  | "kneesStraight";

export interface SequencingCheckDef {
  readonly id: SequencingCheckId;
  readonly name: string;
  readonly hand: HandEvent;
  readonly leg: LegEvent;
  /** Standards are scored; style checks are shown, not scored. */
  readonly kind: "standard" | "style";
}

export const SEQUENCING_DEFS: Readonly<
  Record<SequencingCheckId, SequencingCheckDef>
> = {
  "seq.dip": {
    id: "seq.dip",
    name: "Dip",
    hand: "ballDropStart",
    leg: "kneesStartBending",
    kind: "style",
  },
  "seq.rise": {
    id: "seq.rise",
    name: "Rise",
    hand: "ballRiseStart",
    leg: "kneesDeepest",
    kind: "style",
  },
  "seq.set_point": {
    id: "seq.set_point",
    name: "Set point",
    hand: "setPointReached",
    leg: "kneesStartStraightening",
    kind: "standard",
  },
  "seq.release": {
    id: "seq.release",
    name: "Release",
    hand: "setPoint",
    leg: "kneesStraight",
    kind: "standard",
  },
};

/** Hand event before, after, or together with (within `TOGETHER_MS`) its leg event. */
export type SequencingOrder = "before" | "after" | "together";
export const TOGETHER_MS = 15;

export interface SequencingCheck {
  readonly id: SequencingCheckId;
  /** Source frames (fractional; null = not detected). */
  readonly handFrame: number | null;
  readonly legFrame: number | null;
  /** Hand event time − leg event time (ms, + = hand later); null if either is missing. */
  readonly offsetMs: number | null;
  readonly order: SequencingOrder | null;
}

export type ShotStyle =
  | "one-motion"
  | "two-motion-set-at-bottom"
  | "two-motion-set-and-hold";

/**
 * Style rules (information only: every shot is graded against one-motion).
 * Set and hold: the release starts more than `HOLD_MS` after the legs are
 * straight. Set at the bottom: the ball reaches set point by
 * `BOTTOM_MS` after the knees bottom out, and the release starts no earlier
 * than `DRIVE_MS` before the leg drive.
 */
export const HOLD_MS = 100;
export const BOTTOM_MS = 100;
export const DRIVE_MS = 50;

export interface ShotSequencing {
  readonly checks: Readonly<Record<SequencingCheckId, SequencingCheck>>;
  /** null when the events it needs weren't detected. */
  readonly style: ShotStyle | null;
}

export function computeShotSequencing(
  frames: readonly SignalFrame[],
  opts: KeyframeOptions,
): ShotSequencing {
  const sig = computeSignals(resampleUniform(frames), opts);
  const detected = detectEvents(sig);
  const ev = opts.events
    ? overrideEvents(sig, detected, opts.events)
    : detected;
  return sequencingFromSignals(sig, ev);
}

/** Sequencing from signals and events already computed (sample indexes). */
export function sequencingFromSignals(
  sig: ShotSignals,
  ev: ShotEvents,
): ShotSequencing {
  const sample: Record<HandEvent | LegEvent, number | null> = {
    ballDropStart: ev.ballDropStart,
    ballRiseStart: ev.ballRiseStart,
    setPointReached: setPointReached(sig, ev),
    setPoint: ev.setPoint,
    kneesStartBending: ev.kneesStartBending,
    kneesDeepest: ev.kneesDeepest,
    kneesStartStraightening: ev.kneesStartStraightening,
    kneesStraight: ev.kneesStraight,
  };
  const ms = (x: number | null) => (x === null ? null : timeAt(sig, x) * 1000);
  const gap = (a: number | null, b: number | null) => {
    const ta = ms(a);
    const tb = ms(b);
    return ta === null || tb === null ? null : ta - tb;
  };
  const checks = {} as Record<SequencingCheckId, SequencingCheck>;
  for (const id of SEQUENCING_CHECKS) {
    const d = SEQUENCING_DEFS[id];
    const h = sample[d.hand];
    const l = sample[d.leg];
    const offsetMs = gap(h, l);
    checks[id] = {
      id,
      handFrame: h === null ? null : frameAt(sig, h),
      legFrame: l === null ? null : frameAt(sig, l),
      offsetMs,
      order:
        offsetMs === null
          ? null
          : Math.abs(offsetMs) <= TOGETHER_MS
            ? "together"
            : offsetMs < 0
              ? "before"
              : "after",
    };
  }
  return { checks, style: classifyStyle(sample, gap) };
}

function classifyStyle(
  e: Record<HandEvent | LegEvent, number | null>,
  gap: (a: number | null, b: number | null) => number | null,
): ShotStyle | null {
  const hold = gap(e.setPoint, e.kneesStraight);
  if (hold === null) return null;
  if (hold > HOLD_MS) return "two-motion-set-and-hold";
  const atBottom = gap(e.setPointReached, e.kneesDeepest);
  const withDrive = gap(e.setPoint, e.kneesStartStraightening);
  if (atBottom === null || withDrive === null) return "one-motion";
  return atBottom <= BOTTOM_MS && withDrive >= -DRIVE_MS
    ? "two-motion-set-at-bottom"
    : "one-motion";
}
