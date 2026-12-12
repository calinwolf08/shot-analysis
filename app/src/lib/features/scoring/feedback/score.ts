/**
 * Feedback v2 shot score (docs/feedback-v2-plan.md, Scores): one shot against
 * the coach-set targets, as ONE Form page and one score
 * (docs/sequencing-redesign-confirmation.md).
 *
 * - Items: the scored standards (Release hands against a window that depends
 *   on the set point height) and the faults (pass / fail). Sequencing is part
 *   of Form, as positions: the legs when the ball arrives at set point and
 *   when the release starts, and the hold at set point.
 * - The review always shows the same five keyframes (SHOWN_KEYFRAMES, D33):
 *   Load, Rise, Set point, Release, Finish. The ball passing the chest
 *   (internal `rise`) isn't shown, scored or spoken.
 * - Score /100 (graded, docs/scoring-simulation.md): each item 0–100 — 100
 *   inside its ideal band (the pros' 20th–80th percentile), falling to 80 at
 *   the zone edge, then −10 per ramp outside the zone (floor 0); a FAILING
 *   fault 40. The shot: ¾ × mean + ¼ × worst item, one decimal. Unmeasured
 *   items are left out; no measured item → null. Every item counts, whatever
 *   the player's feedback focus: the focus only chooses what is spoken and
 *   highlighted.
 *
 * Pure.
 */
import {
  STANDARD_CHECK_KEYS,
  ALL_CHECK_KEYS,
  FAULTS,
  SHOWN_KEYFRAMES,
  faultFails,
  releaseHandsMin,
  type FaultId,
  type Keyframe,
  type KeyframeTargets,
  type ShotKeyframes,
  type ShotStyle,
} from "basketball-shot-analysis";
import { scoreOne, type CheckResult } from "../keyframes/score";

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

/**
 * Ideal bands: the pros' 20th–80th percentile, each pro weighted equally
 * (docs/scoring-simulation.md). Comparison players (player.json
 * "bands": false) are left out. The knee bend floors are one-sided, so their
 * ideal is the whole zone. Clamped to the zone.
 */
export const IDEAL: Readonly<Record<string, readonly [number, number]>> = {
  // Knee bend: Load and Rise have both limits, ideal the pros' 20th–80th
  // (D34); the others only a "too bent" floor, so their whole zone is ideal.
  "setup.knee_bend": [140, 168],
  "setup.back": [8, 20],
  "load.knee_bend": [120, 159],
  "load.hips_over_knees": [-0.62, -0.3],
  "arrival.knee_bend": [100, 180],
  "arrival.leg_drive": [14, 46],
  "arrival.hand_height": [-0.14, 0.16],
  "arrival.hold": [0, 29],
  "arrival.elbow_bend": [55, 87],
  "setPoint.leg_drive": [38, 90],
  "release.knee_bend": [140, 180],
  "release.elbow_bend": [152, 164],
  "release.back": [-3.8, 4.6],
  // D35: the other checks at each keyframe (pros' 20th–80th).
  "setup.hand_height": [0.54, 0.86],
  "setup.ball_close": [0.54, 0.94],
  "setup.elbow_bend": [52, 104],
  "setup.hips_over_knees": [-0.47, -0.31],
  "load.back": [14, 25],
  "load.hand_height": [0.16, 0.34],
  "load.ball_close": [0.6, 0.83],
  "load.elbow_bend": [105, 135],
  "arrival.back": [-2, 8],
  "arrival.hips_over_knees": [-0.58, -0.31],
  "setPoint.back": [-2, 6],
  "setPoint.hips_over_knees": [-0.41, -0.21],
  "setPoint.hand_height": [-0.1, 0.25],
  "setPoint.elbow_bend": [54, 87],
};

/** The leg drive at Set point: below 0 the hips are still going down. */
export const HIPS_DROPPING_ID = "arrival.leg_drive";
/** Below this leg drive (% up) the hips are clearly still going down. */
export const HIPS_DROPPING_BELOW = -10;

/** An item's color from its points: green only inside the ideal band (D35). */
export function pointsBand(points: number): "green" | "yellow" | "red" {
  return points >= 99.95 ? "green" : points <= RED_POINTS ? "red" : "yellow";
}
/** At or below: far off (a failing fault, or 3.5+ ramps outside). */
export const RED_POINTS = 45;

/** An item at its zone edge. */
export const EDGE_POINTS = 80;
/** Lost per ramp outside the zone. */
export const PER_RAMP = 10;
/** A failing fault. */
export const FAULT_POINTS = 40;
/** Share of the shot score that is the worst item. */
export const WORST_WEIGHT = 0.25;

/**
 * The scoring numbers, as one value: the app uses `DEFAULT_SCORING`; the
 * validator's tuning page (/tune) passes its own to try other windows.
 */
export interface ScoringParams {
  readonly ideal: Readonly<Record<string, readonly [number, number]>>;
  readonly edgePoints: number;
  readonly perRamp: number;
  readonly faultPoints: number;
  readonly worstWeight: number;
}

export const DEFAULT_SCORING: ScoringParams = {
  ideal: IDEAL,
  edgePoints: EDGE_POINTS,
  perRamp: PER_RAMP,
  faultPoints: FAULT_POINTS,
  worstWeight: WORST_WEIGHT,
};

/** An item's points, 0–100 (see the file comment). */
export function itemPoints(
  r: {
    readonly id: string;
    readonly value: number | null;
    readonly score: number | null;
    readonly passMin: number;
    readonly passMax: number;
  },
  p: ScoringParams = DEFAULT_SCORING,
): number {
  const s = r.score ?? 0;
  // Hips clearly still going down as the ball reaches set point: the legs
  // going the wrong way, at most a fault's points, less the further down
  // (D35; Luka Doncic's −5 to −6 is the hips settling, not this).
  if (
    r.id === HIPS_DROPPING_ID &&
    r.value !== null &&
    r.value < HIPS_DROPPING_BELOW
  )
    return Math.min(
      Math.max(0, p.edgePoints - p.perRamp * s),
      Math.max(0, p.faultPoints - (HIPS_DROPPING_BELOW - r.value)),
    );
  if (s > 0) return Math.max(0, p.edgePoints - p.perRamp * s);
  const ideal = p.ideal[r.id];
  const v = r.value;
  if (!ideal || v === null) return 100;
  const lo = Math.min(Math.max(ideal[0], r.passMin), r.passMax);
  const hi = Math.max(Math.min(ideal[1], r.passMax), r.passMin);
  const span = 100 - p.edgePoints;
  if (v < lo && lo > r.passMin)
    return 100 - (span * (lo - Math.max(v, r.passMin))) / (lo - r.passMin);
  if (v > hi && r.passMax > hi)
    return 100 - (span * (Math.min(v, r.passMax) - hi)) / (r.passMax - hi);
  return 100;
}

/** ¾ × mean + ¼ × worst item, one decimal (null: no item). */
export function shotScore(
  points: readonly number[],
  p: Pick<ScoringParams, "worstWeight"> = DEFAULT_SCORING,
): number | null {
  if (points.length === 0) return null;
  const mean = points.reduce((a, b) => a + b, 0) / points.length;
  const s = (1 - p.worstWeight) * mean + p.worstWeight * Math.min(...points);
  return Math.round(s * 10) / 10;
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
    keyframe: "arrival",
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
  /** The shot's score /100 (null: nothing measured). */
  readonly score: number | null;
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
  params: ScoringParams = DEFAULT_SCORING,
): ShotScore {
  const t = withReleaseWindow(shot, targets);
  const all = ALL_CHECK_KEYS.map((id) => scoreOne(id, shot, t)).filter(
    (r): r is CheckResult => r !== null,
  );
  // Only the shown keyframes' checks (not the ball passing the chest).
  const results = all.filter((r) => SHOWN_KEYFRAMES.includes(r.keyframe));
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
      .map((r) => itemPoints(r, params)),
    ...faults.filter((f) => f.fails).map(() => params.faultPoints),
  ];
  return {
    style: shot.sequencing?.style ?? null,
    score: shotScore(points, params),
    keyframes: SHOWN_KEYFRAMES,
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
