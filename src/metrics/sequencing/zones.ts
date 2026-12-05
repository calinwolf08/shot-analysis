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

/**
 * The zone's unit: "ms" (the hand − leg offset in ms) or "pct" (the same
 * offset as a % of the shot's duration, `SequencingCheck.offsetPct`).
 */
export type ZoneUnit = "ms" | "pct";

export interface SequencingZone {
  /** Hand − leg offset range (in `unit`) that scores 0. */
  readonly passMin: number;
  readonly passMax: number;
  /** Offset (in `unit`) per score point outside the zone. */
  readonly ramp: number;
  readonly unit: ZoneUnit;
  readonly order: ZoneOrder;
  readonly scored: boolean;
}

/** Score at or above which a check is red (the form rule: 4+). */
export const RED_SCORE = 4;

export interface SequencingScore {
  readonly id: SequencingCheckId;
  /** 0 inside the zone, +1 per ramp outside (unrounded); null: not measured. */
  readonly score: number | null;
  /** Out of sequence: reversed order and outside the zone (always red). */
  readonly outOfSequence: boolean;
  readonly scored: boolean;
}

const reversed = (ideal: ZoneOrder, got: SequencingOrder): boolean =>
  (ideal === "before" && got === "after") ||
  (ideal === "after" && got === "before");

/** The check's offset in the zone's unit (null: not measured). */
export function zoneValue(
  check: Pick<SequencingCheck, "offsetMs" | "offsetPct">,
  zone: Pick<SequencingZone, "unit">,
): number | null {
  return zone.unit === "pct" ? check.offsetPct : check.offsetMs;
}

export function scoreSequencingCheck(
  check: SequencingCheck,
  zone: SequencingZone,
): SequencingScore {
  const base = { id: check.id, scored: zone.scored };
  const v = zoneValue(check, zone);
  if (v === null || check.order === null)
    return { ...base, score: null, outOfSequence: false };
  const out =
    v < zone.passMin
      ? (zone.passMin - v) / zone.ramp
      : v > zone.passMax
        ? (v - zone.passMax) / zone.ramp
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
    if (!(z.passMin < z.passMax) || !(z.ramp > 0) ||
      (z.unit !== "ms" && z.unit !== "pct"))
      throw new Error(`${d.id}: bad zone`);
  }
  for (const id of Object.keys(zones))
    if (!(id in SEQUENCING_DEFS)) throw new Error(`unknown check ${id}`);
}
