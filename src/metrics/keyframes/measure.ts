/**
 * Keyframe checks: where each body part is at six moments of the shot.
 *
 * Keyframes come from the v3 shot events (sub-frame, on smoothed signals),
 * plus two of their own:
 *
 *   setup    = ballDropStart — the moment before the ball starts dropping
 *   load     = ballRiseStart — the moment before the wrists/ball start rising
 *   rise     = riseMoment    — the wrist passes chest height on the way up
 *   arrival  = ballArrival   — the ball slows down at set point (the review
 *                              shows it only when the hold fails)
 *   setPoint = setPoint      — last moment before the release (elbow starts extending)
 *   release  = armExtended   — the arm finishes extending
 *
 * Values are absolute positions (no deltas between keyframes), on the same
 * aspect-correct signals and body-length units as v3:
 *  - angles in degrees (joint angles: smaller = more bent);
 *  - heights + = higher, in torso lengths;
 *  - horizontal offsets + = toward the direction the player faces;
 *  - back lean + = leaning forward.
 * Anything that can't be measured is `reliable: false`, never guessed.
 *
 * Pure.
 */
import {
  faultMeasures,
  type FaultId,
  type FaultMeasure,
} from "../faults/measure";
import {
  detectEvents,
  frameAt,
  reachFraction,
  sampleAt,
  timeAt,
  valueAt,
  type EventId,
  type ShotEvents,
} from "../v3/events";
import {
  angleAt,
  computeSignals,
  type PosJoint,
  type Series,
  type ShotSignals,
  type SignalFrame,
  type SegmentLengths,
  type Side,
} from "../v3/signals";
import { overrideEvents } from "../v3/metrics";
import { sequencingFromSignals, type ShotSequencing } from "../sequencing/core";
import {
  ballArrival,
  legDrive,
  type LegDriveScale,
} from "../sequencing/leg-drive";
import {
  ballRise,
  ballWaitSplit,
  type BallRise,
  type BallWait,
} from "./ball-wait";
import { checkSideOnView, viewWindow, type SideOnView } from "../view/side-on";
import {
  CHECK_DEFS,
  KEYFRAMES,
  checkKey,
  type CheckId,
  type CheckUnit,
  type Keyframe,
} from "./catalog";

/**
 * Bumped when a check's definition (or what's stored with it) changes, so
 * stored shots are recomputed. 2: body lengths, x scale and centre-line flag
 * stored for drawing the target zones. 3: every check measured from the
 * smoothed joint positions at the keyframe, which are stored (`points`) so
 * the review draws exactly what was measured. 4: set point / release found
 * past a hitch on the way up (a deep re-bend of the elbow), not at it.
 * 5: measured on an even time grid (dropped frames / sampling phase no longer
 * move the keyframes); Rise from the hand's height, Load past one-sample
 * stalls. 6: Ball path (push vs pull) at Rise. 7 (feedback v2): sequencing
 * and the camera view check stored with the checks; Load depth in, wrist
 * hinge out; knee events past a wobble at the bottom of the dip.
 * 8: Load depth read at the deepest knee bend, not at Load. 9: fault
 * amounts stored (head drift against the shoulders). 10: set point timing
 * from the wrist's height above the shoulder (not the screen), with its
 * offset also stored as a % of the shot (`offsetPct`). 11: the hold at set
 * point as a % of the shot (deepest knee bend → arm extended), not seconds.
 * 12: one Form page (docs/sequencing-redesign-confirmation.md): an Arrival
 * keyframe (the ball slowing down at set point), Rise where the wrist passes
 * chest height, the hold from Arrival, leg drive (hips lowest → highest) at
 * Setup / Load / Arrival / Set point, and % of the shot from the hips' lowest
 * point. 13 (D33): the hold measured at Arrival, as a % of Load → Release
 * (shown as Rise → Finish); Setup falls back to the knees starting to bend.
 * 14 (D34): no knee bend at Set point; hips over knees at Load not measured
 * while the knees are straighter than HIPS_OVER_KNEES_MAX_KNEE. 15 (D35):
 * the same at every keyframe. 16 (D37): elbow height / forward against the
 * shoulder, hand forward (head; shoulder at Finish) and hand height above
 * the shoulder at Finish. 17 (D38): the elbow as the upper arm's angle
 * (`elbow_lift`); the hand checks in the player's own arm lengths
 * (`lengths.arm`); hips over knees measured whatever the knee bend.
 * 18 (D39): ball keeps moving (`ball_wait`, ms the ball rises slowly from
 * set point to the release starting) and the ball's rise speed (`ballRise`).
 * 19 (D42): the wait split by the legs (`ballWait`): legs down → Set point
 * `ball_early`; rising counts half, straight fully, at Release `ball_wait`.
 */
export const KEYFRAME_SCHEMA_VERSION = 19 as const;

/** Joints a keyframe's checks are measured from (stored per keyframe). */
export const KEYFRAME_JOINTS = [
  "wrist",
  "elbow",
  "shoulder",
  "index",
  "hip",
  "knee",
  "ankle",
  "head",
  "hipCentre",
  "shoulderCentre",
] as const satisfies readonly PosJoint[];
export type KeyframeJoint = (typeof KEYFRAME_JOINTS)[number];

/** A joint at a keyframe: x times `xScale`, y in frame heights; null = not tracked. */
export type KeyframePoints = Readonly<
  Record<KeyframeJoint, { readonly x: number; readonly y: number } | null>
>;

/**
 * Rise (and ball path, read there) is where the wrist passes this height on
 * the way up, as a share of the hip → shoulder height (0.5 = chest).
 */
export const RISE_HEIGHT = 0.5;
/** @deprecated The same height; ball path is read at Rise. */
export const BALL_PATH_HEIGHT = RISE_HEIGHT;

export interface KeyframeCheck {
  readonly keyframe: Keyframe;
  readonly check: CheckId;
  readonly unit: CheckUnit;
  readonly value: number;
  readonly reliable: boolean;
  /** Source frame the check was measured at (rounded; null = keyframe missing). */
  readonly frame: number | null;
  /** Why it wasn't measured. */
  readonly note?: string;
}

export interface ShotKeyframes {
  readonly schemaVersion: typeof KEYFRAME_SCHEMA_VERSION;
  /** Keyframes as fractional SOURCE frames (null = not detected). */
  readonly keyframes: Readonly<Record<Keyframe, number | null>>;
  /** Checks by id (`<keyframe>.<check>`). */
  readonly checks: Readonly<Record<string, KeyframeCheck>>;
  readonly facing: 1 | -1;
  readonly nearSide: Side;
  readonly shootingSide: Side;
  /**
   * How the checks were measured, so a drawing of their target zones uses
   * the same space: x was multiplied by `xScale` (frame aspect, corrected for
   * camera angle on reference footage), y is frame-height units; body lengths
   * (median over the shot) in those units; `centreLine` = hips / shoulders
   * were measured at their midpoints (else the near side).
   */
  readonly xScale: number;
  readonly lengths: Readonly<{
    torso: number | null;
    thigh: number | null;
    /** Hip → knee → ankle length at Load (Load depth's 1.0: straight legs). */
    leg?: number | null;
    /** Shoulder → elbow → wrist (median upper arm + forearm), D38. */
    arm?: number | null;
  }>;
  readonly centreLine: boolean;
  /** The smoothed joints each keyframe's checks were measured from. */
  readonly points: Readonly<Record<Keyframe, KeyframePoints | null>>;
  /** Hand vs leg events and the style (schema 7+). */
  readonly sequencing?: ShotSequencing;
  /**
   * The legs' scale behind the leg drive checks (schema 12+; null: not
   * measured), for drawing where the hips should be.
   */
  readonly legDrive?: LegDriveScale | null;
  /**
   * The ball's (wrist's) upward speed from Load to Finish (schema 18+; null:
   * not measured), for drawing the wait at set point.
   */
  readonly ballRise?: BallRise | null;
  /**
   * The ball's wait at set point split by what the legs were doing (schema
   * 19+; null: not measured), for the wait bar.
   */
  readonly ballWait?: BallWait | null;
  /**
   * Fault amounts (schema 9+), `from` / `to` as fractional SOURCE frames
   * (pass / fail against the targets' fault thresholds).
   */
  readonly faults?: Readonly<Record<FaultId, FaultMeasure>>;
  /** The camera view check (schema 7+; computeShotKeyframes only). */
  readonly view?: SideOnView;
}

export interface KeyframeOptions {
  aspect: number;
  shootingHand: Side;
  nearSide?: Side;
  /** Degrees off side-on, for reference (pro) footage only. */
  cameraAngle?: number;
  /** Event frames (source indexes) that replace detection (labels). */
  events?: Partial<Record<EventId, number>>;
  /** True limb lengths ÷ torso (pro calibration). */
  segmentLengths?: SegmentLengths;
}

/**
 * The frames on an even time grid (the median frame spacing), landmarks
 * interpolated between neighbouring frames. Smoothing and onset detection
 * work per sample, so without this a dropped frame (recordings drop ~1 in
 * 15) or a different sampling phase of the same motion moves the keyframes —
 * by up to ~150 ms on a real clip. On the grid, the same motion gives the
 * same keyframes however it was sampled. `frameIndex` is interpolated too,
 * so keyframes still come back as (fractional) source frames.
 */
export function resampleUniform(frames: readonly SignalFrame[]): SignalFrame[] {
  if (frames.length < 3) return [...frames];
  const ts = frames.map((f) => f.timestamp);
  const d: number[] = [];
  for (let i = 1; i < ts.length; i++) {
    const x = ts[i]! - ts[i - 1]!;
    if (x > 0) d.push(x);
  }
  if (d.length === 0) return [...frames];
  const dt = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)]!;
  const t0 = ts[0]!;
  const tN = ts.at(-1)!;
  const n = Math.floor((tN - t0) / dt + 1e-9) + 1;
  const out: SignalFrame[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const t = t0 + k * dt;
    while (i < ts.length - 2 && ts[i + 1]! <= t) i++;
    const a = frames[i]!;
    const b = frames[i + 1]!;
    const span = ts[i + 1]! - ts[i]!;
    const u = span > 0 ? Math.max(0, Math.min(1, (t - ts[i]!) / span)) : 0;
    const la = a.landmarks;
    const lb = b.landmarks;
    const landmarks =
      la && lb && la.length === lb.length
        ? la.map((p, j) => {
            const q = lb[j]!;
            return {
              x: p.x + u * (q.x - p.x),
              y: p.y + u * (q.y - p.y),
              visibility: p.visibility + u * (q.visibility - p.visibility),
            };
          })
        : u < 0.5
          ? la
          : lb;
    out.push({
      frameIndex: a.frameIndex + u * (b.frameIndex - a.frameIndex),
      timestamp: t,
      landmarks,
    });
  }
  return out;
}

export function computeShotKeyframes(
  frames: readonly SignalFrame[],
  opts: KeyframeOptions,
): ShotKeyframes {
  const sig = computeSignals(resampleUniform(frames), opts);
  const detected = detectEvents(sig);
  const ev = opts.events
    ? overrideEvents(sig, detected, opts.events)
    : detected;
  const k = keyframesFromSignals(sig, ev);
  return {
    ...k,
    view: checkSideOnView(viewWindow(frames, k.keyframes.setPoint), opts),
  };
}

/**
 * Ball path (push vs pull) and where it's read: how far the wrist is in front
 * of the torso line (hip centre → shoulder centre, at the wrist's height) when
 * it first passes RISE_HEIGHT between ball low and set point, in torso
 * lengths. A push keeps the hands close as they climb; a pull takes the ball
 * out in front and brings it back in. Horizontal offsets in the shooter's own
 * plane barely change with the camera angle (5–36° in the pro study).
 */
export function ballPathAt(
  sig: ShotSignals,
  ev: ShotEvents,
): { value: number; at: number } | null {
  const from = ev.ballLowest ?? ev.ballRiseStart;
  const to = ev.setPoint;
  const torso = sig.segments.torso;
  if (from === null || to === null || to <= from) return null;
  if (torso === null || torso <= 0) return null;
  const P = sig.pos;
  const joint = (j: PosJoint, x: number) => {
    const px = valueAt(P[j].x, x);
    const py = valueAt(P[j].y, x);
    return px === null || py === null ? null : { x: px, y: py };
  };
  let prev: { h: number; d: number; i: number } | null = null;
  for (let i = Math.ceil(from); i <= Math.floor(to); i++) {
    const w = joint("wrist", i);
    const hc = joint("hipCentre", i);
    const sc = joint("shoulderCentre", i);
    if (!w || !hc || !sc || sc.y >= hc.y) continue;
    const h = (hc.y - w.y) / (hc.y - sc.y);
    const line = hc.x + h * (sc.x - hc.x);
    const d = (sig.facing * (w.x - line)) / torso;
    // Already at chest height when the rise starts: read it there.
    if (prev === null && h >= RISE_HEIGHT) return { value: d, at: i };
    if (prev !== null && prev.h < RISE_HEIGHT && h >= RISE_HEIGHT) {
      const u = (RISE_HEIGHT - prev.h) / (h - prev.h);
      return {
        value: prev.d + u * (d - prev.d),
        at: prev.i + u * (i - prev.i),
      };
    }
    prev = { h, d, i };
  }
  return null;
}

/**
 * Rise: the wrist passing chest height on the way up (where ball path is
 * read). Without a torso line, halfway up the hand's climb on screen.
 */
export function riseMoment(sig: ShotSignals, ev: ShotEvents): number | null {
  const sp = ev.setPoint;
  if (sp === null) return null;
  const bp = ballPathAt(sig, ev);
  if (bp) return Math.min(bp.at, sp);
  const from = ev.ballLowest ?? ev.ballRiseStart;
  if (from === null || from >= sp) return sp;
  return reachFraction(sig.wristY, from, sp, RISE_HEIGHT) ?? sp;
}

/** The six keyframes as fractional SAMPLE indexes. */
export function keyframeSamples(
  sig: ShotSignals,
  ev: ShotEvents,
): Record<Keyframe, number | null> {
  const ordered = (a: number | null, b: number | null) =>
    a !== null && b !== null && a > b ? null : a;
  const release = ev.armExtended;
  const setPoint = ev.setPoint;
  const arrival = ballArrival(sig, ev);
  const r = riseMoment(sig, ev);
  // The ball can slow down below the chest (set low): Rise is then Arrival.
  const rise = r !== null && arrival !== null ? Math.min(r, arrival) : r;
  // Load: the ball's rise start; when that's read after Rise (a slow first
  // lift), the ball's lowest point instead.
  const bound = rise ?? arrival ?? setPoint;
  const load =
    ordered(ev.ballRiseStart, bound) ?? ordered(ev.ballLowest ?? null, bound);
  // Setup (shown as "Load"): the ball starting to drop; when that isn't on
  // camera, the knees starting to bend, else the sample before the rise.
  const before = (a: number | null) =>
    a !== null && load !== null && a < load ? a : null;
  const setup =
    before(ev.ballDropStart) ??
    before(ev.kneesStartBending) ??
    (load !== null && load > 0 ? Math.max(0, load - 1) : null);
  return { setup, load, rise, arrival, setPoint, release };
}

export function keyframesFromSignals(
  sig: ShotSignals,
  ev: ShotEvents,
): ShotKeyframes {
  const kf = keyframeSamples(sig, ev);
  const seg = sig.segments;
  // The hand checks' unit (D38): the player's own arm, so long or short arms
  // don't move the hands' zone.
  const arm =
    seg.upperArm !== null && seg.forearm !== null
      ? seg.upperArm + seg.forearm
      : null;
  const P = sig.pos;
  const f = sig.facing;
  const at = (s: Series, x: number) => valueAt(s, x);
  const norm = (v: number | null, len: number | null) =>
    v === null || len === null || len <= 0 ? null : v / len;
  /** Height of a above b (+ = higher). */
  const above = (a: keyof typeof P, b: keyof typeof P, x: number) => {
    const ay = at(P[a].y, x);
    const by = at(P[b].y, x);
    return ay === null || by === null ? null : by - ay;
  };
  /** Horizontal offset a − b toward facing. */
  const fwd = (a: keyof typeof P, b: keyof typeof P, x: number) => {
    const ax = at(P[a].x, x);
    const bx = at(P[b].x, x);
    return ax === null || bx === null ? null : f * (ax - bx);
  };

  /** A smoothed joint at sample x (null when not tracked there). */
  const joint = (j: PosJoint, x: number) => {
    const px = at(P[j].x, x);
    const py = at(P[j].y, x);
    return px === null || py === null ? null : { x: px, y: py };
  };
  /** Angle a-b-c of the smoothed joints at x (degrees). */
  const ang = (a: PosJoint, b: PosJoint, c: PosJoint, x: number) => {
    const A = joint(a, x);
    const B = joint(b, x);
    const C = joint(c, x);
    return A && B && C ? angleAt(A, B, C) : null;
  };

  const bp = ballPathAt(sig, ev);
  const legs = legDrive(sig, ev);
  const drive = legs.at;
  // Set point (arrival) → the release starting (setPoint).
  const wait =
    kf.arrival === null || kf.setPoint === null
      ? null
      : ballWaitSplit(sig, kf.arrival, kf.setPoint, drive);

  /** Hip → knee → ankle length at x: the hip's height with straight legs. */
  const legLength = (x: number) => {
    const h = joint("hip", x);
    const k = joint("knee", x);
    const a = joint("ankle", x);
    return h && k && a
      ? Math.hypot(h.x - k.x, h.y - k.y) + Math.hypot(k.x - a.x, k.y - a.y)
      : null;
  };
  // Load depth is read at the deepest knee bend (the second bottom past a
  // wobble), not at Load: some players start the ball up before they bend.
  const deepest =
    ev.kneesDeepest !== null && kf.load !== null ? ev.kneesDeepest : kf.load;
  const legAtLoad = deepest === null ? null : legLength(deepest);

  const measureAt = (k: Keyframe, c: CheckId, x: number): number | null => {
    switch (c) {
      case "hand_height":
        return k === "setup" || k === "load"
          ? norm(above("wrist", "hipCentre", x), arm)
          : norm(above("wrist", "head", x), arm);
      case "ball_close":
        return norm(fwd("wrist", "hipCentre", x), arm);
      case "ball_path":
        return bp?.value ?? null;
      case "load_depth": {
        // Same-frame ratio, so a player moving toward or away from the
        // camera (changing size) reads the same.
        const d = deepest ?? x;
        const h = above("hip", "ankle", d);
        const leg = legLength(d);
        return h === null || leg === null || leg <= 0 ? null : h / leg;
      }
      case "hold": {
        // Set point (arrival) → the release starting, as a % of Rise →
        // Finish (internal load → release): a slow shot doesn't read as a
        // longer hold, and the ruler is long enough to be stable at 20 fps
        // (D33; the old dip-bottom ruler could be 12 frames).
        const sp = kf.setPoint;
        const from = kf.load;
        const to = kf.release;
        if (sp === null || from === null || to === null) return null;
        const span = timeAt(sig, to) - timeAt(sig, from);
        return span <= 0
          ? null
          : (100 * Math.max(0, timeAt(sig, sp) - timeAt(sig, x))) / span;
      }
      case "leg_drive":
        return drive(x);
      // Reference footage with true limb lengths measures these in 3D.
      case "elbow_bend":
        return sig.segments3d
          ? at(sig.elbowAngle, x)
          : ang("shoulder", "elbow", "wrist", x);
      case "knee_bend":
        return sig.segments3d
          ? at(sig.kneeAngle, x)
          : ang("hip", "knee", "ankle", x);
      case "back": {
        const top = joint("shoulderCentre", x);
        const base = joint("hipCentre", x);
        return top && base
          ? (Math.atan2(f * (top.x - base.x), base.y - top.y) * 180) / Math.PI
          : null;
      }
      case "hips_over_knees":
        return norm(fwd("hip", "knee", x), seg.thigh);
      case "elbow_lift": {
        // The upper arm's angle from hanging straight down (0°) through
        // pointing forward (90°) to straight up (180°); behind the shoulder
        // is negative. An angle, so arm length doesn't matter (D38).
        const up = above("elbow", "shoulder", x);
        const fw = fwd("elbow", "shoulder", x);
        return up === null || fw === null
          ? null
          : (Math.atan2(fw, -up) * 180) / Math.PI;
      }
      case "hand_forward":
        return k === "release"
          ? norm(fwd("wrist", "shoulder", x), arm)
          : norm(fwd("wrist", "head", x), arm);
      case "hand_reach":
        return norm(above("wrist", "shoulder", x), arm);
      case "ball_wait":
        // Set point (arrival) → the release starting (setPoint, read here):
        // legs rising counts half, straight fully (D42).
        return wait?.scored ?? null;
      case "ball_early":
        // The ball waiting at set point before the legs start up (D42).
        return wait?.down ?? null;
    }
  };

  const checks: Record<string, KeyframeCheck> = {};
  for (const k of KEYFRAMES) {
    const x = kf[k];
    for (const def of Object.values(CHECK_DEFS)) {
      if (!def.keyframes.includes(k)) continue;
      const base = { keyframe: k, check: def.id, unit: def.unit };
      if (x === null) {
        checks[checkKey(k, def.id)] = {
          ...base,
          value: NaN,
          reliable: false,
          frame: null,
          note: `${k} keyframe not detected`,
        };
        continue;
      }
      const v = measureAt(k, def.id, x);
      // Ball path is read at Rise (where the wrist passes chest height);
      // Load depth at the deepest knee bend, not at Load.
      const frame = Math.round(
        frameAt(
          sig,
          def.id === "ball_path" && bp
            ? bp.at
            : def.id === "load_depth" && deepest !== null
              ? deepest
              : x,
        ),
      );
      checks[checkKey(k, def.id)] =
        v === null || !Number.isFinite(v)
          ? {
              ...base,
              value: NaN,
              reliable: false,
              frame,
              note: "not measurable",
            }
          : { ...base, value: v, reliable: true, frame };
    }
  }

  return {
    schemaVersion: KEYFRAME_SCHEMA_VERSION,
    keyframes: Object.fromEntries(
      KEYFRAMES.map((k) => [k, kf[k] === null ? null : frameAt(sig, kf[k]!)]),
    ) as Record<Keyframe, number | null>,
    checks,
    facing: sig.facing,
    nearSide: sig.nearSide,
    shootingSide: sig.shootingSide,
    xScale: sig.aspect,
    lengths: { torso: seg.torso, thigh: seg.thigh, leg: legAtLoad, arm },
    sequencing: sequencingFromSignals(sig, ev),
    legDrive: legs.scale,
    ballRise: ballRise(sig, kf.setup ?? kf.load, kf.release),
    ballWait: wait,
    faults: Object.fromEntries(
      Object.values(faultMeasures(sig, ev, kf)).map((f) => [
        f.id,
        {
          ...f,
          from: f.from === null ? null : frameAt(sig, f.from),
          to: f.to === null ? null : frameAt(sig, f.to),
        },
      ]),
    ) as Record<FaultId, FaultMeasure>,
    centreLine: sig.centreLine,
    points: Object.fromEntries(
      KEYFRAMES.map((k) => {
        const x = kf[k];
        if (x === null) return [k, null];
        return [
          k,
          Object.fromEntries(KEYFRAME_JOINTS.map((j) => [j, joint(j, x)])),
        ];
      }),
    ) as Record<Keyframe, KeyframePoints | null>,
  };
}

/** A keyframe's sample index from a stored source frame (for tools). */
export function keyframeSample(sig: ShotSignals, frame: number): number {
  return sampleAt(sig, frame);
}
