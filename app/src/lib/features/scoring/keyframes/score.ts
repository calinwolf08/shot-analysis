/**
 * Per-check scoring (docs/keyframe-review-plan.md): each check at each
 * keyframe on the 0–10+ scale (0 = inside the reference band, +1 per
 * reference spread outside; display rounds up and caps at 10+). The feedback
 * v2 scores (Sequencing and Form /100, `../feedback/score.ts`) are built from
 * these results.
 *
 * Pure.
 */
import {
  CHECK_DEFS,
  parseCheckKey,
  scoreCheck,
  type BodyPart,
  type CheckId,
  type CheckUnit,
  type Keyframe,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";

/** Display cap ("10+"). */
export const SCORE_CAP = 10;

/**
 * Whole-number display score: rounded UP, so anything off target shows at
 * least 1 and only a truly on-target value shows 0 (2.1 → 3). Capped at
 * 10+; the stored score keeps its decimals.
 */
export function wholeScore(score: number): number {
  return Math.max(0, Math.min(SCORE_CAP, Math.ceil(score - 1e-9)));
}

export interface CheckResult {
  /** `<keyframe>.<check>`. */
  readonly id: string;
  readonly keyframe: Keyframe;
  /** Same as `keyframe` (for helpers that order by phase). */
  readonly phase: Keyframe;
  readonly check: CheckId;
  readonly part: BodyPart;
  /** Check name ("Knee bend"). */
  readonly name: string;
  /** Same as `name` (for helpers written against labels). */
  readonly label: string;
  readonly unit: CheckUnit;
  /** Measured value (null = not measured). */
  readonly value: number | null;
  /** Why it wasn't measured. */
  readonly note: string | null;
  readonly scored: boolean;
  /** 0 = on target; +1 per reference spread outside the band; null = n/a. */
  readonly score: number | null;
  readonly direction: "low" | "high" | null;
  /** Distance outside the band, native units (0 inside). */
  readonly magnitude: number;
  readonly passMin: number;
  readonly passMax: number;
  /** "Knees too bent" — null when on target or not measured. */
  readonly phrase: string | null;
  /** Source frame it was measured at (null: keyframe not found). */
  readonly frame: number | null;
}

/** One check's result (also used for disabled checks by tools). */
export function scoreOne(
  id: string,
  shot: Pick<ShotKeyframes, "checks">,
  targets: KeyframeTargets,
): CheckResult | null {
  const key = parseCheckKey(id);
  const target = targets.checks[id];
  if (!key || !target) return null;
  const def = CHECK_DEFS[key.check];
  const m = shot.checks[id];
  const measured = !!m && m.reliable && Number.isFinite(m.value);
  const s = scoreCheck(target, m);
  return {
    id,
    keyframe: key.keyframe,
    phase: key.keyframe,
    check: key.check,
    part: def.part,
    name: def.name,
    label: def.name,
    unit: def.unit,
    value: measured ? m!.value : null,
    note: measured ? null : (m?.note ?? "not measured"),
    scored: s.scored,
    score: s.score,
    direction: s.direction,
    magnitude: s.magnitude,
    passMin: s.passMin,
    passMax: s.passMax,
    phrase: s.direction ? def[s.direction] : null,
    frame: m?.frame ?? null,
  };
}
