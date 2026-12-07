/**
 * Feedback v2 shot review model (docs/feedback-v2-plan.md, Screens): what the
 * Sequencing and Form tabs show for one scored shot. Pure: the screen gives it
 * the shot's score and a frame → seconds mapping.
 *
 * - Opening tab: the focus's area; with Auto, the tab with the worst item
 *   (Sequencing on ties).
 * - Sequencing: a timeline (Legs, Hands, Target rows: each hand event's zone
 *   placed by its leg event) and one chip per check with its sentence and
 *   explanation. Dip and Rise are style: shown against their zone, not scored.
 * - Form: per keyframe, its failing faults, its standards (colored, with the
 *   arc hint under release Hands) and its style checks as plain values.
 */
import {
  CHECK_DEFS,
  KEYFRAMES,
  RED_SCORE,
  type CheckUnit,
  type FaultId,
  type Keyframe,
  type SequencingCheckId,
  type ShotStyle,
} from "basketball-shot-analysis";
import { wholeScore, type CheckResult } from "../keyframes/score";
import { DEFAULT_FOCUS, inFocus, type FeedbackFocus } from "./focus";
import { itemBand, sequencingText, type ItemBand } from "./readback";
import {
  FAULT_WORDS,
  SEQUENCING_WORDS,
  type FaultResult,
  type SequencingResult,
  type ShotScore,
} from "./score";

export type ReviewTab = "sequencing" | "form";

/**
 * Worst shown score among a tab's items in the focus (faults count as red);
 * 0 = none.
 */
function worstSequencing(score: ShotScore, focus: FeedbackFocus): number {
  return Math.max(
    0,
    ...score.sequencing.items
      .filter((s) => s.score !== null && inFocus(focus, "sequencing", s.id))
      .map((s) => wholeScore(s.score!)),
  );
}
function worstForm(score: ShotScore, focus: FeedbackFocus): number {
  return Math.max(
    0,
    ...score.form.standards
      .filter((r) => r.score !== null && inFocus(focus, "form", r.id))
      .map((r) => wholeScore(r.score!)),
    ...score.form.faults
      .filter((f) => f.fails && inFocus(focus, "faults", f.id))
      .map(() => RED_SCORE),
  );
}

/** The tab review opens on. */
export function openingTab(score: ShotScore, focus: FeedbackFocus): ReviewTab {
  if (focus.lead !== "auto") return focus.lead;
  return worstForm(score, focus) > worstSequencing(score, focus)
    ? "form"
    : "sequencing";
}

/**
 * The keyframe the Form tab opens on: its worst item in the focus (faults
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
  const first = focus.form?.[0];
  return first ? (first.split(".")[0] as Keyframe) : "setup";
}

/**
 * The chip the Sequencing tab opens on: the worst scored check in the focus,
 * else the focus's first check, else Set point.
 */
export function openingSequencingCheck(
  score: ShotScore,
  focus: FeedbackFocus = DEFAULT_FOCUS,
): SequencingCheckId {
  let best: SequencingResult | null = null;
  for (const s of score.sequencing.items)
    if (
      s.score !== null &&
      s.score > 0 &&
      inFocus(focus, "sequencing", s.id) &&
      (!best || s.score > best.score!)
    )
      best = s;
  return (
    best?.id ??
    (focus.sequencing?.[0] as SequencingCheckId | undefined) ??
    "seq.set_point"
  );
}

// ---- sequencing ---------------------------------------------------------------

/** What each event is, for the explanation. */
const EVENT_WORDS: Readonly<
  Record<SequencingCheckId, { hand: string; leg: string }>
> = {
  "seq.dip": {
    hand: "Your hands started dipping",
    leg: "your knees started bending",
  },
  "seq.rise": {
    hand: "Your hands started rising",
    leg: "your knees bottomed out",
  },
  "seq.set_point": {
    hand: "The ball reached set point",
    leg: "your leg drive started",
  },
  "seq.release": {
    hand: "Your release started",
    leg: "your legs straightened",
  },
};

const secs = (ms: number) => (Math.abs(ms) / 1000).toFixed(2);

/** "0.20 s before", "0.05 s after", "together". */
export function offsetWords(ms: number): string {
  if (Math.abs(ms) < 5) return "together";
  return `${secs(ms)} s ${ms < 0 ? "before" : "after"}`;
}

/** A zone in words: "0.03–0.10 s before", "from 0.08 s before to 0.17 s after". */
export function zoneWords(passMin: number, passMax: number): string {
  if (passMax <= 0) return `${secs(passMax)}–${secs(passMin)} s before`;
  if (passMin >= 0) return `${secs(passMin)}–${secs(passMax)} s after`;
  return `from ${secs(passMin)} s before to ${secs(passMax)} s after`;
}

/** A % of the shot in words: "9% of the shot before". */
export function pctWords(pct: number): string {
  if (Math.abs(pct) < 1) return "together";
  return `${Math.round(Math.abs(pct))}% of the shot ${pct < 0 ? "before" : "after"}`;
}

/** A % zone in words: "from 8% of the shot before to 12% after". */
export function pctZoneWords(passMin: number, passMax: number): string {
  const p = (x: number) => `${Math.round(Math.abs(x))}%`;
  if (passMax <= 0) return `${p(passMax)}–${p(passMin)} of the shot before`;
  if (passMin >= 0) return `${p(passMin)}–${p(passMax)} of the shot after`;
  return `from ${p(passMin)} of the shot before to ${p(passMax)} after`;
}

export type ChipBand = ItemBand | "style" | "none";

export interface SequencingChip {
  readonly id: SequencingCheckId;
  readonly name: string;
  readonly kind: "standard" | "style";
  /** Under the chip: "in zone", "early 3", "out of sequence", "early" (style). */
  readonly label: string;
  /** Standards: by score; style: "style"; not measured: "none". */
  readonly band: ChipBand;
  /** The detail card's headline. */
  readonly sentence: string;
  /** What happened and where the zone is. */
  readonly explanation: string;
  readonly handFrame: number | null;
}

export function sequencingChip(s: SequencingResult): SequencingChip {
  const w = SEQUENCING_WORDS[s.id];
  const ev = EVENT_WORDS[s.id];
  const base = { id: s.id, name: s.name, kind: s.kind, handFrame: s.handFrame };
  if (s.offsetMs === null)
    return {
      ...base,
      label: "not measured",
      band: "none",
      sentence: `${w.hand} vs ${w.leg}: not measured.`,
      explanation: "One of the two moments wasn't found in this shot.",
    };
  const pct = s.zone?.unit === "pct" && s.offsetPct !== null;
  const when =
    Math.abs(s.offsetMs) < 5
      ? `${ev.hand} at the same moment ${ev.leg}.`
      : pct
        ? `${ev.hand} ${pctWords(s.offsetPct!)} ${ev.leg} (${offsetWords(s.offsetMs)}).`
        : `${ev.hand} ${offsetWords(s.offsetMs)} ${ev.leg}.`;
  const zone = s.zone
    ? ` In zone: ${
        s.zone.unit === "pct"
          ? pctZoneWords(s.zone.passMin, s.zone.passMax)
          : zoneWords(s.zone.passMin, s.zone.passMax)
      }.`
    : "";
  if (s.kind === "style") {
    const label = s.direction ?? "in zone";
    return {
      ...base,
      label,
      band: "style",
      sentence: `${w.hand} vs ${w.leg}, ${label}.`,
      explanation: `${when}${zone} Style: shown for information, not scored.`,
    };
  }
  if (s.score === null)
    return {
      ...base,
      label: "not scored",
      band: "none",
      sentence: `${w.hand} vs ${w.leg}.`,
      explanation: `${when}${zone}`,
    };
  const shown = wholeScore(s.score);
  if (s.outOfSequence)
    return {
      ...base,
      label: "out of sequence",
      band: "red",
      sentence: sequencingText(s),
      explanation: `${when}${zone} This happens in the wrong order: always red.`,
    };
  if (shown === 0)
    return {
      ...base,
      label: "in zone",
      band: "green",
      sentence: `${w.hand} vs ${w.leg}, in zone.`,
      explanation: `${when}${zone}`,
    };
  return {
    ...base,
    label: `${s.direction} ${shown}`,
    band: itemBand(s.score),
    sentence: sequencingText(s),
    explanation: `${when}${zone}`,
  };
}

export interface TimelineEvent {
  readonly id: SequencingCheckId;
  /** Seconds from the timeline start. */
  readonly t: number;
}
export interface TimelineModel {
  /** Timeline length (s); events sit in 0..duration. */
  readonly duration: number;
  /** The timeline's start (s, on the shot's clock). */
  readonly start: number;
  readonly legs: readonly TimelineEvent[];
  readonly hands: readonly (TimelineEvent & { band: ChipBand })[];
  readonly zones: readonly {
    id: SequencingCheckId;
    from: number;
    to: number;
    scored: boolean;
  }[];
}

/**
 * The timeline: leg and hand events and each hand event's zone (placed by its
 * leg event), on the shot's clock via `timeOf` (source frame → s), padded 0.1 s.
 */
export function timelineModel(
  items: readonly SequencingResult[],
  timeOf: (frame: number) => number,
): TimelineModel | null {
  const legs: TimelineEvent[] = [];
  const hands: (TimelineEvent & { band: ChipBand })[] = [];
  const zones: TimelineModel["zones"][number][] = [];
  for (const s of items) {
    const chip = sequencingChip(s);
    if (s.legFrame !== null) {
      const lt = timeOf(s.legFrame);
      legs.push({ id: s.id, t: lt });
      if (s.zone)
        zones.push({
          id: s.id,
          from: lt + s.zone.passMin / 1000,
          to: lt + s.zone.passMax / 1000,
          scored: s.zone.scored,
        });
    }
    if (s.handFrame !== null)
      hands.push({ id: s.id, t: timeOf(s.handFrame), band: chip.band });
  }
  const all = [
    ...legs.map((e) => e.t),
    ...hands.map((e) => e.t),
    ...zones.flatMap((z) => [z.from, z.to]),
  ];
  if (all.length === 0) return null;
  const start = Math.min(...all) - 0.1;
  const end = Math.max(...all) + 0.1;
  const shift = <T extends { t: number }>(e: T): T => ({
    ...e,
    t: e.t - start,
  });
  return {
    start,
    duration: end - start,
    legs: legs.map(shift),
    hands: hands.map(shift),
    zones: zones.map((z) => ({ ...z, from: z.from - start, to: z.to - start })),
  };
}

// ---- form ---------------------------------------------------------------------

/** The standards' names on the Form tab (the plan's names). */
export const STANDARD_NAME: Readonly<Record<string, string>> = {
  "load.load_depth": "Load depth",
  "load.hips_over_knees": "Hips over knees",
  "rise.ball_path": "Ball path",
  "setPoint.hand_height": "Hands at head",
  "setPoint.elbow_bend": "Elbow bent",
  "release.elbow_bend": "Arm extension",
  "release.hand_height": "Hands",
  "release.back": "No lean back",
};

/** A standard's value: "in zone", "too low by 4", "not measured". */
export function standardValue(r: CheckResult): string {
  if (r.score === null) return "not measured";
  const shown = wholeScore(r.score);
  if (shown === 0) return "in zone";
  const phrase = (r.phrase ?? "").replace(/\s*\(.*?\)\s*/g, " ").trim();
  const i = phrase.indexOf(" too ");
  const rest =
    i > 0 ? phrase.slice(i + 1) : r.direction === "low" ? "low" : "high";
  return `${rest} by ${shown}`;
}

/** A plain value with its unit: "152°", "0.42 torso", "18% of the shot". */
export function plainValue(value: number | null, unit: CheckUnit): string {
  if (value === null) return "not measured";
  switch (unit) {
    case "deg":
      return `${Math.round(value)}°`;
    case "pct":
      return `${Math.round(value)}% of the shot`;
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
        band: r.score === null ? null : itemBand(r.score),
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
  const scores = score.form.standards
    .filter((r) => r.keyframe === k && r.score !== null)
    .map((r) => r.score!);
  return scores.length ? itemBand(Math.max(...scores)) : null;
}

/** Keyframes with a failing fault (red marks on the chips and the scrubber). */
export function faultKeyframes(score: ShotScore): Keyframe[] {
  return KEYFRAMES.filter((k) =>
    score.form.faults.some((f) => f.fails && f.keyframe === k),
  );
}

// ---- style --------------------------------------------------------------------

export const STYLE_NAME: Readonly<Record<ShotStyle, string>> = {
  "one-motion": "one-motion",
  "two-motion-set-at-bottom": "two-motion, set at the bottom",
  "two-motion-set-and-hold": "two-motion, set and hold",
};

export const STYLE_INFO: readonly { style: ShotStyle; text: string }[] = [
  {
    style: "one-motion",
    text: "The ball keeps rising through set point as the legs drive: one fluid movement.",
  },
  {
    style: "two-motion-set-at-bottom",
    text: "The ball is at set point as the knees bottom out, and the release starts with the leg drive.",
  },
  {
    style: "two-motion-set-and-hold",
    text: "The legs finish straightening before the release starts.",
  },
];

export const STYLE_NOTE =
  "Style is information only. Every shot is scored against the one-motion zones.";
