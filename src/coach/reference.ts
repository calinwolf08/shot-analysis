/**
 * One reference shot measured as the app measures a user's shot, with what
 * the coach targets are set from (docs/feedback-v2-plan.md, Phase 2): the
 * view check, every keyframe check, sequencing, fault measures, and the
 * frames to screenshot.
 */
import { computeSignals, type SignalFrame } from "../metrics/v3/signals";
import { detectEvents, frameAt, valueAt } from "../metrics/v3/events";
import {
  keyframeSamples,
  keyframesFromSignals,
  resampleUniform,
} from "../metrics/keyframes/measure";
import { checkSideOnView, viewWindow } from "../metrics/view/side-on";
import { faultMeasures, type FaultId } from "../metrics/faults/measure";
import type { ShotSequencing } from "../metrics/sequencing/core";
import type { Keyframe } from "../metrics/keyframes/catalog";

export interface CoachShot {
  readonly id: string;
  readonly source: "pro" | "youth" | "test";
  readonly clip: string;
  readonly shot: number;
  /** Video path, for screenshots (null: none). */
  readonly video: string | null;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly shootingHand: "left" | "right";
  readonly view: {
    readonly accepted: boolean;
    readonly reason: string | null;
    readonly angle: number | null;
  };
  /** Keyframes, source frames. */
  readonly keyframes: Readonly<Record<Keyframe, number | null>>;
  /** Reliable keyframe check values by id. */
  readonly checks: Readonly<Record<string, number>>;
  /** Load depth at the deepest knee bend (the alternative to Load). */
  readonly loadDepthDeepest: number | null;
  readonly kneesDeepestFrame: number | null;
  readonly sequencing: ShotSequencing;
  readonly faults: Readonly<
    Record<
      FaultId,
      { value: number | null; from: number | null; to: number | null }
    >
  >;
}

export interface CoachShotMeta {
  id: string;
  source: CoachShot["source"];
  clip: string;
  shot: number;
  video: string | null;
  fps: number;
  width: number;
  height: number;
  shootingHand: "left" | "right";
}

const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export function measureCoachShot(
  frames: readonly SignalFrame[],
  meta: CoachShotMeta,
): CoachShot {
  const opts = {
    aspect: meta.width / meta.height,
    shootingHand: meta.shootingHand,
  };
  const sig = computeSignals(resampleUniform(frames), opts);
  const ev = detectEvents(sig);
  const k = keyframesFromSignals(sig, ev);
  const view = checkSideOnView(viewWindow(frames, k.keyframes.setPoint), opts);
  const checks: Record<string, number> = {};
  for (const [id, c] of Object.entries(k.checks)) {
    if (c.reliable && Number.isFinite(c.value)) checks[id] = round(c.value);
  }
  // Load depth at the deepest knee bend (same ratio as load.load_depth).
  let loadDepthDeepest: number | null = null;
  const kd = ev.kneesDeepest;
  if (kd !== null) {
    const P = sig.pos;
    const pt = (j: keyof typeof P) => {
      const x = valueAt(P[j].x, kd);
      const y = valueAt(P[j].y, kd);
      return x === null || y === null ? null : { x, y };
    };
    const h = pt("hip");
    const kn = pt("knee");
    const an = pt("ankle");
    if (h && kn && an) {
      const leg =
        Math.hypot(h.x - kn.x, h.y - kn.y) +
        Math.hypot(kn.x - an.x, kn.y - an.y);
      if (leg > 0) loadDepthDeepest = round((an.y - h.y) / leg);
    }
  }
  const fm = faultMeasures(sig, ev, keyframeSamples(sig, ev));
  const fr = (x: number | null) =>
    x === null ? null : round(frameAt(sig, x), 2);
  const faults = Object.fromEntries(
    Object.values(fm).map((f) => [
      f.id,
      {
        value: f.value === null ? null : round(f.value),
        from: fr(f.from),
        to: fr(f.to),
      },
    ]),
  ) as CoachShot["faults"];
  return {
    ...meta,
    view: {
      accepted: view.accepted,
      reason: view.reason,
      angle: view.angle === null ? null : round(view.angle, 1),
    },
    keyframes: Object.fromEntries(
      Object.entries(k.keyframes).map(([kk, v]) => [
        kk,
        v === null ? null : round(v, 2),
      ]),
    ) as Record<Keyframe, number | null>,
    checks,
    loadDepthDeepest,
    kneesDeepestFrame: fr(kd),
    sequencing: k.sequencing!,
    faults,
  };
}
