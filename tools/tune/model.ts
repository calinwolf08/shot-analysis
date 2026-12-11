/**
 * Metric window tuning (the validator's /tune page): the scored standards'
 * windows, the fault thresholds and the score weights as one editable value,
 * every shot scored against it with the APP'S OWN scoring
 * (`scoreShot` in app/src/lib/features/scoring/feedback/score.ts), split
 * into Sequencing and Form, and ranked by player against the app's current
 * settings.
 *
 * - Sequencing = the timing positions: legs when the ball arrives at set
 *   point (shown only when Arrival is), the hold, legs when the release
 *   starts. Form = every other scored standard plus the failing faults.
 *   Each is scored like the shot (¾ mean + ¼ worst item); the Overall is the
 *   app's shot score.
 * - Export: the windows in the coach-targets.json shape plus the ideal bands
 *   and weights, with a list of what differs from the app.
 *
 * Pure.
 */
import {
  FAULTS,
  STANDARD_CHECK_KEYS,
  type FaultId,
  type KeyframeTargets,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import {
  DEFAULT_SCORING,
  itemPoints,
  scoreShot,
  shotScore,
  type ScoringParams,
  type ShotScore,
} from "$lib/features/scoring/feedback/score";

export const SEQUENCING_KEYS: readonly string[] = [
  "arrival.leg_drive",
  "setPoint.hold",
  "setPoint.leg_drive",
];

export interface CheckWindow {
  /** Zone: inside scores 0 on the 0–10 scale. */
  readonly passMin: number;
  readonly passMax: number;
  /** One 0–10 point per rampSd outside the zone. */
  readonly rampSd: number;
  readonly scored: boolean;
  /** Ideal band (100 points inside; 80 at the zone edge). */
  readonly ideal: readonly [number, number];
}

export interface FaultWindow {
  readonly passMin: number;
  readonly passMax: number;
  readonly enabled: boolean;
}

export interface TuneParams {
  readonly checks: Readonly<Record<string, CheckWindow>>;
  readonly faults: Readonly<Record<string, FaultWindow>>;
  readonly scoring: Omit<ScoringParams, "ideal">;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** The app's current settings as tuning params. */
export function paramsFromTargets(
  targets: KeyframeTargets,
  scoring: ScoringParams = DEFAULT_SCORING,
): TuneParams {
  const checks: Record<string, CheckWindow> = {};
  for (const id of STANDARD_CHECK_KEYS) {
    const t = targets.checks[id];
    if (!t) continue;
    const o = t.override ?? {};
    const passMin = o.passMin ?? t.passMin;
    const passMax = o.passMax ?? t.passMax;
    checks[id] = {
      passMin: r6(passMin),
      passMax: r6(passMax),
      rampSd: r6(o.rampSd ?? t.rampSd),
      scored: o.scored ?? t.scored,
      ideal: scoring.ideal[id] ?? [r6(passMin), r6(passMax)],
    };
  }
  const faults: Record<string, FaultWindow> = {};
  for (const id of FAULTS) {
    const f = targets.faults?.[id];
    if (f)
      faults[id] = { passMin: f.passMin, passMax: f.passMax, enabled: true };
  }
  const { ideal: _ideal, ...weights } = scoring;
  return { checks, faults, scoring: weights };
}

/** The targets with the params applied (as coach overrides). */
export function applyParams(
  base: KeyframeTargets,
  p: TuneParams,
): KeyframeTargets {
  const checks = { ...base.checks };
  for (const [id, w] of Object.entries(p.checks)) {
    const t = checks[id];
    if (!t) continue;
    checks[id] = {
      ...t,
      override: {
        ...t.override,
        passMin: w.passMin,
        passMax: w.passMax,
        rampSd: w.rampSd,
        scored: w.scored,
      },
    };
  }
  const faults: Record<string, { passMin: number; passMax: number }> = {};
  for (const [id, f] of Object.entries(p.faults))
    if (f.enabled) faults[id] = { passMin: f.passMin, passMax: f.passMax };
  return { ...base, checks, faults };
}

export function scoringOf(p: TuneParams): ScoringParams {
  const ideal: Record<string, readonly [number, number]> = {};
  for (const [id, w] of Object.entries(p.checks)) ideal[id] = w.ideal;
  return { ...p.scoring, ideal };
}

// ---- shots ---------------------------------------------------------------------

export type ShotGroup = "pro" | "youth" | "fault-clip" | "loaded";

export interface TuneShot {
  readonly id: string;
  readonly player: string;
  readonly group: ShotGroup;
  /** false: a comparison pro, not part of the ideal bands. */
  readonly inBands?: false;
  readonly fault?: string;
  readonly keyframes: ShotKeyframes;
}

export interface ItemResult {
  readonly id: string;
  readonly kind: "sequencing" | "form" | "fault";
  readonly name: string;
  readonly value: number | null;
  /** 0–10 zone scale, unrounded (capped at 10); null: not measured. */
  readonly zone: number | null;
  readonly points: number | null;
  readonly passMin: number;
  readonly passMax: number;
  readonly frame: number | null;
}

export interface ShotResult {
  readonly shot: TuneShot;
  readonly score: ShotScore;
  readonly overall: number | null;
  readonly sequencing: number | null;
  readonly form: number | null;
  readonly items: readonly ItemResult[];
}

export function scoreTuneShot(
  shot: TuneShot,
  targets: KeyframeTargets,
  scoring: ScoringParams,
): ShotResult {
  const s = scoreShot(shot.keyframes, targets, scoring);
  const items: ItemResult[] = s.form.standards.map((r) => ({
    id: r.id,
    kind: SEQUENCING_KEYS.includes(r.id) ? "sequencing" : "form",
    name: r.name,
    value: r.value,
    zone: r.score === null ? null : Math.min(10, r.score),
    points: r.score === null ? null : itemPoints(r, scoring),
    passMin: r.passMin,
    passMax: r.passMax,
    frame: r.frame,
  }));
  for (const f of s.form.faults)
    items.push({
      id: `fault.${f.id}`,
      kind: "fault",
      name: f.name,
      value: f.value,
      zone: f.fails === null ? null : f.fails ? 10 : 0,
      points: f.fails ? scoring.faultPoints : null,
      passMin: targets.faults?.[f.id]?.passMin ?? NaN,
      passMax: targets.faults?.[f.id]?.passMax ?? NaN,
      frame: f.from === null ? null : Math.round(f.from),
    });
  const pts = (k: (i: ItemResult) => boolean) =>
    items.filter((i) => k(i) && i.points !== null).map((i) => i.points!);
  return {
    shot,
    score: s,
    overall: s.score,
    sequencing: shotScore(
      pts((i) => i.kind === "sequencing"),
      scoring,
    ),
    form: shotScore(
      pts((i) => i.kind !== "sequencing"),
      scoring,
    ),
    items,
  };
}

export function scoreAll(
  shots: readonly TuneShot[],
  base: KeyframeTargets,
  p: TuneParams,
): ShotResult[] {
  const t = applyParams(base, p);
  const sc = scoringOf(p);
  return shots.map((s) => scoreTuneShot(s, t, sc));
}

// ---- rankings ------------------------------------------------------------------

export type RankKey = "overall" | "sequencing" | "form";

export interface PlayerRow {
  readonly player: string;
  readonly group: ShotGroup;
  readonly inBands: boolean;
  readonly shots: number;
  readonly overall: number | null;
  readonly sequencing: number | null;
  readonly form: number | null;
  /** Per check id (and fault.<id>): mean 0–10 zone value. */
  readonly zones: Readonly<Record<string, number | null>>;
  readonly rank: Readonly<Record<RankKey, number | null>>;
}

const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

/** Per player: mean scores, mean 0–10 per item, and the rank of each score. */
export function playerRows(results: readonly ShotResult[]): PlayerRow[] {
  const by = new Map<string, ShotResult[]>();
  for (const r of results) {
    const k = r.shot.player;
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  const rows = [...by.entries()].map(([player, rs]) => {
    const num = (k: RankKey) =>
      mean(rs.map((r) => r[k]).filter((x): x is number => x !== null));
    const zones: Record<string, number | null> = {};
    for (const id of new Set(rs.flatMap((r) => r.items.map((i) => i.id))))
      zones[id] = mean(
        rs
          .flatMap((r) => r.items.filter((i) => i.id === id))
          .map((i) => i.zone)
          .filter((x): x is number => x !== null),
      );
    return {
      player,
      group: rs[0]!.shot.group,
      inBands: rs[0]!.shot.inBands !== false,
      shots: rs.length,
      overall: num("overall"),
      sequencing: num("sequencing"),
      form: num("form"),
      zones,
      rank: { overall: null, sequencing: null, form: null },
    };
  });
  for (const k of ["overall", "sequencing", "form"] as const) {
    const sorted = rows
      .filter((r) => r[k] !== null)
      .sort((a, b) => b[k]! - a[k]!);
    // Ties share a rank (to one decimal, as shown).
    sorted.forEach((r, i) => {
      const prev = sorted[i - 1];
      const same = prev && Math.round(prev[k]! * 10) === Math.round(r[k]! * 10);
      (r.rank as Record<RankKey, number | null>)[k] = same
        ? prev.rank[k]
        : i + 1;
    });
  }
  return rows;
}

// ---- export --------------------------------------------------------------------

export interface TuneChange {
  readonly id: string;
  readonly field: string;
  readonly app: unknown;
  readonly tuned: unknown;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** What differs between two param sets (field by field). */
export function diffParams(app: TuneParams, tuned: TuneParams): TuneChange[] {
  const out: TuneChange[] = [];
  for (const [id, w] of Object.entries(tuned.checks)) {
    const a = app.checks[id];
    for (const f of [
      "passMin",
      "passMax",
      "rampSd",
      "scored",
      "ideal",
    ] as const)
      if (!a || !same(a[f], w[f]))
        out.push({ id, field: f, app: a?.[f] ?? null, tuned: w[f] });
  }
  for (const [id, w] of Object.entries(tuned.faults)) {
    const a = app.faults[id];
    for (const f of ["passMin", "passMax", "enabled"] as const)
      if (!a || !same(a[f], w[f]))
        out.push({
          id: `fault.${id}`,
          field: f,
          app: a?.[f] ?? null,
          tuned: w[f],
        });
  }
  for (const f of Object.keys(tuned.scoring) as (keyof TuneParams["scoring"])[])
    if (!same(app.scoring[f], tuned.scoring[f]))
      out.push({
        id: "scoring",
        field: f,
        app: app.scoring[f],
        tuned: tuned.scoring[f],
      });
  return out;
}

export interface TuneExport {
  readonly note: string;
  readonly name: string;
  readonly createdAt: string;
  /** reference-data/coach-targets.json `checks` shape (+ the ideal band). */
  readonly checks: Readonly<
    Record<
      string,
      {
        passMin: number;
        passMax: number;
        rampSd: number;
        scored: boolean;
        ideal: readonly [number, number];
      }
    >
  >;
  /** coach-targets.json `faults` shape (disabled faults left out). */
  readonly faults: Readonly<
    Record<string, { passMin: number; passMax: number }>
  >;
  readonly disabledFaults: readonly string[];
  readonly scoring: TuneParams["scoring"];
  readonly changes: readonly TuneChange[];
  readonly rankings?: readonly {
    player: string;
    overall: number | null;
    sequencing: number | null;
    form: number | null;
    rank: Record<RankKey, number | null>;
  }[];
}

export function exportParams(
  name: string,
  app: TuneParams,
  tuned: TuneParams,
  rows?: readonly PlayerRow[],
  now: Date = new Date(),
): TuneExport {
  return {
    note: "Exported from the validator's tuning page (/tune). To use in the app: checks → reference-data/coach-targets.json (passMin / passMax / rampSd / scored) then `npm run targets:build:pros:keyframes`; ideal → IDEAL, scoring → the constants in app/src/lib/features/scoring/feedback/score.ts; faults → coach-targets.json faults.",
    name,
    createdAt: now.toISOString(),
    checks: Object.fromEntries(
      Object.entries(tuned.checks).map(([id, w]) => [id, { ...w }]),
    ),
    faults: Object.fromEntries(
      Object.entries(tuned.faults)
        .filter(([, f]) => f.enabled)
        .map(([id, f]) => [id, { passMin: f.passMin, passMax: f.passMax }]),
    ),
    disabledFaults: Object.entries(tuned.faults)
      .filter(([, f]) => !f.enabled)
      .map(([id]) => id),
    scoring: { ...tuned.scoring },
    changes: diffParams(app, tuned),
    ...(rows
      ? {
          rankings: rows.map((r) => ({
            player: r.player,
            overall: r.overall,
            sequencing: r.sequencing,
            form: r.form,
            rank: { ...r.rank },
          })),
        }
      : {}),
  };
}

/** Params from an export (or a saved session), on top of `app`. */
export function importParams(app: TuneParams, x: unknown): TuneParams {
  const o = (x ?? {}) as Partial<TuneExport> & Partial<TuneParams>;
  const checks: Record<string, CheckWindow> = { ...app.checks };
  for (const [id, w] of Object.entries(o.checks ?? {})) {
    const a = checks[id];
    if (!a || !w) continue;
    const n = (v: unknown, d: number) =>
      typeof v === "number" && Number.isFinite(v) ? v : d;
    const ideal =
      Array.isArray(w.ideal) && w.ideal.length === 2
        ? ([n(w.ideal[0], a.ideal[0]), n(w.ideal[1], a.ideal[1])] as const)
        : a.ideal;
    checks[id] = {
      passMin: n(w.passMin, a.passMin),
      passMax: n(w.passMax, a.passMax),
      rampSd: n(w.rampSd, a.rampSd),
      scored: typeof w.scored === "boolean" ? w.scored : a.scored,
      ideal,
    };
  }
  const faults: Record<string, FaultWindow> = { ...app.faults };
  const disabled = new Set(o.disabledFaults ?? []);
  for (const id of Object.keys(faults) as FaultId[]) {
    const f = (o.faults as Record<string, Partial<FaultWindow>> | undefined)?.[
      id
    ];
    faults[id] = {
      passMin: typeof f?.passMin === "number" ? f.passMin : faults[id]!.passMin,
      passMax: typeof f?.passMax === "number" ? f.passMax : faults[id]!.passMax,
      // A session stores `enabled`; an export lists `disabledFaults`.
      enabled:
        typeof f?.enabled === "boolean"
          ? f.enabled
          : Array.isArray(o.disabledFaults)
            ? !disabled.has(id)
            : faults[id]!.enabled,
    };
  }
  return {
    checks,
    faults,
    scoring: { ...app.scoring, ...(o.scoring ?? {}) },
  };
}
