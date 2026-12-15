/**
 * Ball keeps moving (D39): how long the ball waits between reaching set
 * point (internal arrival) and the release starting (internal setPoint),
 * counted as the time the wrist (the ball's stand-in) rises slower than
 * BALL_MOVING_SPEED. In an efficient shot the legs keep the ball moving into
 * the push; a ball that stalls at set point has to be restarted by the arms.
 *
 * Speeds are in the player's own torso lengths a second, so distance to the
 * camera and body size don't matter; times in milliseconds, so the frame
 * rate doesn't.
 *
 * Pure.
 */

import { frameAt, timeAt, valueAt } from "../v3/events";
import type { ShotSignals } from "../v3/signals";

/** Rising slower than this (torso lengths a second) counts as waiting. */
export const BALL_MOVING_SPEED = 5;

/**
 * D42: what the legs are doing while the ball waits, from the leg drive (0 =
 * hips lowest, 100 = highest). Below LEGS_RISING the legs haven't started up
 * ("legs down": the ball is set too early, scored at Set point as
 * `ball_early`); from there to LEGS_STRAIGHT they're rising (the wait counts
 * RISING_WEIGHT); past it they're straight (the wait counts fully).
 */
export const LEGS_RISING = 15;
export const LEGS_STRAIGHT = 90;
export const RISING_WEIGHT = 0.5;
/** The first ms of a wait are free: the ball turning over at the top. */
export const TURNAROUND_MS = 35;

export type LegsState = "down" | "rising" | "straight";

export const legsState = (drive: number): LegsState =>
  drive < LEGS_RISING ? "down" : drive < LEGS_STRAIGHT ? "rising" : "straight";

/** The ball's wait at set point split by what the legs were doing (ms). */
export interface BallWait {
  readonly down: number;
  readonly rising: number;
  readonly straight: number;
  /**
   * The Release check's value: rising × RISING_WEIGHT + straight, after the
   * first TURNAROUND_MS of the wait (whatever the legs did). The "down" part
   * is scored at Set point instead (`ball_early`).
   */
  readonly scored: number;
}

/** The ball's upward speed through the shot, for drawing (schema 18+). */
export interface BallRise {
  /** Fractional SOURCE frames, one per sample. */
  readonly frames: readonly number[];
  /** Seconds at each frame (from the first). */
  readonly times: readonly number[];
  /** Upward speed at each frame, torso lengths a second (null: not tracked). */
  readonly speeds: readonly (number | null)[];
  /** The speed below which the ball counts as waiting. */
  readonly moving: number;
}

/** The wrist's upward speed at sample x (torso lengths a second). */
export function ballRiseSpeed(sig: ShotSignals, x: number): number | null {
  const torso = sig.segments.torso;
  if (torso === null || torso <= 0) return null;
  const n = sig.pos.wrist.y.length;
  const a = Math.max(0, x - 1);
  const b = Math.min(n - 1, x + 1);
  if (b <= a) return null;
  const ya = valueAt(sig.pos.wrist.y, a);
  const yb = valueAt(sig.pos.wrist.y, b);
  const dt = timeAt(sig, b) - timeAt(sig, a);
  if (ya === null || yb === null || dt <= 0) return null;
  // Screen y grows downward: rising is ya > yb.
  return (ya - yb) / dt / torso;
}

/**
 * Milliseconds the ball rises slower than BALL_MOVING_SPEED between samples
 * `from` (set point) and `to` (the release starting). 0 when the ball goes
 * straight through (from = to). Null when the wrist isn't tracked.
 */
export function ballWaitMs(
  sig: ShotSignals,
  from: number,
  to: number,
): number | null {
  if (to <= from) return 0;
  const STEP = 0.25;
  let slow = 0;
  let seen = 0;
  for (let x = from; x < to; x += STEP) {
    const end = Math.min(to, x + STEP);
    const v = ballRiseSpeed(sig, (x + end) / 2);
    if (v === null) continue;
    seen++;
    if (v < BALL_MOVING_SPEED) slow += timeAt(sig, end) - timeAt(sig, x);
  }
  return seen === 0 ? null : slow * 1000;
}

/**
 * The wait between samples `from` (set point) and `to` (the release
 * starting), split by the legs (`drive(x)`: the leg drive at sample x).
 * Null when the wrist isn't tracked.
 */
export function ballWaitSplit(
  sig: ShotSignals,
  from: number,
  to: number,
  drive: (x: number) => number | null,
): BallWait | null {
  if (to <= from) return { down: 0, rising: 0, straight: 0, scored: 0 };
  const STEP = 0.25;
  const out = { down: 0, rising: 0, straight: 0 };
  let scored = 0;
  let waited = 0;
  let seen = 0;
  for (let x = from; x < to; x += STEP) {
    const end = Math.min(to, x + STEP);
    const mid = (x + end) / 2;
    const v = ballRiseSpeed(sig, mid);
    if (v === null) continue;
    seen++;
    if (v >= BALL_MOVING_SPEED) continue;
    const d = drive(mid);
    if (d === null) continue;
    const ms = (timeAt(sig, end) - timeAt(sig, x)) * 1000;
    const st = legsState(d);
    out[st] += ms;
    // The turnover allowance comes off the start of the wait.
    const free = Math.min(ms, Math.max(0, TURNAROUND_MS - waited));
    waited += ms;
    if (st === "rising") scored += (ms - free) * RISING_WEIGHT;
    else if (st === "straight") scored += ms - free;
  }
  return seen === 0 ? null : { ...out, scored };
}

/** The ball's upward speed per sample between two samples (for drawing). */
export function ballRise(
  sig: ShotSignals,
  from: number | null,
  to: number | null,
): BallRise | null {
  if (from === null || to === null || to <= from) return null;
  const frames: number[] = [];
  const times: number[] = [];
  const speeds: (number | null)[] = [];
  const x0 = Math.floor(from);
  const t0 = timeAt(sig, x0);
  for (let x = x0; x <= Math.ceil(to); x++) {
    frames.push(Math.round(frameAt(sig, x) * 100) / 100);
    times.push(Math.round((timeAt(sig, x) - t0) * 1000) / 1000);
    const v = ballRiseSpeed(sig, x);
    speeds.push(v === null ? null : Math.round(v * 100) / 100);
  }
  return { frames, times, speeds, moving: BALL_MOVING_SPEED };
}
