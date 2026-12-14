/**
 * Progress (docs/feedback-v2-plan.md, Phase 6): aggregations over the shots in
 * a range, from each shot's v2 score (Form and Timing /100, check results,
 * faults). Pure: the caller scores the stored shots (`scoreShot` over their
 * stored keyframes, backfilled for old shots on read).
 *
 * - Ranges: Today, 7 days (today and the 6 days before), Last 20 shots, All
 *   time.
 * - The average score, and its change: per-day ranges compare the
 *   last day with the first ("since <day>"); per-shot ranges the second half
 *   of the shots with the first half.
 * - Trend: per shot for Today and Last 20, per day otherwise.
 * - Least consistent: the checks in zone on the fewest shots (style checks
 *   too: in zone = inside their display zone).
 * - Most improved: the biggest gain in the in-zone share, second half of the
 *   range vs the first half.
 * - Recurring faults: how often each fault shows.
 */
import { KEYFRAME_NAME, parseCheckKey } from "basketball-shot-analysis";
import type { ShotScore } from "./score";
import { STANDARD_NAME } from "./review";

export type ProgressRange = "today" | "7d" | "last20" | "all";

export const PROGRESS_RANGES: readonly { key: ProgressRange; label: string }[] =
  [
    { key: "today", label: "Today" },
    { key: "7d", label: "7 days" },
    { key: "last20", label: "Last 20" },
    { key: "all", label: "All time" },
  ];

export interface ProgressShot {
  readonly createdAt: number;
  readonly score: ShotScore;
}

const DAY_MS = 86_400_000;

/** Local day start (ms). */
export function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** The range's shots, oldest first. */
export function inRange(
  shots: readonly ProgressShot[],
  range: ProgressRange,
  now: number,
): ProgressShot[] {
  const sorted = [...shots].sort((a, b) => a.createdAt - b.createdAt);
  switch (range) {
    case "today":
      return sorted.filter((s) => s.createdAt >= dayStart(now));
    case "7d":
      return sorted.filter((s) => s.createdAt >= dayStart(now) - 6 * DAY_MS);
    case "last20":
      return sorted.slice(-20);
    case "all":
      return sorted;
  }
}

const mean = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const round1 = (n: number | null) =>
  n === null ? null : Math.round(n * 10) / 10;

export interface TrendPoint {
  /** Shot time, or the day's start. */
  readonly t: number;
  readonly label: string;
  readonly form: number | null;
  readonly timing: number | null;
  readonly shots: number;
}

export interface ProgressItem {
  readonly id: string;
  readonly label: string;
  /** Shots it was measured on. */
  readonly measured: number;
  /** Share of those in zone (0..1). */
  readonly inZone: number;
}

export interface ImprovedItem extends ProgressItem {
  /** In-zone share in the first half of the range. */
  readonly was: number;
}

export interface FaultRate {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly of: number;
  readonly rate: number;
}

export interface ProgressSummary {
  readonly range: ProgressRange;
  readonly shotCount: number;
  readonly dayCount: number;
  /** The average Form and Timing /100 (null: nothing measured). */
  readonly form: number | null;
  readonly timing: number | null;
  /** Change in each average over the range (null: not enough data). */
  readonly change: {
    readonly form: number | null;
    readonly timing: number | null;
  };
  /** "since Nov 21" / "second half vs first". */
  readonly changeNote: string;
  readonly trendBy: "shot" | "day";
  readonly trend: readonly TrendPoint[];
  readonly leastConsistent: readonly ProgressItem[];
  readonly mostImproved: readonly ImprovedItem[];
  readonly faults: readonly FaultRate[];
}

const fmtDay = (t: number) =>
  new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const fmtTime = (t: number) =>
  new Date(t).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

/** Each check's in-zone result on a shot (null: not measured). */
function itemResults(
  s: ShotScore,
): { id: string; label: string; ok: boolean }[] {
  const out: { id: string; label: string; ok: boolean }[] = [];
  for (const r of s.form.standards) {
    if (r.score === null) continue;
    const k = parseCheckKey(r.id)?.keyframe;
    const name = STANDARD_NAME[r.id] ?? r.name;
    out.push({
      id: r.id,
      label: k ? `${name}, at ${KEYFRAME_NAME[k].toLowerCase()}` : name,
      ok: r.score === 0,
    });
  }
  return out;
}

function tally(shots: readonly ProgressShot[]) {
  const m = new Map<string, { label: string; n: number; ok: number }>();
  for (const s of shots)
    for (const it of itemResults(s.score)) {
      const e = m.get(it.id) ?? { label: it.label, n: 0, ok: 0 };
      e.n++;
      if (it.ok) e.ok++;
      m.set(it.id, e);
    }
  return m;
}

/** Fewest shots an item needs in each half to count as improved. */
export const MIN_MEASURED = 3;

export function summarizeProgress(
  all: readonly ProgressShot[],
  range: ProgressRange,
  now: number,
): ProgressSummary {
  const shots = inRange(all, range, now);
  const formOf = (s: ProgressShot) => s.score.scores.form;
  const timingOf = (s: ProgressShot) => s.score.scores.timing;
  const avg = (
    xs: readonly ProgressShot[],
    f: (s: ProgressShot) => number | null,
  ) => mean(xs.map(f).filter((n): n is number => n !== null));

  const days = [...new Set(shots.map((s) => dayStart(s.createdAt)))].sort(
    (a, b) => a - b,
  );
  const trendBy = range === "today" || range === "last20" ? "shot" : "day";
  const trend: TrendPoint[] =
    trendBy === "shot"
      ? shots.map((s) => ({
          t: s.createdAt,
          label: fmtTime(s.createdAt),
          form: round1(formOf(s)),
          timing: round1(timingOf(s)),
          shots: 1,
        }))
      : days.map((d) => {
          const on = shots.filter((s) => dayStart(s.createdAt) === d);
          return {
            t: d,
            label: fmtDay(d),
            form: round1(avg(on, formOf)),
            timing: round1(avg(on, timingOf)),
            shots: on.length,
          };
        });

  // Change: last day vs first (per day), second half vs first (per shot).
  const half = Math.floor(shots.length / 2);
  const first = shots.slice(0, half);
  const second = shots.slice(shots.length - half);
  const diff = (a: number | null, b: number | null) =>
    a === null || b === null ? null : round1(b - a);
  let change: ProgressSummary["change"];
  let changeNote: string;
  if (trendBy === "day") {
    const a = trend[0];
    const b = trend.at(-1);
    change = {
      form: trend.length > 1 ? diff(a!.form, b!.form) : null,
      timing: trend.length > 1 ? diff(a!.timing, b!.timing) : null,
    };
    changeNote = trend.length > 1 ? `since ${a!.label}` : "one day so far";
  } else {
    const halves = (f: (s: ProgressShot) => number | null) =>
      half >= 2 ? diff(avg(first, f), avg(second, f)) : null;
    change = { form: halves(formOf), timing: halves(timingOf) };
    changeNote =
      half >= 2 ? "second half vs first" : "too few shots to compare";
  }

  const t = tally(shots);
  const leastConsistent: ProgressItem[] = [...t.entries()]
    .filter(([, e]) => e.ok < e.n)
    .map(([id, e]) => ({
      id,
      label: e.label,
      measured: e.n,
      inZone: e.ok / e.n,
    }))
    .sort((a, b) => a.inZone - b.inZone || b.measured - a.measured)
    .slice(0, 3);

  const t1 = tally(first);
  const t2 = tally(second);
  const mostImproved: ImprovedItem[] = [];
  for (const [id, b] of t2) {
    const a = t1.get(id);
    if (!a || a.n < MIN_MEASURED || b.n < MIN_MEASURED) continue;
    const was = a.ok / a.n;
    const now2 = b.ok / b.n;
    if (now2 - was >= 0.15)
      mostImproved.push({
        id,
        label: b.label,
        measured: b.n,
        inZone: now2,
        was,
      });
  }
  mostImproved.sort((a, b) => b.inZone - b.was - (a.inZone - a.was));

  const faults: FaultRate[] = [];
  const ids = shots[0]?.score.form.faults.map((f) => f.id) ?? [];
  for (const id of ids) {
    let count = 0;
    let of = 0;
    let label = id as string;
    for (const s of shots) {
      const f = s.score.form.faults.find((x) => x.id === id);
      if (!f || f.fails === null) continue;
      label = `${f.name}, at ${KEYFRAME_NAME[f.keyframe].toLowerCase()}`;
      of++;
      if (f.fails) count++;
    }
    if (count > 0) faults.push({ id, label, count, of, rate: count / of });
  }
  faults.sort((a, b) => b.rate - a.rate);

  return {
    range,
    shotCount: shots.length,
    dayCount: days.length,
    form: round1(avg(shots, formOf)),
    timing: round1(avg(shots, timingOf)),
    change,
    changeNote,
    trendBy,
    trend,
    leastConsistent,
    mostImproved: mostImproved.slice(0, 3),
    faults,
  };
}

/** The trend chart's text description (for screen readers). */
export function trendDescription(p: ProgressSummary): string {
  const pts = p.trend;
  if (pts.length === 0) return "No shots in this range.";
  const unit = p.trendBy === "shot" ? "Per-shot scores" : "Daily averages";
  const span =
    p.trendBy === "shot"
      ? `${pts.length} shot${pts.length === 1 ? "" : "s"}`
      : `${pts.length} day${pts.length === 1 ? "" : "s"}`;
  const move = (name: string, f: (x: TrendPoint) => number | null) => {
    const v = pts.map(f).filter((n): n is number => n !== null);
    if (v.length === 0) return `${name} not measured`;
    const a = Math.round(v[0]!);
    const b = Math.round(v.at(-1)!);
    return v.length === 1
      ? `${name} ${a}`
      : `${name} ${b > a ? "rose" : b < a ? "fell" : "held"} from ${a} to ${b}`;
  };
  return `${unit} over ${span}: ${move("Form", (x) => x.form)}; ${move("Timing", (x) => x.timing)}.`;
}
