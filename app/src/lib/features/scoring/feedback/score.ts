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
 * - Two scores /100 (D41): Form and Timing. Each item is 0–100 — 100
 *   inside its zone (D36: the zone is the 0 area), then −10 per ramp outside
 *   (1 → 90, 6 → 40, 10 → 0). The items are grouped (SCORE_GROUPS): Depth
 *   (knee bend), Balance (back, hips over knees), Elbow (elbow lift),
 *   Ball path (the hands and ball) and Timing (leg drive, the hold, the
 *   ball wait). A group scores its worst item; a FAILING fault caps its
 *   group at 40 (shrug, hitch → Elbow; head drift → Balance).
 *   Form = the mean of Depth, Balance, Elbow and Ball path; Timing = the
 *   Timing group. One decimal. Unmeasured items are left out; a group with
 *   none is left out; nothing measured → null. Every item counts, whatever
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
 * Ideal bands (full points inside a zone): none since D36. The zone itself
 * is the 0 area (the pros' 10th–90th percentile), so inside it is 100 and
 * each ramp outside costs 10. The tuning page (/tune) can still try bands.
 */
export const IDEAL: Readonly<Record<string, readonly [number, number]>> = {};

/** An item at its zone edge (D36: 100, so 1 outside = 90). */
export const EDGE_POINTS = 100;
/** Lost per ramp outside the zone. */
export const PER_RAMP = 10;
/** A failing fault (caps its group). */
export const FAULT_POINTS = 40;

/**
 * The scoring numbers, as one value: the app uses `DEFAULT_SCORING`; the
 * validator's tuning page (/tune) passes its own to try other windows.
 */
export interface ScoringParams {
  readonly ideal: Readonly<Record<string, readonly [number, number]>>;
  readonly edgePoints: number;
  readonly perRamp: number;
  readonly faultPoints: number;
}

export const DEFAULT_SCORING: ScoringParams = {
  ideal: IDEAL,
  edgePoints: EDGE_POINTS,
  perRamp: PER_RAMP,
  faultPoints: FAULT_POINTS,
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

// ---- groups and the two scores ---------------------------------------------

export type ScoreGroup = "depth" | "balance" | "elbow" | "ballPath" | "timing";

/** The groups, Form's four then Timing, with their names. */
export const SCORE_GROUPS: readonly { id: ScoreGroup; name: string }[] = [
  { id: "depth", name: "Depth" },
  { id: "balance", name: "Balance" },
  { id: "elbow", name: "Elbow" },
  { id: "ballPath", name: "Ball path" },
  { id: "timing", name: "Timing" },
];
export const FORM_GROUPS: readonly ScoreGroup[] = [
  "depth",
  "balance",
  "elbow",
  "ballPath",
];

/** A check's group, from its part (`arrival.leg_drive` → timing). */
export function checkGroup(id: string): ScoreGroup {
  const part = id.slice(id.indexOf(".") + 1);
  switch (part) {
    case "knee_bend":
      return "depth";
    case "leg_drive":
    case "hold":
    case "ball_wait":
    case "ball_early":
      return "timing";
    case "back":
    case "hips_over_knees":
      return "balance";
    case "elbow_lift":
      return "elbow";
    default:
      return "ballPath";
  }
}

export const FAULT_GROUP: Readonly<Record<FaultId, ScoreGroup>> = {
  shoulder_shrug: "elbow",
  elbow_hitch: "elbow",
  head_drift: "balance",
};

/** The two shown scores (null: nothing measured). */
export interface FormTiming {
  readonly form: number | null;
  readonly timing: number | null;
}

export const NO_SCORES: FormTiming = { form: null, timing: null };

/** A shot's two shown scores. */
export function formTiming(s: { readonly scores: FormTiming }): FormTiming {
  return { form: s.scores.form, timing: s.scores.timing };
}

/** Form = mean of Depth, Balance, Elbow, Ball path; Timing = the Timing group. */
export interface ShotScores extends FormTiming {
  /** Each group: its worst item (null: nothing measured). */
  readonly groups: Readonly<Record<ScoreGroup, number | null>>;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** The two scores from the items' points (see the file comment). */
export function groupedScores(
  items: readonly { readonly group: ScoreGroup; readonly points: number }[],
): ShotScores {
  const groups = Object.fromEntries(
    SCORE_GROUPS.map(({ id }) => {
      const pts = items.filter((i) => i.group === id).map((i) => i.points);
      return [id, pts.length ? round1(Math.min(...pts)) : null];
    }),
  ) as Record<ScoreGroup, number | null>;
  const form = FORM_GROUPS.map((g) => groups[g]).filter(
    (x): x is number => x !== null,
  );
  return {
    form: form.length
      ? round1(form.reduce((a, b) => a + b, 0) / form.length)
      : null,
    timing: groups.timing,
    groups,
  };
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
  /** Form and Timing /100 (D41). */
  readonly scores: ShotScores;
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
    /**
     * What a missed timing check means, by check id (D42): the ball set
     * before the legs drive; the ball waiting on straight / rising legs.
     */
    readonly timingHints?: Readonly<Record<string, string>>;
  };
}

/** The hints under the timing rows that miss (D42). */
export const TIMING_HINT = {
  early:
    "The ball is set before your legs push: the arms arrive with nothing under them and lose their upward speed.",
  straight:
    "The ball waited after your legs were straight: the jump's upward speed is spent before the push.",
  rising:
    "The ball paused while your legs were still rising: a small loss of upward speed.",
} as const;

function timingHints(
  shot: ShotKeyframes,
  standards: readonly CheckResult[],
): Record<string, string> {
  const out: Record<string, string> = {};
  const misses = (id: string) =>
    standards.some((r) => r.id === id && (r.score ?? 0) > 0);
  if (misses("arrival.ball_early"))
    out["arrival.ball_early"] = TIMING_HINT.early;
  const w = shot.ballWait;
  if (misses("setPoint.ball_wait") && w)
    out["setPoint.ball_wait"] =
      w.straight >= 1 ? TIMING_HINT.straight : TIMING_HINT.rising;
  return out;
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
      .map((r) => ({ group: checkGroup(r.id), points: itemPoints(r, params) })),
    ...faults
      .filter((f) => f.fails)
      .map((f) => ({ group: FAULT_GROUP[f.id], points: params.faultPoints })),
  ];
  return {
    style: shot.sequencing?.style ?? null,
    scores: groupedScores(points),
    keyframes: SHOWN_KEYFRAMES,
    form: {
      standards,
      style,
      faults,
      arcHint:
        rel && rel.score !== null && rel.score > 0 && rel.direction === "low"
          ? ARC_HINT
          : null,
      timingHints: timingHints(shot, standards),
    },
  };
}
