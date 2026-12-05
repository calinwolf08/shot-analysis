/**
 * Coach-set targets (docs/feedback-v2-plan.md, Phase 2): the scored form
 * standards get a hand-set band and ramp; every other check is style, shown
 * with its computed band but never scored. Stored as `override`s, so they
 * survive rebuilds. Source of truth: reference-data/coach-targets.json.
 *
 * Pure.
 */
import { checkSequencingZones, type SequencingZone } from "../sequencing/zones";
import {
  checkFaultThresholds,
  type FaultThreshold,
} from "../faults/thresholds";
import { STANDARD_CHECK_KEYS } from "./catalog";
import type { KeyframeTargets } from "./targets";

export interface CoachTarget {
  readonly passMin: number;
  readonly passMax: number;
  readonly rampSd: number;
  readonly reason: string;
  readonly sheet?: string;
  /**
   * Hidden for now: measured and stored, but not scored, spoken or shown
   * (its target stays here for when it's turned back on).
   */
  readonly hidden?: boolean;
}

/**
 * Release hands minimum by set point height: passMin = intercept + slope ×
 * set point hand height, the latter clamped to setPointMin..setPointMax.
 */
export interface ReleaseHandsWindow {
  readonly intercept: number;
  readonly slope: number;
  readonly setPointMin: number;
  readonly setPointMax: number;
  readonly reason?: string;
}

export interface CoachSequencingZone extends SequencingZone {
  readonly reason: string;
  readonly sheet?: string;
}

export interface CoachTargets {
  readonly checks: Readonly<Record<string, CoachTarget>>;
  readonly releaseHands: ReleaseHandsWindow;
  readonly sequencing: Readonly<Record<string, CoachSequencingZone>>;
  readonly faults: Readonly<Record<string, CoachFaultThreshold>>;
}

export interface CoachFaultThreshold extends FaultThreshold {
  readonly reason: string;
  readonly sheet?: string;
}

/** The release hands minimum for a set point hand height (null: unknown). */
export function releaseHandsMin(
  w: ReleaseHandsWindow,
  setPointHands: number | null,
): number {
  const sp = setPointHands ?? 0;
  const c = Math.min(w.setPointMax, Math.max(w.setPointMin, sp));
  return w.intercept + w.slope * c;
}

/**
 * Applies coach targets: standards get their band as a scored override,
 * every other check an unscored one; the release hands window and the
 * sequencing zones and fault thresholds are copied in. Throws if a standard has no target, a
 * target names a check that isn't a standard, or the zones are incomplete.
 */
export function applyCoachTargets<T extends KeyframeTargets>(
  targets: T,
  coach: CoachTargets,
): T & {
  readonly releaseHands: ReleaseHandsWindow;
  readonly sequencing: Readonly<Record<string, SequencingZone>>;
  readonly faults: Readonly<Record<string, FaultThreshold>>;
} {
  checkSequencingZones(coach.sequencing);
  checkFaultThresholds(coach.faults);
  for (const id of STANDARD_CHECK_KEYS) {
    if (!coach.checks[id]) throw new Error(`no coach target for ${id}`);
  }
  for (const id of Object.keys(coach.checks)) {
    if (!STANDARD_CHECK_KEYS.includes(id))
      throw new Error(`coach target for ${id}, which isn't a standard`);
  }
  const checks = Object.fromEntries(
    Object.entries(targets.checks).map(([id, t]) => {
      const c = coach.checks[id];
      return [
        id,
        {
          ...t,
          override: c
            ? {
                passMin: c.passMin,
                passMax: c.passMax,
                rampSd: c.rampSd,
                scored: !c.hidden,
              }
            : { scored: false },
        },
      ];
    }),
  );
  const { reason: _r, ...releaseHands } = coach.releaseHands;
  void _r;
  const sequencing = Object.fromEntries(
    Object.entries(coach.sequencing).map(([id, z]) => [
      id,
      {
        passMin: z.passMin,
        passMax: z.passMax,
        ramp: z.ramp,
        unit: z.unit,
        order: z.order,
        scored: z.scored,
      },
    ]),
  );
  const faults = Object.fromEntries(
    Object.entries(coach.faults).map(([id, t]) => [
      id,
      { passMin: t.passMin, passMax: t.passMax },
    ]),
  );
  return { ...targets, checks, releaseHands, sequencing, faults };
}
