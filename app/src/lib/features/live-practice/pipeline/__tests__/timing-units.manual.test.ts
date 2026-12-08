/**
 * Timing in % of the shot vs ms (manual: TIMING_REPORT=<out.md> npx vitest
 * run timing-units), from the metric cache.
 *
 * For every validation shot: each sequencing timing in ms against the old ms
 * zones, and in % of the shot against the converted zones, two rulers side by
 * side:
 * - A (shipped): deepest knee bend → arm extended;
 * - B (legs only): deepest knee bend → legs straight. It doesn't move with
 *   the hands' timing; its zones are converted at the pros' typical B span.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { it } from "vitest";
import {
  scoreSequencingCheck,
  type KeyframeTargets,
  type SequencingCheck,
  type SequencingZone,
} from "basketball-shot-analysis";
import { loadMetricCache, type CachedShot } from "./metric-cache";

const OUT = process.env.TIMING_REPORT;
const targets = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;

const CHECKS = ["seq.set_point", "seq.release", "seq.dip", "seq.rise"] as const;
type Id = (typeof CHECKS)[number];
/** The ms zones before the conversion (set point was already %). */
const OLD_MS: Partial<Record<Id, [number, number, number]>> = {
  "seq.release": [-400, 30, 40],
  "seq.dip": [-300, 100, 100],
  "seq.rise": [-250, 30, 50],
};

interface Timing {
  ms: number | null;
  pctA: number | null;
  pctB: number | null;
  check: SequencingCheck;
}
interface ShotTiming {
  shot: CachedShot;
  spanA: number | null;
  spanB: number | null;
  t: Record<Id, Timing>;
  holdPct: number | null;
}

function timings(shot: CachedShot): ShotTiming {
  const c = shot.keyframes.sequencing!.checks as Record<Id, SequencingCheck>;
  // ms per source frame, from any check with both frames apart.
  let msPerFrame: number | null = null;
  for (const id of CHECKS) {
    const x = c[id];
    if (
      x.offsetMs !== null &&
      x.handFrame !== null &&
      x.legFrame !== null &&
      Math.abs(x.handFrame - x.legFrame) > 0.5
    ) {
      msPerFrame = x.offsetMs / (x.handFrame - x.legFrame);
      break;
    }
  }
  let spanA: number | null = null;
  for (const id of CHECKS) {
    const x = c[id];
    if (x.offsetMs !== null && x.offsetPct && Math.abs(x.offsetMs) > 1) {
      spanA = (100 * x.offsetMs) / x.offsetPct;
      break;
    }
  }
  const deep = c["seq.rise"].legFrame;
  const straight = c["seq.release"].legFrame;
  const spanB =
    msPerFrame !== null && deep !== null && straight !== null && straight > deep
      ? (straight - deep) * msPerFrame
      : null;
  const t = {} as Record<Id, Timing>;
  for (const id of CHECKS) {
    const x = c[id];
    t[id] = {
      ms: x.offsetMs,
      pctA: x.offsetPct,
      pctB:
        x.offsetMs === null || spanB === null
          ? null
          : (100 * x.offsetMs) / spanB,
      check: x,
    };
  }
  const hold = shot.keyframes.checks["setPoint.hold"];
  return {
    shot,
    spanA,
    spanB,
    t,
    holdPct: hold && hold.reliable ? hold.value : null,
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

function verdict(
  check: SequencingCheck,
  zone: SequencingZone,
  value: number | null,
): string {
  if (value === null) return "–";
  // Score the value in the zone's unit (offsetPct carries the ruler's %).
  const s = scoreSequencingCheck(
    zone.unit === "pct"
      ? { ...check, offsetPct: value }
      : { ...check, offsetMs: value },
    zone,
  );
  if (s.score === null) return "–";
  if (s.score === 0) return "in";
  if (s.outOfSequence) return "**out of seq**";
  return value < zone.passMin ? "early" : "late";
}

const n0 = (x: number | null) => (x === null ? "–" : x.toFixed(0));

it.skipIf(!OUT)("timing units report", () => {
  const { shots, remeasured } = loadMetricCache(targets);
  const rows = shots.map(timings);
  const pros = rows.filter((r) => r.shot.group === "pro");
  const perPro = (f: (r: ShotTiming) => number | null) =>
    median(
      [...new Set(pros.map((r) => r.shot.player))].flatMap((p) => {
        const v = pros
          .filter((r) => r.shot.player === p)
          .map(f)
          .filter((x): x is number => x !== null);
        return v.length ? [median(v)] : [];
      }),
    );
  const typA = perPro((r) => r.spanA);
  const typB = perPro((r) => r.spanB);
  const zoneA = (id: Id) => targets.sequencing![id]! as SequencingZone;
  const zoneMs = (id: Id): SequencingZone | null => {
    const z = OLD_MS[id];
    return z
      ? { ...zoneA(id), passMin: z[0], passMax: z[1], ramp: z[2], unit: "ms" }
      : null;
  };
  /** Ruler B's zone: the ms zone at the pros' typical B span (set point: A's % at typical A). */
  const zoneB = (id: Id): SequencingZone => {
    const a = zoneA(id);
    const toB = (pctA: number) => (pctA * typA) / typB;
    return {
      ...a,
      passMin: Math.round(toB(a.passMin)),
      passMax: Math.round(toB(a.passMax)),
      ramp: Math.round(toB(a.ramp)),
    };
  };

  const L: string[] = [
    "# Timing as % of the shot: validation",
    "",
    "Generated by `TIMING_REPORT=<out.md> npx vitest run timing-units` (app/) from the metric cache.",
    `Re-measured this run: ${remeasured.length ? remeasured.length + " sources" : "none (cache hit)"}.`,
    "",
    "Two rulers for the % (the shot = 100 %):",
    "",
    "- **A, shipped:** deepest knee bend → arm extended. Pros' typical span (median of each pro's median): " +
      `${typA.toFixed(0)} ms.`,
    "- **B, legs only:** deepest knee bend → legs straight. Doesn't move when the hands are early or late. " +
      `Pros' typical span: ${typB.toFixed(0)} ms.`,
    "",
    "Zones: ms = before the conversion; A = shipped % zones (the ms zones at the typical A span); B = the same zones at the typical B span.",
    "",
    "| Check | ms zone | A zone (%) | B zone (%) |",
    "|---|---|---|---|",
  ];
  for (const id of CHECKS) {
    const m = zoneMs(id);
    const a = zoneA(id);
    const b = zoneB(id);
    L.push(
      `| ${id} | ${m ? `${m.passMin} to ${m.passMax} (ramp ${m.ramp})` : "(was already %)"} | ${a.passMin} to ${a.passMax} (ramp ${a.ramp}) | ${b.passMin} to ${b.passMax} (ramp ${b.ramp}) |`,
    );
  }

  // Shot spans per group.
  L.push(
    "",
    "## Shot speed (span, ms)",
    "",
    "| Player | Shots | A span: median (min–max) | B span: median (min–max) |",
    "|---|---|---|---|",
  );
  const groupOf = (r: ShotTiming) =>
    r.shot.group === "fault-clip"
      ? `${r.shot.player}: ${r.shot.fault}`
      : r.shot.player;
  const span = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length
      ? `${median(v).toFixed(0)} (${Math.min(...v).toFixed(0)}–${Math.max(...v).toFixed(0)})`
      : "–";
  };
  for (const g of [...new Set(rows.map(groupOf))]) {
    const gr = rows.filter((r) => groupOf(r) === g);
    L.push(
      `| ${g} | ${gr.length} | ${span(gr.map((r) => r.spanA))} | ${span(gr.map((r) => r.spanB))} |`,
    );
  }

  // Verdict changes.
  const flips: string[] = [];
  for (const id of CHECKS) {
    for (const r of rows) {
      const x = r.t[id];
      const m = zoneMs(id);
      const before = m
        ? verdict(x.check, m, x.ms)
        : verdict(x.check, zoneA(id), x.pctA);
      const a = verdict(x.check, zoneA(id), x.pctA);
      const b = verdict(x.check, zoneB(id), x.pctB);
      if (before !== a || a !== b)
        flips.push(
          `| ${r.shot.id} | ${id} | ${n0(x.ms)} ms: ${m ? before : "(%)"} | ${n0(x.pctA)} %: ${a} | ${n0(x.pctB)} %: ${b} |`,
        );
    }
  }
  L.push(
    "",
    "## Verdicts that change",
    "",
    "Every shot and check whose verdict differs between ms, ruler A and ruler B (`in`, `early`, `late`, `out of seq`).",
    "",
    "| Shot | Check | ms | A | B |",
    "|---|---|---|---|---|",
    ...(flips.length ? flips : ["| (none) | | | | |"]),
  );

  // Every shot.
  L.push(
    "",
    "## Every shot",
    "",
    "Each timing as ms / A % / B %, with the A verdict when not `in`. Hold at set point: % of the shot (A ruler), and the seconds it was before.",
    "",
    "| Shot | A span | B span | Set point | Release | Dip | Rise | Hold |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const r of rows) {
    const cell = (id: Id) => {
      const x = r.t[id];
      const v = verdict(x.check, zoneA(id), x.pctA);
      return `${n0(x.ms)} / ${n0(x.pctA)} / ${n0(x.pctB)}${v !== "in" && v !== "–" ? ` ${v}` : ""}`;
    };
    const holdS =
      r.holdPct === null || r.spanA === null
        ? null
        : (r.holdPct * r.spanA) / 100 / 1000;
    L.push(
      `| ${r.shot.id} | ${n0(r.spanA)} | ${n0(r.spanB)} | ${cell("seq.set_point")} | ${cell("seq.release")} | ${cell("seq.dip")} | ${cell("seq.rise")} | ${r.holdPct === null ? "–" : `${r.holdPct.toFixed(0)} % (${holdS!.toFixed(2)} s)`} |`,
    );
  }
  writeFileSync(OUT!, L.join("\n") + "\n");
});
