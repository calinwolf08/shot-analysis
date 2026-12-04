/**
 * Feedback v2 readback (docs/feedback-v2-plan.md, Spoken feedback): up to 3
 * items, in focus priority (Auto: sequencing, then faults, then form), worst
 * first within an area, one per check / body part.
 *
 * - Form: "Hands, at set point, too low by 3."
 * - Sequencing: "Set point vs leg drive, late by 2."
 * - Out of sequence: "Release out of sequence, starts after legs straight."
 * - Fault: "Shoulders, at load, shrugged."
 * - Nothing failing (in the focus): "All in zone."
 *
 * Pure.
 */
import { CHECK_DEFS, KEYFRAME_NAME, RED_SCORE } from "basketball-shot-analysis";
import { wholeScore, type CheckResult } from "../keyframes/score";
import { focusAllows, type FeedbackFocus } from "./focus";
import {
  FAULT_WORDS,
  SEQUENCING_WORDS,
  type FaultResult,
  type SequencingResult,
  type ShotScore,
} from "./score";

export const READBACK_COUNT = 3;
export const ALL_IN_ZONE = "All in zone.";
export const MOVE_CAMERA = "Move the camera to your shooting-arm side.";

export type ItemBand = "green" | "yellow" | "red";
/** Per item: 0 green, 1–3 yellow, 4+ red (on the shown whole score). */
export function itemBand(score: number): ItemBand {
  const w = wholeScore(score);
  return w === 0 ? "green" : w >= RED_SCORE ? "red" : "yellow";
}

export interface ReadbackItem {
  readonly area: "sequencing" | "fault" | "form";
  /** Check / fault id. */
  readonly id: string;
  readonly text: string;
  /** Shown whole score (faults: 4). */
  readonly score: number;
  readonly band: ItemBand;
}

const at = (keyframe: keyof typeof KEYFRAME_NAME) =>
  `at ${KEYFRAME_NAME[keyframe].toLowerCase()}`;

/** "by 3" ("by 10" from 10 up). */
const by = (score: number) => `by ${wholeScore(score)}`;

export function sequencingText(s: SequencingResult): string {
  const w = SEQUENCING_WORDS[s.id];
  if (s.outOfSequence)
    return `${w.hand} out of sequence, starts ${s.order} ${w.leg}.`;
  return `${w.hand} vs ${w.leg}, ${s.direction} ${by(s.score!)}.`;
}

export function faultText(f: FaultResult): string {
  const w = FAULT_WORDS[f.id];
  return `${w.subject}, ${at(w.keyframe)}, ${f.direction === "low" ? w.low : w.high}.`;
}

/**
 * "Hands too low" → "Hands, at set point, too low by 3." The catalog phrase
 * split at its first " too "; a parenthetical aside is dropped for the voice.
 */
export function formText(r: CheckResult): string {
  const phrase = (r.phrase ?? r.name).replace(/\s*\(.*?\)\s*/g, " ").trim();
  const i = phrase.indexOf(" too ");
  const [subject, rest] =
    i > 0 ? [phrase.slice(0, i), phrase.slice(i + 1)] : [r.name, "off"];
  return `${subject}, ${at(r.keyframe)}, ${rest} ${by(r.score!)}.`;
}

/** The body part a form check or fault speaks about (one item each). */
function partOf(item: ReadbackItem): string {
  if (item.area === "sequencing") return item.id;
  if (item.area === "fault")
    return FAULT_WORDS[
      item.id as keyof typeof FAULT_WORDS
    ].subject.toLowerCase();
  const check = item.id.split(".")[1] as keyof typeof CHECK_DEFS;
  return CHECK_DEFS[check]?.part ?? item.id;
}

/** Every failing item the focus allows, in priority order (before the cap). */
export function readbackCandidates(
  score: ShotScore,
  focus: FeedbackFocus,
): ReadbackItem[] {
  const seq: ReadbackItem[] = score.sequencing.items
    .filter((s) => s.score !== null && s.score > 0)
    .filter((s) => focusAllows(focus, "sequencing", s.id))
    .sort((a, b) => b.score! - a.score!)
    .map((s) => ({
      area: "sequencing",
      id: s.id,
      text: sequencingText(s),
      score: wholeScore(s.score!),
      band: itemBand(s.score!),
    }));
  const faults: ReadbackItem[] = score.form.faults
    .filter((f) => f.fails === true)
    .filter((f) => focusAllows(focus, "faults", f.id))
    .map((f) => ({
      area: "fault",
      id: f.id,
      text: faultText(f),
      score: RED_SCORE,
      band: "red",
    }));
  const form: ReadbackItem[] = score.form.standards
    .filter((r) => r.score !== null && r.score > 0)
    .filter((r) => focusAllows(focus, "form", r.id))
    .sort((a, b) => b.score! - a.score!)
    .map((r) => ({
      area: "form",
      id: r.id,
      text: formText(r),
      score: wholeScore(r.score!),
      band: itemBand(r.score!),
    }));
  return [...seq, ...faults, ...form];
}

/** The items to speak and show: up to 3, one per check / body part. */
export function readbackItems(
  score: ShotScore,
  focus: FeedbackFocus,
  count = READBACK_COUNT,
): ReadbackItem[] {
  const seen = new Set<string>();
  const out: ReadbackItem[] = [];
  for (const item of readbackCandidates(score, focus)) {
    const part = partOf(item);
    if (seen.has(part)) continue;
    seen.add(part);
    out.push(item);
    if (out.length >= count) break;
  }
  return out;
}

/** The spoken line: the items' sentences, or "All in zone.". */
export function readbackText(items: readonly ReadbackItem[]): string {
  return items.length ? items.map((i) => i.text).join(" ") : ALL_IN_ZONE;
}
