/**
 * Feedback v2 shot score (docs/feedback-v2-plan.md, Scores): one shot against
 * the coach-set targets, as ONE Form page and one score
 * (docs/sequencing-redesign-confirmation.md).
 *
 * - Items: the scored standards (Release hands against a window that depends
 *   on the set point height) and the faults (pass / fail). Sequencing is part
 *   of Form, as positions: the legs when the ball arrives at set point and
 *   when the release starts, and the hold at set point.
 * - Arrival (the ball slowing down at set point) is shown only when one of
 *   its checks or the hold fails; otherwise its checks are neither shown nor
 *   scored (with no pause it is the set point).
 * - Score /100: each item 10 − min(shown score, 10); mean × 10, one decimal.
 *   Measured standards plus FAILING faults (as red, 4). Unmeasured items are
 *   left out; no measured item → null. Every item counts, whatever the
 *   player's feedback focus: the focus only chooses what is spoken and
 *   highlighted.
 *
 * Pure.
 */
import {
  STANDARD_CHECK_KEYS,
  ALL_CHECK_KEYS,
  FAULTS,
  KEYFRAMES,
  RED_SCORE,
  faultFails,
  releaseHandsMin,
  type FaultId,
  type Keyframe,
  type KeyframeTargets,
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

/**
 * Whether the review shows Arrival as its own keyframe: the hold or one of
 * Arrival's standards fails (scored above 0).
 */
export function showsArrival(results: readonly CheckResult[]): boolean {
  return results.some(
    (r) =>
      STANDARD_CHECK_KEYS.includes(r.id) &&
      r.scored &&
      r.score !== null &&
      r.score > 0 &&
      (r.keyframe === "arrival" || r.id === "setPoint.hold"),
  );
}

export interface ShotScore {
  /** Shot style (information only). */
  readonly style: ShotStyle | null;
  /** The shot's score /100 (null: nothing measured). */
  readonly score: number | null;
  /** Arrival shown (and scored) as its own keyframe. */
  readonly arrival: boolean;
  /** The keyframes the review shows, in shot order. */
  readonly keyframes: readonly Keyframe[];
  readonly form: {
    /** The scored standards, catalog order. */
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
  const t = withReleaseWindow(shot, targets);
  const all = ALL_CHECK_KEYS.map((id) => scoreOne(id, shot, t)).filter(
    (r): r is CheckResult => r !== null,
  );
  const arrival = showsArrival(all);
  // Arrival's checks only when it's shown (with no pause it's the set point).
  const results = all.filter((r) => arrival || r.keyframe !== "arrival");
  // A standard the coach targets hide (not scored) is left out entirely: not
  // scored, spoken or shown (release hands, the arc, for now).
  const standards = results.filter(
    (r) => STANDARD_CHECK_KEYS.includes(r.id) && r.scored,
  );
  const style = results.filter((r) => !STANDARD_CHECK_KEYS.includes(r.id));
  const faults = faultResults(shot, targets);
  const rel = standards.find((r) => r.id === "release.hand_height");
  const points = [
    ...standards
      .filter((r) => r.score !== null)
      .map((r) => itemPoints(r.score!)),
    ...faults.filter((f) => f.fails).map(() => itemPoints(RED_SCORE)),
  ];
  return {
    style: shot.sequencing?.style ?? null,
    score: tabScore(points),
    arrival,
    keyframes: KEYFRAMES.filter((k) => arrival || k !== "arrival"),
    form: {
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
