/**
 * Feedback v2 shot score (docs/feedback-v2-plan.md, Scores): one shot's
 * Sequencing and Form against the coach-set targets.
 *
 * - Sequencing: the four hand-vs-leg checks. Set point and Release are
 *   standards (scored against their zone; out of sequence = red); Dip and Rise
 *   are style (shown with their zone, never scored).
 * - Form: the 8 standards (Release hands against a window that depends on
 *   the set point height), the style checks as plain values, and the faults
 *   (pass / fail).
 * - Scores /100: each item 10 − min(shown score, 10); a tab = mean × 10, one
 *   decimal. Form counts its measured standards plus its FAILING faults (as
 *   red, 4). Unmeasured items are left out; no measured item → null.
 *   Every item counts, whatever the player's feedback focus: the focus only
 *   chooses what is spoken and highlighted.
 *
 * Pure.
 */
import {
  STANDARD_CHECK_KEYS,
  ALL_CHECK_KEYS,
  FAULTS,
  RED_SCORE,
  SEQUENCING_CHECKS,
  SEQUENCING_DEFS,
  faultFails,
  releaseHandsMin,
  scoreSequencingCheck,
  zoneValue,
  type FaultId,
  type Keyframe,
  type KeyframeTargets,
  type SequencingCheckId,
  type SequencingOrder,
  type SequencingZone,
  type ShotKeyframes,
  type ShotStyle,
} from "basketball-shot-analysis";
import {
  scoreOne,
  wholeScore,
  SCORE_CAP,
  type CheckResult,
} from "../keyframes/score";

/** Tab colors on the /100 score: green ≥ 80, yellow 60–80, red < 60. */
export const SCORE_GREEN = 80;
export const SCORE_YELLOW = 60;
export type ScoreBand = "green" | "yellow" | "red";
export function scoreBand(score: number | null): ScoreBand | null {
  if (score === null) return null;
  return score >= SCORE_GREEN
    ? "green"
    : score >= SCORE_YELLOW
      ? "yellow"
      : "red";
}

/** Points out of 10 for an item's (unrounded) score: 10 − shown score. */
export function itemPoints(score: number): number {
  return SCORE_CAP - Math.min(wholeScore(score), SCORE_CAP);
}

/** Mean of the items' points × 10, one decimal (null: no item). */
export function tabScore(points: readonly number[]): number | null {
  if (points.length === 0) return null;
  const mean = points.reduce((a, b) => a + b, 0) / points.length;
  return Math.round(mean * 100) / 10;
}

// ---- sequencing ---------------------------------------------------------------

/** Words for each sequencing check: its hand event and its leg event. */
export const SEQUENCING_WORDS: Readonly<
  Record<SequencingCheckId, { hand: string; leg: string }>
> = {
  "seq.dip": { hand: "Hands dip", leg: "knee bend" },
  "seq.rise": { hand: "Hands rise", leg: "deepest knee bend" },
  "seq.set_point": { hand: "Set point", leg: "leg drive" },
  "seq.release": { hand: "Release", leg: "legs straight" },
};

export interface SequencingResult {
  readonly id: SequencingCheckId;
  readonly name: string;
  readonly kind: "standard" | "style";
  /** Hand − leg (ms; + = hand later); null: an event wasn't detected. */
  readonly offsetMs: number | null;
  /** The same offset as a % of the shot's duration; null: not measured. */
  readonly offsetPct: number | null;
  /** The offset in the zone's unit (ms or %); null: not measured / no zone. */
  readonly value: number | null;
  readonly order: SequencingOrder | null;
  readonly zone: SequencingZone | null;
  /** 0 in zone, +1 per ramp outside (unrounded); null: style or unmeasured. */
  readonly score: number | null;
  readonly outOfSequence: boolean;
  /** Outside the zone: the hand event is too early or too late. */
  readonly direction: "early" | "late" | null;
  readonly handFrame: number | null;
  readonly legFrame: number | null;
}

function sequencingResults(
  shot: ShotKeyframes,
  targets: KeyframeTargets,
): SequencingResult[] {
  return SEQUENCING_CHECKS.map((id) => {
    const def = SEQUENCING_DEFS[id];
    const c = shot.sequencing?.checks[id];
    const zone = targets.sequencing?.[id] ?? null;
    const offsetMs = c?.offsetMs ?? null;
    const offsetPct = c?.offsetPct ?? null;
    const value = zone && c ? zoneValue(c, zone) : null;
    const base = {
      id,
      name: def.name,
      kind: def.kind,
      offsetMs,
      offsetPct,
      value,
      order: c?.order ?? null,
      zone,
      handFrame: c?.handFrame ?? null,
      legFrame: c?.legFrame ?? null,
    };
    const direction =
      zone && value !== null
        ? value < zone.passMin
          ? "early"
          : value > zone.passMax
            ? "late"
            : null
        : null;
    if (!c || !zone || !zone.scored)
      return { ...base, score: null, outOfSequence: false, direction };
    const s = scoreSequencingCheck(c, zone);
    return {
      ...base,
      score: s.score,
      outOfSequence: s.outOfSequence,
      direction: s.score !== null && s.score > 0 ? direction : null,
    };
  });
}

// ---- faults -------------------------------------------------------------------

export const FAULT_WORDS: Readonly<
  Record<
    FaultId,
    {
      name: string;
      subject: string;
      keyframe: Keyframe;
      /** What failing reads as: above / below the pass range. */
      high: string;
      low: string;
    }
  >
> = {
  shoulder_shrug: {
    name: "Shoulder shrug",
    subject: "Shoulders",
    keyframe: "load",
    high: "shrugged",
    low: "dropped",
  },
  elbow_hitch: {
    name: "Elbow hitch",
    subject: "Elbow",
    keyframe: "rise",
    high: "hitched",
    low: "hitched",
  },
  head_drift: {
    name: "Head drift",
    subject: "Head",
    keyframe: "release",
    high: "drifted forward",
    low: "drifted back",
  },
};

export interface FaultResult {
  readonly id: FaultId;
  readonly name: string;
  readonly keyframe: Keyframe;
  readonly value: number | null;
  /** true: the fault shows; null: not measurable or no threshold. */
  readonly fails: boolean | null;
  readonly direction: "low" | "high" | null;
  /** Source frames it's read between. */
  readonly from: number | null;
  readonly to: number | null;
}

function faultResults(
  shot: ShotKeyframes,
  targets: KeyframeTargets,
): FaultResult[] {
  return FAULTS.map((id) => {
    const m = shot.faults?.[id];
    const t = targets.faults?.[id];
    const fails = m && t ? faultFails(m, t) : null;
    const v = m?.value ?? null;
    return {
      id,
      name: FAULT_WORDS[id].name,
      keyframe: FAULT_WORDS[id].keyframe,
      value: v,
      fails,
      direction:
        fails && t && v !== null ? (v > t.passMax ? "high" : "low") : null,
      from: m?.from ?? null,
      to: m?.to ?? null,
    };
  });
}

// ---- form ---------------------------------------------------------------------

export const ARC_HINT =
  "For your set point, release a bit higher for a good arc.";

/** The targets with the release hands minimum set from this shot's set point. */
function withReleaseWindow(
  shot: ShotKeyframes,
  targets: KeyframeTargets,
): KeyframeTargets {
  const w = targets.releaseHands;
  const t = targets.checks["release.hand_height"];
  if (!w || !t) return targets;
  const sp = shot.checks["setPoint.hand_height"];
  const spValue =
    sp && sp.reliable && Number.isFinite(sp.value) ? sp.value : null;
  return {
    ...targets,
    checks: {
      ...targets.checks,
      "release.hand_height": {
        ...t,
        override: { ...t.override, passMin: releaseHandsMin(w, spValue) },
      },
    },
  };
}

// ---- the shot -----------------------------------------------------------------

export interface ShotScore {
  /** Shot style (information only). */
  readonly style: ShotStyle | null;
  readonly sequencing: {
    readonly score: number | null;
    readonly items: readonly SequencingResult[];
  };
  readonly form: {
    readonly score: number | null;
    /** The scored standards (of the 8), catalog order. */
    readonly standards: readonly CheckResult[];
    /** Every other check: value only. */
    readonly style: readonly CheckResult[];
    readonly faults: readonly FaultResult[];
    /** Release hands low: the hint under its row (screen only). */
    readonly arcHint: string | null;
  };
}

export function scoreShot(
  shot: ShotKeyframes,
  targets: KeyframeTargets,
): ShotScore {
  const sequencing = sequencingResults(shot, targets);
  const t = withReleaseWindow(shot, targets);
  const results = ALL_CHECK_KEYS.map((id) => scoreOne(id, shot, t)).filter(
    (r): r is CheckResult => r !== null,
  );
  // A standard the coach targets hide (not scored) is left out entirely: not
  // scored, spoken or shown (release hands, the arc, for now).
  const standards = results.filter(
    (r) => STANDARD_CHECK_KEYS.includes(r.id) && r.scored,
  );
  const style = results.filter((r) => !STANDARD_CHECK_KEYS.includes(r.id));
  const faults = faultResults(shot, targets);
  const rel = standards.find((r) => r.id === "release.hand_height");
  const seqPoints = sequencing
    .filter((s) => s.score !== null)
    .map((s) => itemPoints(s.score!));
  const formPoints = [
    ...standards
      .filter((r) => r.score !== null)
      .map((r) => itemPoints(r.score!)),
    ...faults.filter((f) => f.fails).map(() => itemPoints(RED_SCORE)),
  ];
  return {
    style: shot.sequencing?.style ?? null,
    sequencing: { score: tabScore(seqPoints), items: sequencing },
    form: {
      score: tabScore(formPoints),
      standards,
      style,
      faults,
      arcHint:
        rel && rel.score !== null && rel.score > 0 && rel.direction === "low"
          ? ARC_HINT
          : null,
    },
  };
}
