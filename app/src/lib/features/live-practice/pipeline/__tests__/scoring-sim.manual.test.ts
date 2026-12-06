/**
 * Scoring experiment (manual: SCORING_SIM=<out.md> npx vitest run scoring-sim):
 * today's scores next to proposed ones, from the metric cache — nothing in
 * the app changes.
 *
 * Proposed item score (0–100):
 * - inside the ideal band: 100;
 * - between the ideal band and the zone edge: falls linearly to 80;
 * - outside the zone: 80 − 10 per ramp outside, floor 0;
 * - out of sequence: at most 40; a failing fault: 40.
 * Proposed tab: 0.5 × mean + 0.5 × worst item (WORST_WEIGHT).
 *
 * Ideal bands (SCORING_BANDS): "pros" (default) = the pros' 20th–80th
 * percentile, each pro weighted equally (a shot weighs 1 / that pro's shots),
 * values a reviewer flagged as wrong left out, clamped to the zone; ball path
 * is one-sided (closer to the body is never worse). "manual" = the
 * hand-picked bands below.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import type { KeyframeTargets } from "basketball-shot-analysis";
import {
  itemPoints,
  scoreShot,
  type ShotScore,
} from "$lib/features/scoring/feedback/score";
import { RED_SCORE } from "basketball-shot-analysis";
import { ROOT, loadMetricCache, type CachedShot } from "./metric-cache";

const OUT = process.env.SCORING_SIM;
const targets = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;

const EDGE_SCORE = 80;
const PER_RAMP = 10;
const RED_ITEM = 40;
const WORST_WEIGHT = 0.5;
const BANDS_MODE = process.env.SCORING_BANDS ?? "pros";
const PRO_PCT: [number, number] = [0.2, 0.8];
const coachRef = JSON.parse(
  readFileSync(join(ROOT, "reference-data/coach-reference.json"), "utf8"),
) as { shots: { id: string; excluded: Record<string, string> }[] };
const excludedOf = new Map(coachRef.shots.map((x) => [x.id, x.excluded]));

interface Band {
  label: string;
  ideal: [number, number];
  /** A narrower zone than today's, for this experiment only. */
  zone?: [number, number];
  /** Only the high side has an ideal edge (low = the zone's minimum). */
  oneSided?: boolean;
}
const BANDS: Record<string, Band> = {
  "seq.set_point": { label: "Set point vs leg drive (% of shot)", ideal: [-25, 15] },
  "seq.release": { label: "Release vs legs straight (ms)", ideal: [-300, 0] },
  "load.load_depth": { label: "Load depth", ideal: [0.72, 0.84] },
  "load.hips_over_knees": { label: "Hips over knees", ideal: [-0.8, -0.35] },
  "rise.ball_path": { label: "Ball path at rise", ideal: [-3, 0.65], oneSided: true },
  "setPoint.hand_height": { label: "Set point hand height", ideal: [-0.3, 0.3] },
  "setPoint.elbow_bend": { label: "Set point elbow bend (°)", ideal: [55, 90] },
  "release.elbow_bend": { label: "Release elbow bend (°)", ideal: [150, 170] },
  "release.back": { label: "Lean at release (°)", ideal: [-2, 6], zone: [-5, 15] },
};

interface Zone {
  passMin: number;
  passMax: number;
  ramp: number;
}
function zoneOf(id: string): Zone {
  const b = BANDS[id];
  let z: Zone;
  if (id.startsWith("seq.")) {
    const s = targets.sequencing![id]!;
    z = { passMin: s.passMin, passMax: s.passMax, ramp: s.ramp };
  } else {
    const o = targets.checks[id]!.override as {
      passMin: number;
      passMax: number;
      rampSd: number;
    };
    z = { passMin: o.passMin, passMax: o.passMax, ramp: o.rampSd };
  }
  return b?.zone ? { ...z, passMin: b.zone[0], passMax: b.zone[1] } : z;
}

/** Proposed item score, 0–100. */
export function gradedItem(v: number, z: Zone, ideal: [number, number]): number {
  const [iMin, iMax] = [
    Math.max(ideal[0], z.passMin),
    Math.min(ideal[1], z.passMax),
  ];
  if (v < z.passMin)
    return Math.max(0, EDGE_SCORE - (PER_RAMP * (z.passMin - v)) / z.ramp);
  if (v > z.passMax)
    return Math.max(0, EDGE_SCORE - (PER_RAMP * (v - z.passMax)) / z.ramp);
  const span = 100 - EDGE_SCORE;
  if (v < iMin) return 100 - (span * (iMin - v)) / (iMin - z.passMin);
  if (v > iMax) return 100 - (span * (v - iMax)) / (z.passMax - iMax);
  return 100;
}

interface Item {
  id: string;
  value: number;
  /** Today's item points × 10 (0–100). */
  now: number;
  /** Proposed, 0–100. */
  graded: number;
}

function items(s: ShotScore): { seq: Item[]; form: Item[] } {
  const seq = s.sequencing.items
    .filter((q) => q.score !== null && q.value !== null)
    .map((q) => {
      const z = zoneOf(q.id);
      let g = gradedItem(q.value!, z, BANDS[q.id]!.ideal);
      if (q.outOfSequence) g = Math.min(g, RED_ITEM);
      return { id: q.id, value: q.value!, now: itemPoints(q.score!) * 10, graded: g };
    });
  const form = [
    ...s.form.standards
      .filter((r) => r.score !== null && r.value !== null)
      .map((r) => ({
        id: r.id,
        value: r.value!,
        now: itemPoints(r.score!) * 10,
        graded: gradedItem(r.value!, zoneOf(r.id), BANDS[r.id]!.ideal),
      })),
    ...s.form.faults
      .filter((f) => f.fails)
      .map((f) => ({
        id: `fault.${f.id}`,
        value: f.value ?? 0,
        now: itemPoints(RED_SCORE) * 10,
        graded: RED_ITEM,
      })),
  ];
  return { seq, form };
}

/** Weighted percentile (weights need not sum to 1). */
function wpct(xs: { v: number; w: number }[], p: number): number {
  const s = [...xs].sort((a, b) => a.v - b.v);
  const total = s.reduce((a, x) => a + x.w, 0);
  // Midpoint rule: each value sits at the middle of its weight.
  let acc = 0;
  const pts = s.map((x) => {
    const at = (acc + x.w / 2) / total;
    acc += x.w;
    return { at, v: x.v };
  });
  if (p <= pts[0]!.at) return pts[0]!.v;
  for (let i = 1; i < pts.length; i++)
    if (p <= pts[i]!.at) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      return a.v + ((b.v - a.v) * (p - a.at)) / (b.at - a.at);
    }
  return pts.at(-1)!.v;
}

/** Each scored item's value, by id (null: not measured). */
function valuesOf(s: ShotScore): Map<string, number> {
  const m = new Map<string, number>();
  for (const q of s.sequencing.items)
    if (q.score !== null && q.value !== null) m.set(q.id, q.value);
  for (const r of s.form.standards)
    if (r.score !== null && r.value !== null) m.set(r.id, r.value);
  return m;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r1 = (x: number) => Math.round(x * 10) / 10;
function tab(xs: number[], worst: number): number | null {
  if (xs.length === 0) return null;
  return r1((1 - worst) * mean(xs) + worst * Math.min(...xs));
}

interface Scores {
  now: number | null;
  worstOnly: number | null;
  gradedOnly: number | null;
  proposed: number | null;
}
function variants(xs: Item[], app: number | null): Scores {
  const now = xs.map((x) => x.now);
  const g = xs.map((x) => x.graded);
  return {
    now: app,
    worstOnly: tab(now, WORST_WEIGHT),
    gradedOnly: tab(g, 0),
    proposed: tab(g, WORST_WEIGHT),
  };
}

interface Row {
  shot: CachedShot;
  seq: Scores;
  form: Scores;
  items: Item[];
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo]! + (s[Math.ceil(i)]! - s[lo]!) * (i - lo);
};
const f = (x: number) =>
  Math.abs(x) >= 10 ? x.toFixed(0) : Math.abs(x) >= 1 ? x.toFixed(1) : x.toFixed(2);
const sc = (x: number | null) => (x === null ? "–" : x.toFixed(0));
const stat = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  if (v.length === 0) return "–";
  return `${mean(v).toFixed(0)} (${Math.min(...v).toFixed(0)}–${Math.max(...v).toFixed(0)})`;
};

it.skipIf(!OUT)("scoring simulation", () => {
  const scored = loadMetricCache(targets).shots.map((shot) => ({
    shot,
    s: scoreShot(shot.keyframes, targets),
  }));
  if (BANDS_MODE === "pros") {
    const pros = scored.filter((x) => x.shot.group === "pro");
    const perPlayer = new Map<string, number>();
    for (const x of pros)
      perPlayer.set(x.shot.player, (perPlayer.get(x.shot.player) ?? 0) + 1);
    for (const [id, b] of Object.entries(BANDS)) {
      const xs = pros.flatMap((x) => {
        const v = valuesOf(x.s).get(id);
        if (v === undefined || id in (excludedOf.get(x.shot.id) ?? {}))
          return [];
        return [{ v, w: 1 / perPlayer.get(x.shot.player)! }];
      });
      const z = zoneOf(id);
      const lo = b.oneSided ? z.passMin : wpct(xs, PRO_PCT[0]);
      const hi = wpct(xs, PRO_PCT[1]);
      b.ideal = [
        Math.min(Math.max(lo, z.passMin), z.passMax),
        Math.max(Math.min(hi, z.passMax), z.passMin),
      ];
    }
  }
  const rows: Row[] = scored.map(({ shot, s }) => {
    const it = items(s);
    const seq = variants(it.seq, s.sequencing.score);
    const form = variants(it.form, s.form.score);
    // Today's formula, recomputed from the items, matches the app.
    expect(tab(it.seq.map((x) => x.now), 0)).toBe(s.sequencing.score);
    expect(tab(it.form.map((x) => x.now), 0)).toBe(s.form.score);
    return { shot, seq, form, items: [...it.seq, ...it.form] };
  });

  const L: string[] = [
    "# Scoring experiment: graded zones and worst-item weighting",
    "",
    "Generated by `SCORING_SIM=<out.md> npx vitest run scoring-sim` (app/) from",
    "the metric cache (`reference-data/metric-cache.json`). Nothing in the app",
    "changed: this compares today's scores with proposed ones.",
    "",
    "- **Now**: the app today. An item in its zone scores 10/10; outside, 10 − ⌈ramps out⌉; a tab is the mean × 10.",
    "- **Worst only**: today's items, tab = ½ mean + ½ worst item.",
    `- **Graded only**: graded items (ideal band 100, falling to ${EDGE_SCORE} at the zone edge, then −${PER_RAMP} per ramp outside; out of sequence or a failing fault ${RED_ITEM}), tab = mean.`,
    "- **Proposed**: graded items, tab = ½ mean + ½ worst item.",
    "",
    "## Ideal bands used",
    "",
    BANDS_MODE === "pros"
      ? "Ideal = the pros' 20th–80th percentile, each pro weighted equally, flagged-wrong values left out (ball path: high side only). Pros' middle half (25th–75th, unweighted) and range for comparison. Lean's zone is narrowed to −5° to 15° in this experiment."
      : "Hand-picked ideal bands, with the pros' middle half (25th–75th percentile) and range for comparison. Lean's zone is narrowed to −5° to 15° in this experiment.",
    "",
    "| Item | Zone | Ideal | Pros middle half | Pros range |",
    "|---|---|---|---|---|",
  ];
  const pros = rows.filter((r) => r.shot.group === "pro");
  for (const [id, b] of Object.entries(BANDS)) {
    const z = zoneOf(id);
    const vs = pros.flatMap((r) => r.items.filter((x) => x.id === id).map((x) => x.value));
    L.push(
      `| ${b.label} | ${f(z.passMin)} to ${f(z.passMax)} | ${f(b.ideal[0])} to ${f(b.ideal[1])} | ${f(pct(vs, 0.25))} to ${f(pct(vs, 0.75))} | ${f(Math.min(...vs))} to ${f(Math.max(...vs))} |`,
    );
  }

  const groupOf = (r: Row) =>
    r.shot.group === "fault-clip" ? `${r.shot.player}: ${r.shot.fault}` : r.shot.player;
  const section = (title: string, rs: Row[]) => {
    L.push(
      "",
      `## ${title}`,
      "",
      "Mean (min–max) per player.",
      "",
      "| Player | Shots | Seq now | Seq worst only | Seq graded only | **Seq proposed** | Form now | Form worst only | Form graded only | **Form proposed** |",
      "|---|---|---|---|---|---|---|---|---|---|",
    );
    for (const g of [...new Set(rs.map(groupOf))]) {
      const gr = rs.filter((r) => groupOf(r) === g);
      const col = (k: keyof Scores, t: "seq" | "form") => stat(gr.map((r) => r[t][k]));
      L.push(
        `| ${g} | ${gr.length} | ${col("now", "seq")} | ${col("worstOnly", "seq")} | ${col("gradedOnly", "seq")} | **${col("proposed", "seq")}** | ${col("now", "form")} | ${col("worstOnly", "form")} | ${col("gradedOnly", "form")} | **${col("proposed", "form")}** |`,
      );
    }
  };
  section("Pros, youth and me (clip 7)", rows.filter(
    (r) => r.shot.group !== "fault-clip" || r.shot.id.startsWith("clip-7 #"),
  ));
  section("My fault clips (every rep)", rows.filter((r) => r.shot.group === "fault-clip"));

  // Where the points go: 100 − tab = ½ Σ(100 − item) / n + ½ (100 − worst).
  const lossSection = (t: "seq" | "form", title: string) => {
    const per = (rs: Row[]) => {
      const loss = new Map<string, number>();
      const worstCount = new Map<string, number>();
      for (const r of rs) {
        const xs = r.items.filter((x) =>
          t === "seq" ? x.id.startsWith("seq.") : !x.id.startsWith("seq."),
        );
        if (xs.length === 0) continue;
        const w = xs.reduce((a, b) => (b.graded < a.graded ? b : a));
        for (const x of xs) {
          let l = ((1 - WORST_WEIGHT) * (100 - x.graded)) / xs.length;
          if (x === w) l += WORST_WEIGHT * (100 - x.graded);
          loss.set(x.id, (loss.get(x.id) ?? 0) + l / rs.length);
        }
        if (w.graded < 99.95) worstCount.set(w.id, (worstCount.get(w.id) ?? 0) + 1);
      }
      return { loss, worstCount };
    };
    const ids = [...new Set(rows.flatMap((r) => r.items.map((x) => x.id)))].filter(
      (id) => (t === "seq" ? id.startsWith("seq.") : !id.startsWith("seq.")),
    );
    L.push(
      "",
      `## ${title}: where the points go (proposed)`,
      "",
      "Average points lost per shot to each item (they add up to 100 − the average score), and in brackets how many shots it was the worst item on.",
      "",
      `| Group | Shots | Lost | ${ids.join(" | ")} |`,
      `|---|---|---|${ids.map(() => "---").join("|")}|`,
    );
    const groups: [string, Row[]][] = [
      ["Pros", rows.filter((r) => r.shot.group === "pro")],
      ...[...new Set(rows.filter((r) => r.shot.group === "pro").map((r) => r.shot.player))].map(
        (p) => [`  ${p}`, rows.filter((r) => r.shot.player === p)] as [string, Row[]],
      ),
      ["Youth", rows.filter((r) => r.shot.group === "youth")],
      ["Me, clip 7 (clean)", rows.filter((r) => r.shot.id.startsWith("clip-7 #"))],
      ["Me, fault clips 1–5", rows.filter((r) => /^clip-[1-5] #/.test(r.shot.id))],
    ];
    for (const [g, rs] of groups) {
      const { loss, worstCount } = per(rs);
      const total = [...loss.values()].reduce((a, b) => a + b, 0);
      L.push(
        `| ${g} | ${rs.length} | ${total.toFixed(1)} | ${ids
          .map((id) => `${(loss.get(id) ?? 0).toFixed(1)} (${worstCount.get(id) ?? 0})`)
          .join(" | ")} |`,
      );
    }
  };
  lossSection("seq", "Sequencing");
  lossSection("form", "Form");

  L.push(
    "",
    "## Per shot",
    "",
    "Seq and Form: now → proposed. Items below 100 under the proposal (worst first), with the item's proposed score; `*` = outside today's zone (spoken today).",
    "",
    "| Shot | Seq | Form | Items costing points |",
    "|---|---|---|---|",
  );
  for (const r of rows) {
    const cost = r.items
      .filter((x) => x.graded < 99.95)
      .sort((a, b) => a.graded - b.graded)
      .map((x) => `${x.id} ${f(x.value)} → ${x.graded.toFixed(0)}${x.now < 100 ? "*" : ""}`)
      .join("; ");
    L.push(
      `| ${r.shot.id} | ${sc(r.seq.now)} → ${sc(r.seq.proposed)} | ${sc(r.form.now)} → ${sc(r.form.proposed)} | ${cost || "all ideal"} |`,
    );
  }
  writeFileSync(OUT!, L.join("\n") + "\n");
});
