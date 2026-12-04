/**
 * Shots-tab list presentation: rows grouped under day headers ("Today",
 * "Yesterday", "Nov 14"), each labeled by time + the first thing its readback
 * says in the player's focus — e.g. "4:12 PM · Hands, at set point, too low
 * by 3." — next to its Sequencing and Form scores.
 *
 * Pure; dates use the device's local time zone.
 */
import {
  ALL_IN_ZONE,
  readbackItems,
  type FeedbackFocus,
  type ShotScore,
} from "$lib/features/scoring/feedback";

/** Shown for an old shot that has no pose track to re-analyze. */
export const REANALYSIS_UNAVAILABLE = "Re-analysis unavailable";

export interface DayGroup<T> {
  /** Local calendar day, "YYYY-MM-DD". */
  readonly key: string;
  readonly label: string;
  readonly rows: T[];
}

function dayKey(t: number): string {
  const d = new Date(t);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "Today", "Yesterday", "Nov 14", or "Nov 14, 2025" for another year. */
export function dayLabel(t: number, now: number): string {
  const key = dayKey(t);
  if (key === dayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === dayKey(yesterday.getTime())) return "Yesterday";
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** "4:12 PM" (locale-formatted clock time). */
export function timeLabel(t: number): string {
  return new Date(t).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The row's line: the first readback item in the focus, "All in zone." when
 * nothing in it is off, or "Re-analysis unavailable" when the shot has no
 * keyframe checks at all.
 */
export function shotNote(
  score: ShotScore | null,
  focus: FeedbackFocus,
): string {
  if (!score) return REANALYSIS_UNAVAILABLE;
  return readbackItems(score, focus, 1)[0]?.text ?? ALL_IN_ZONE;
}

/** Groups rows (already newest-first) under day headers, preserving order. */
export function groupByDay<T extends { createdAt: number }>(
  rows: readonly T[],
  now: number,
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const row of rows) {
    const key = dayKey(row.createdAt);
    let g = groups.at(-1);
    if (!g || g.key !== key) {
      g = { key, label: dayLabel(row.createdAt, now), rows: [] };
      groups.push(g);
    }
    g.rows.push(row);
  }
  return groups;
}
