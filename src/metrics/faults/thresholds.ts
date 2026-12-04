/**
 * Fault thresholds (coach-set, reference-data/coach-targets.json): a fault
 * fails when its amount falls outside the pass range. Failing faults count
 * as red in the Form score (Phase 3).
 *
 * Pure.
 */
import { FAULTS, type FaultId, type FaultMeasure } from "./measure";

export interface FaultThreshold {
  /** The amount passes inside passMin..passMax (one-sided: a far bound). */
  readonly passMin: number;
  readonly passMax: number;
}

/** true = the fault shows; false = it doesn't; null = not measurable. */
export function faultFails(m: FaultMeasure, t: FaultThreshold): boolean | null {
  if (m.value === null || !Number.isFinite(m.value)) return null;
  return m.value < t.passMin || m.value > t.passMax;
}

/** Throws unless every fault has a valid threshold and nothing else does. */
export function checkFaultThresholds(
  t: Readonly<Record<string, FaultThreshold>>,
): void {
  for (const id of FAULTS) {
    const x = t[id];
    if (!x) throw new Error(`no threshold for fault ${id}`);
    if (!(x.passMin < x.passMax)) throw new Error(`${id}: bad threshold`);
  }
  for (const id of Object.keys(t))
    if (!(FAULTS as readonly string[]).includes(id))
      throw new Error(`unknown fault ${id}`);
}

export type FaultThresholds = Readonly<Record<FaultId, FaultThreshold>>;
