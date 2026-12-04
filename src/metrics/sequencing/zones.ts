/**
 * Sequencing zones (docs/feedback-v2-plan.md): where each hand event should
 * fall relative to its leg event for a one-motion shot. Coach-set in
 * reference-data/coach-targets.json; Set point and Release are scored, Dip
 * and Rise are style (their zone is shown, never scored).
 *
 * Pure.
 */
import {
  SEQUENCING_DEFS,
  type SequencingCheck,
  type SequencingCheckId,
  type SequencingOrder,
} from "./core";

/** The ideal order of the hand event vs the leg event ("either": no ideal). */
export type ZoneOrder = "before" | "after" | "either";

export interface SequencingZone {
  /** Hand − leg offset range (ms) that scores 0. */
  readonly passMin: number;
  readonly passMax: number;
  /** ms per score point outside the zone. */
  readonly rampMs: number;
  readonly order: ZoneOrder;
  readonly scored: boolean;
}

/** Score at or above which a check is red (the form rule: 4+). */
export const RED_SCORE = 4;

export interface SequencingScore {
  readonly id: SequencingCheckId;
  /** 0 inside the zone, +1 per rampMs outside (unrounded); null: not measured. */
  readonly score: number | null;
  /** Out of sequence: reversed order and outside the zone (always red). */
  readonly outOfSequence: boolean;
  readonly scored: boolean;
}

const reversed = (ideal: ZoneOrder, got: SequencingOrder): boolean =>
  (ideal === "before" && got === "after") ||
  (ideal === "after" && got === "before");

export function scoreSequencingCheck(
  check: SequencingCheck,
  zone: SequencingZone,
): SequencingScore {
  const base = { id: check.id, scored: zone.scored };
  const v = check.offsetMs;
  if (v === null || check.order === null)
    return { ...base, score: null, outOfSequence: false };
  const out =
    v < zone.passMin
      ? (zone.passMin - v) / zone.rampMs
      : v > zone.passMax
        ? (v - zone.passMax) / zone.rampMs
        : 0;
  const outOfSequence = out > 0 && reversed(zone.order, check.order);
  return {
    ...base,
    score: outOfSequence ? Math.max(out, RED_SCORE) : out,
    outOfSequence,
  };
}

/** Throws unless the zones cover every check, scored exactly for the standards. */
export function checkSequencingZones(
  zones: Readonly<Record<string, SequencingZone>>,
): void {
  for (const d of Object.values(SEQUENCING_DEFS)) {
    const z = zones[d.id];
    if (!z) throw new Error(`no sequencing zone for ${d.id}`);
    if (z.scored !== (d.kind === "standard"))
      throw new Error(`${d.id}: scored must be ${d.kind === "standard"}`);
    if (!(z.passMin < z.passMax) || !(z.rampMs > 0))
      throw new Error(`${d.id}: bad zone`);
  }
  for (const id of Object.keys(zones))
    if (!(id in SEQUENCING_DEFS)) throw new Error(`unknown check ${id}`);
}
