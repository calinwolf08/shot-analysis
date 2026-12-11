/**
 * Energy-transfer experiment (docs/movement-analysis.md, "Efficiency"),
 * offline only: nothing here changes the app.
 *
 * Adds candidate efficiency checks (from movement_features.py) to the app's
 * scoring, using the app's own point rules, and ranks the validation players
 * under several variants. Run movement_features.py first.
 *
 *   npx tsx --tsconfig tools/tune/tsconfig.json scripts/analysis/efficiency_rank.ts
 *
 * Writes reference-data/out/movement/efficiency.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { itemPoints, shotScore, type ScoringParams } from "$lib/features/scoring/feedback/score";
import type { KeyframeTargets } from "basketball-shot-analysis";
import {
  paramsFromTargets,
  scoreAll,
  scoringOf,
  type TuneParams,
  type TuneShot,
} from "../../tools/tune/model";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "..", "..");
const OUT = join(ROOT, "reference-data", "out", "movement");
const targets = JSON.parse(
  readFileSync(join(ROOT, "app/static/reference/live-targets-keyframes.json"), "utf8"),
) as KeyframeTargets;
const cache = JSON.parse(readFileSync(join(ROOT, "reference-data/metric-cache.json"), "utf8")) as {
  sources: Record<string, { shots: (TuneShot & { inBands?: false })[] }>;
};
type Row = Record<string, number | string | null> & { id: string; source: string };
const feats = JSON.parse(readFileSync(join(OUT, "features.json"), "utf8")) as Row[];
const featOf = new Map(feats.map((r) => [`${r.source}|${r.id}`, r]));

interface Shot extends TuneShot {
  readonly source: string;
}
const shots: Shot[] = Object.entries(cache.sources).flatMap(([source, s]) =>
  s.shots.map((x) => ({ ...x, source })),
);

/** A candidate efficiency check: zone, ramp (one step of the 0–10 scale) and ideal band. */
interface EffCheck {
  readonly id: string;
  readonly name: string;
  readonly feature: string;
  readonly passMin: number;
  readonly passMax: number;
  readonly ramp: number;
  readonly ideal: readonly [number, number];
}

export const EFF: readonly EffCheck[] = [
  {
    // Knee's fastest straightening → elbow's fastest straightening. The arm
    // should go while the legs are still driving, not after they finish.
    id: "eff.legs_to_arm",
    name: "Legs-to-arm delay (ms)",
    feature: "lagms.knee->elbow",
    passMin: -40,
    passMax: 250,
    ramp: 30,
    ideal: [30, 180],
  },
  {
    // Hip upward speed at Release / its peak: release on the way up or at the top.
    id: "eff.rising_at_release",
    name: "Body still rising at release",
    feature: "eff.hip_rise_at_release",
    passMin: -0.3,
    passMax: 1.5,
    ramp: 0.1,
    ideal: [0, 1.5],
  },
  {
    // Slowest upward wrist speed in the lift / its peak: the ball never drops back.
    id: "eff.continuous_lift",
    name: "Continuous lift",
    feature: "eff.lift_continuity",
    passMin: -0.35,
    passMax: 1,
    ramp: 0.1,
    ideal: [0, 1],
  },
];

/** Forearm angle at Release (0 = wrist over elbow): tried as an extra, see the report. */
const FOREARM: EffCheck = {
  id: "eff.forearm_at_release",
  name: "Forearm at release (°)",
  feature: "eff.forearm_tilt_at_release",
  passMin: 5,
  passMax: 45,
  ramp: 5,
  ideal: [15, 32],
};

function effPoints(c: EffCheck, shot: Shot, sc: ScoringParams): number | null {
  const v = featOf.get(`${shot.source}|${shot.id}`)?.[c.feature];
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const out = v < c.passMin ? c.passMin - v : v > c.passMax ? v - c.passMax : 0;
  return itemPoints(
    { id: c.id, value: v, score: out / c.ramp, passMin: c.passMin, passMax: c.passMax },
    { ...sc, ideal: { ...sc.ideal, [c.id]: c.ideal } },
  );
}

const app = paramsFromTargets(targets);
const set = (p: TuneParams, id: string, w: Partial<TuneParams["checks"][string]>): TuneParams => ({
  ...p,
  checks: { ...p.checks, [id]: { ...p.checks[id]!, ...w } },
});
const noDepthCap = set(app, "load.load_depth", { passMax: 1.0, ideal: [0.77, 1.0] });
const energyIdeal = set(
  set(set(noDepthCap, "arrival.leg_drive", { ideal: [15, 45] }), "setPoint.leg_drive", { ideal: [50, 75] }),
  "setPoint.hold",
  { ideal: [0, 8] },
);
const energyZones = set(
  set(
    set(noDepthCap, "arrival.leg_drive", { passMin: 0, passMax: 60, ideal: [15, 45] }),
    "setPoint.leg_drive",
    { passMin: 35, passMax: 85, ideal: [50, 75] },
  ),
  "setPoint.hold",
  { passMin: 0, passMax: 15, ideal: [0, 8] },
);

interface Variant {
  readonly key: string;
  readonly label: string;
  readonly params: TuneParams;
  readonly extra: readonly EffCheck[];
}
const VARIANTS: readonly Variant[] = [
  { key: "app", label: "App now", params: app, extra: [] },
  { key: "noCap", label: "No load-depth cap", params: noDepthCap, extra: [] },
  { key: "eff", label: "No cap + efficiency", params: noDepthCap, extra: EFF },
  { key: "effIdeal", label: "+ energy ideals", params: energyIdeal, extra: EFF },
  { key: "effZones", label: "+ energy zones", params: energyZones, extra: EFF },
  { key: "effForearm", label: "No cap + eff + forearm", params: noDepthCap, extra: [...EFF, FOREARM] },
];

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const who = (s: Shot) => (s.group === "fault-clip" ? `${s.source.split("/").pop()} (${s.fault ?? ""})` : s.player);

const out: Record<string, unknown> = { variants: VARIANTS.map((v) => ({ key: v.key, label: v.label })) };
const table = new Map<string, Record<string, number | string | null>>();

for (const v of VARIANTS) {
  const sc = scoringOf(v.params);
  const res = scoreAll(shots, targets, v.params);
  for (const [i, r] of res.entries()) {
    const shot = shots[i]!;
    const base = r.items.filter((x) => x.points !== null).map((x) => x.points!);
    // The app's score is the same rule over its items (checked for "app" below).
    if (v.key === "app" && shotScore(base, sc) !== r.overall)
      throw new Error(`item rebuild differs for ${shot.id}: ${shotScore(base, sc)} vs ${r.overall}`);
    const extra = v.extra.map((c) => effPoints(c, shot, sc)).filter((x): x is number => x !== null);
    const overall = shotScore([...base, ...extra], sc);
    const effOnly = shotScore(
      EFF.map((c) => effPoints(c, shot, sc)).filter((x): x is number => x !== null),
      sc,
    );
    const name = who(shot);
    const row = table.get(name) ?? { name, group: shot.group === "pro" && shot.inBands === false ? "comparison" : shot.group };
    const acc = (row[`_${v.key}`] as unknown as number[] | undefined) ?? [];
    acc.push(overall ?? NaN);
    (row as Record<string, unknown>)[`_${v.key}`] = acc;
    if (v.key === "app") {
      const e = (row as Record<string, unknown>)._effOnly as number[] | undefined;
      (row as Record<string, unknown>)._effOnly = [...(e ?? []), effOnly ?? NaN];
      for (const c of [...EFF, FOREARM]) {
        const k = `_${c.id}`;
        const prev = ((row as Record<string, unknown>)[k] as number[] | undefined) ?? [];
        const pv = effPoints(c, shot, sc);
        if (pv !== null) prev.push(pv);
        (row as Record<string, unknown>)[k] = prev;
      }
      row.shots = ((row.shots as number) ?? 0) + 1;
    }
    table.set(name, row);
  }
}

const rows = [...table.values()].map((r) => {
  const o: Record<string, number | string | null> = { name: r.name, group: r.group, shots: r.shots };
  for (const k of Object.keys(r).filter((k) => k.startsWith("_")))
    o[k.slice(1)] = mean(((r as Record<string, unknown>)[k] as number[]).filter(Number.isFinite));
  return o;
});
const players = rows.filter((r) => r.group !== "fault-clip");
for (const k of [...VARIANTS.map((v) => v.key), "effOnly"]) {
  const sorted = [...players].sort((a, b) => (b[k] as number) - (a[k] as number));
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    r[`rank.${k}`] =
      prev && Math.round((prev[k] as number) * 10) === Math.round((r[k] as number) * 10)
        ? prev[`rank.${k}`]!
        : i + 1;
  });
}
out.players = players.sort((a, b) => (a["rank.eff"] as number) - (b["rank.eff"] as number));
out.faultClips = rows.filter((r) => r.group === "fault-clip").sort((a, b) => String(a.name).localeCompare(String(b.name)));
out.checks = [...EFF, FOREARM];
writeFileSync(join(OUT, "efficiency.json"), JSON.stringify(out, null, 1));

const f1 = (x: unknown) => (typeof x === "number" ? x.toFixed(1) : "—").padStart(6);
const head = VARIANTS.map((v) => v.key.padStart(13)).join("") + "effOnly".padStart(13);
console.log("player".padEnd(36) + head + "   legs→arm rising lift forearm");
for (const r of [...(out.players as typeof rows), ...(out.faultClips as typeof rows)]) {
  const cells = [...VARIANTS.map((v) => v.key), "effOnly"]
    .map((k) => `${f1(r[k])} (${String(r[`rank.${k}`] ?? "").padStart(2)})  `)
    .join("");
  const eff = [...EFF, FOREARM].map((c) => f1(r[c.id])).join("");
  console.log(String(r.name).slice(0, 35).padEnd(36) + cells + eff);
}
