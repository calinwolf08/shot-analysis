/**
 * Feedback v2 shot review model (docs/feedback-v2-plan.md, Screens): what the
 * one Form page shows for a scored shot
 * (docs/sequencing-redesign-confirmation.md). Pure.
 *
 * - Keyframe chips, always these five in order (D33): Load, Rise, Set point,
 *   Release, Finish (internal ids setup, load, arrival, setPoint, release).
 * - Per keyframe: its failing faults, its standards (colored; sequencing is
 *   among them, as positions: the legs at Set point and Release, and the
 *   hold at Set point), then its style checks as plain values.
 * - Opens on the worst item in the focus (faults first).
 */
import {
  CHECK_DEFS,
  RED_SCORE,
  type CheckUnit,
  type FaultId,
  type Keyframe,
} from "basketball-shot-analysis";
import { wholeScore, type CheckResult } from "../keyframes/score";
import { DEFAULT_FOCUS, inFocus, type FeedbackFocus } from "./focus";
import { type ItemBand } from "./readback";
import {
  FAULT_WORDS,
  IDEAL,
  itemPoints,
  pointsBand,
  type FaultResult,
  type ShotScore,
} from "./score";

/**
 * The keyframe the page opens on: its worst item in the focus (faults
 * first), else the focus's first keyframe, else Setup.
 */
export function openingKeyframe(
  score: ShotScore,
  focus: FeedbackFocus = DEFAULT_FOCUS,
): Keyframe {
  const fault = score.form.faults.find(
    (f) => f.fails && inFocus(focus, "faults", f.id),
  );
  let best: CheckResult | null = null;
  for (const r of score.form.standards)
    if (
      r.score !== null &&
      r.score > 0 &&
      inFocus(focus, "form", r.id) &&
      (!best || r.score > best.score!)
    )
      best = r;
  if (fault && (!best || wholeScore(best.score!) <= RED_SCORE))
    return fault.keyframe;
  if (best) return best.keyframe;
  const first = focus.form?.[0]?.split(".")[0] as Keyframe | undefined;
  return first && score.keyframes.includes(first) ? first : "setup";
}

export type ChipBand = ItemBand | "style" | "none";

// ---- form ---------------------------------------------------------------------

/** The standards' names on the Form tab (the plan's names). */
export const STANDARD_NAME: Readonly<Record<string, string>> = {
  "setup.knee_bend": "Knee bend",
  "setup.back": "Back posture",
  "load.knee_bend": "Knee bend",
  "load.hips_over_knees": "Hips over knees",
  "arrival.knee_bend": "Knee bend",
  "arrival.leg_drive": "Legs driving",
  "arrival.hand_height": "Hands at head",
  "arrival.hold": "No wait at set point",
  "arrival.elbow_bend": "Elbow bent",
  "setPoint.leg_drive": "Release before legs straight",
  "release.knee_bend": "Knee bend",
  "release.elbow_bend": "Arm extension",
  "release.hand_height": "Hands",
  "release.back": "No lean back",
};

/** Why a standard isn't scored, when that's worth saying (D34). */
const SHOWN_NOTES = new Set(["knees not bent yet"]);

/** A standard's value: "in zone", "too low by 4", "not measured". */
export function standardValue(r: CheckResult): string {
  if (r.score === null)
    return r.note && SHOWN_NOTES.has(r.note) ? r.note : "not measured";
  const shown = wholeScore(r.score);
  const words = (phrase: string, dir: "low" | "high") => {
    const p = phrase.replace(/\s*\(.*?\)\s*/g, " ").trim();
    const i = p.indexOf(" too ");
    return i > 0 ? p.slice(i + 1) : dir;
  };
  if (shown === 0) {
    // Inside the limits but outside the ideal band: "slightly …" (D35).
    if (itemPoints(r) >= 99.95 || r.value === null) return "in zone";
    const ideal = IDEAL[r.id];
    const dir = ideal && r.value < ideal[0] ? "low" : "high";
    return `slightly ${words(CHECK_DEFS[r.check][dir], dir)}`;
  }
  return `${words(r.phrase ?? "", r.direction === "low" ? "low" : "high")} by ${shown}`;
}

/** A standard's color: green only inside its ideal band (D35). */
export function standardBand(r: CheckResult): ItemBand | null {
  return r.score === null ? null : pointsBand(itemPoints(r));
}

/**
 * A plain value with its unit: "152°", "0.42 torso", "18% of the shot",
 * "legs 45% up", "still going down".
 */
export function plainValue(value: number | null, unit: CheckUnit): string {
  if (value === null) return "not measured";
  switch (unit) {
    case "deg":
      return `${Math.round(value)}°`;
    case "pct":
      return `${Math.round(value)}% of the shot`;
    case "drive":
      return value < 0 ? "still going down" : `legs ${Math.round(value)}% up`;
    case "ratio":
      return value.toFixed(2);
    default:
      return `${value.toFixed(2)} ${unit}`;
  }
}

export interface FormRow {
  readonly id: string;
  readonly kind: "fault" | "standard" | "style";
  readonly label: string;
  readonly value: string;
  /** Faults and standards; style rows have no color. */
  readonly band: ItemBand | null;
  /** Grey line under the row (the arc hint; a fault's meaning). */
  readonly hint: string | null;
}

const FAULT_HINT: Readonly<Record<FaultId, string>> = {
  shoulder_shrug: "Shoulders rise toward the ears in the dip.",
  elbow_hitch: "The elbow opens and re-bends on the way to set point.",
  head_drift: "The head moves against the shoulders from Load to Release.",
};

function faultRow(f: FaultResult): FormRow {
  const w = FAULT_WORDS[f.id];
  return {
    id: f.id,
    kind: "fault",
    label: w.subject,
    value: f.direction === "low" ? w.low : w.high,
    band: "red",
    hint: FAULT_HINT[f.id],
  };
}

/** The rows at one keyframe: failing faults, standards, then style checks. */
export function formRows(score: ShotScore, k: Keyframe): FormRow[] {
  const faults = score.form.faults
    .filter((f) => f.fails && f.keyframe === k)
    .map(faultRow);
  const standards = score.form.standards
    .filter((r) => r.keyframe === k)
    .map(
      (r): FormRow => ({
        id: r.id,
        kind: "standard",
        label: STANDARD_NAME[r.id] ?? r.name,
        value: standardValue(r),
        band: standardBand(r),
        hint:
          r.id === "release.hand_height" && score.form.arcHint
            ? score.form.arcHint
            : null,
      }),
    );
  const style = score.form.style
    .filter((r) => r.keyframe === k)
    .map(
      (r): FormRow => ({
        id: r.id,
        kind: "style",
        label: CHECK_DEFS[r.check].name,
        value: plainValue(r.value, r.unit),
        band: null,
        hint: null,
      }),
    );
  return [...faults, ...standards, ...style];
}

/** A keyframe chip's mark: its worst fault or standard (null: nothing scored). */
export function keyframeBand(score: ShotScore, k: Keyframe): ItemBand | null {
  if (score.form.faults.some((f) => f.fails && f.keyframe === k)) return "red";
  const points = score.form.standards
    .filter((r) => r.keyframe === k && r.score !== null)
    .map((r) => itemPoints(r));
  return points.length ? pointsBand(Math.min(...points)) : null;
}

/** Keyframes with a failing fault (red marks on the chips and the scrubber). */
export function faultKeyframes(score: ShotScore): Keyframe[] {
  return score.keyframes.filter((k) =>
    score.form.faults.some((f) => f.fails && f.keyframe === k),
  );
}
