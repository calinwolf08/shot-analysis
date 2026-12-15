/**
 * Pro targets for the app's keyframe checks (`live-targets-keyframes.json`),
 * from reviewed pro attempts — the keyframe-check counterpart of ./build
 * (which builds the older v3 metrics), following docs/pro-targets-plan.md:
 *
 *  1. Per attempt (`measureKeyframeAttempt`): the checks measured as the app
 *     measures a user's shot — detected keyframes, same padding — except
 *     where the reviewer labelled a keyframe the detection got wrong
 *     (`keyframes.setup|load|setPoint|release` in labels.json), with the
 *     body-width camera-angle estimate corrected for (1/cos stretch of
 *     horizontal distances). A check counts only when it's reliable, not
 *     flagged by the reviewer, and the attempt is within the check's
 *     camera-angle limit (`KEYFRAME_ANGLE_LIMITS`).
 *  2. Per player: each check's value = mean of their attempts weighted by
 *     cos²(angle); spread = robust SD.
 *  3. Pooled: every player counts equally. Band = the configured percentiles
 *     of pooled pro shots (default 20th–80th); ideal = weighted median;
 *     score step (`rampSd`) = pooled robust spread, floored per unit.
 *  4. Style: players disagree far more than any one varies (between-player
 *     spread > `styleRatio` × median within-player spread) → unscored.
 *
 * Pure; src/testing/build-pro-keyframe-targets.ts does the I/O.
 */
import {
  EVENT_PAD_AFTER,
  EVENT_PAD_BEFORE,
  MIN_REFERENCE_VALUES,
  estimateCameraAngle,
  scoreValue,
  type CameraAngleEstimate,
  type EventId,
  type SignalFrame,
} from "../metrics/v3";
import {
  CHECK_DEFS,
  KEYFRAMES,
  KEYFRAME_TARGETS_VERSION,
  MIN_RAMP,
  computeShotKeyframes,
  parseCheckKey,
  type CheckId,
  type Keyframe,
  type KeyframeTarget,
  type KeyframeTargets,
  type ShotKeyframes,
} from "../metrics/keyframes";
import { angleWeight, robustSpread, weightedQuantile } from "./build";
import type { AttemptLabel } from "./labels";

// ---- camera-angle limits ------------------------------------------------------

/**
 * Max degrees off side-on at which a check counts (plan Phase 3 table):
 * in-plane positions survive the 1/cos correction to ~25°; the arm (elbow,
 * wrist) and the ball's forward offset move sideways / get occluded, so they
 * need a squarer view; timing barely depends on the angle.
 */
export const KEYFRAME_ANGLE_LIMITS: Readonly<Record<CheckId, number>> = {
  hand_height: 25,
  knee_bend: 25,
  back: 25,
  hips_over_knees: 25,
  hold: 25,
  ball_close: 15,
  ball_path: 25,
  elbow_bend: 15,
  load_depth: 25,
  leg_drive: 25,
  elbow_lift: 15,
  hand_forward: 15,
  hand_reach: 25,
  ball_wait: 25,
  ball_early: 25,
};

export function keyframeAngleLimit(
  id: string,
  overrides: Readonly<Record<string, number>> = {},
): number {
  const k = parseCheckKey(id);
  if (!k) return overrides[id] ?? 0;
  return overrides[id] ?? overrides[k.check] ?? KEYFRAME_ANGLE_LIMITS[k.check];
}

// ---- one attempt ---------------------------------------------------------------

/**
 * Reviewer keyframe labels (labels.json `keyframes`, source frames) → the
 * shot events they replace. Rise is derived (the hand's climb to set point),
 * so it follows Load / Set point.
 */
export const KEYFRAME_LABEL_EVENTS: Readonly<
  Partial<Record<Keyframe, readonly EventId[]>>
> = {
  setup: ["ballDropStart"],
  load: ["ballRiseStart", "ballLowest"],
  setPoint: ["setPoint"],
  release: ["armExtended"],
};

/** Event overrides from an attempt's keyframe labels (empty: none). */
export function keyframeLabelEvents(
  keyframes: Readonly<Record<string, number>>,
): Partial<Record<EventId, number>> {
  const out: Partial<Record<EventId, number>> = {};
  for (const [k, evs] of Object.entries(KEYFRAME_LABEL_EVENTS)) {
    const v = keyframes[k];
    if (typeof v === "number" && Number.isFinite(v))
      for (const e of evs!) out[e] = v;
  }
  return out;
}

export interface KeyframePoseFile {
  readonly width: number;
  readonly height: number;
  readonly fps?: number;
  readonly frames: readonly SignalFrame[];
}

export interface KeyframeAttemptMeasurement {
  /** What the app reads: detected keyframes, no camera correction. */
  readonly app: ShotKeyframes;
  /** Labelled (else detected) keyframes + camera correction: the values used. */
  readonly primary: ShotKeyframes;
  /** Keyframes the reviewer labelled (replacing detection). */
  readonly labelled: readonly Keyframe[];
  readonly autoCamera: CameraAngleEstimate | null;
  /** Camera angle applied (reviewer's label, else the estimate). */
  readonly angle: number;
  /** Share of window frames without a pose. */
  readonly missingPoseShare: number;
}

/** The attempt's frames, padded as the app pads a detected shot. */
export function keyframeWindow(
  poses: KeyframePoseFile,
  shot: Pick<AttemptLabel, "startFrame" | "endFrame">,
): SignalFrame[] {
  const lo = shot.startFrame - EVENT_PAD_BEFORE;
  const hi = shot.endFrame + EVENT_PAD_AFTER;
  return poses.frames.filter((f) => f.frameIndex >= lo && f.frameIndex <= hi);
}

export function measureKeyframeAttempt(
  poses: KeyframePoseFile,
  shot: Pick<AttemptLabel, "startFrame" | "endFrame" | "camera"> &
    Partial<Pick<AttemptLabel, "keyframes">>,
  o: {
    shootingHand: "left" | "right";
    frontal?: { shoulders: number; hips: number };
  },
): KeyframeAttemptMeasurement {
  const win = keyframeWindow(poses, shot);
  const base = {
    aspect: poses.width / poses.height,
    shootingHand: o.shootingHand,
  };
  const app = computeShotKeyframes(win, base);
  // Angle over Setup → Set point, when the shooter is squared up.
  const from = app.keyframes.setup ?? app.keyframes.load ?? shot.startFrame;
  const to = app.keyframes.setPoint ?? shot.endFrame;
  let af = win.filter((f) => f.frameIndex >= from && f.frameIndex <= to);
  if (af.length < 5)
    af = win.filter(
      (f) => f.frameIndex >= shot.startFrame && f.frameIndex <= shot.endFrame,
    );
  const autoCamera = estimateCameraAngle(af, {
    aspect: base.aspect,
    ...(o.frontal ? { frontal: o.frontal } : {}),
  });
  const angle = shot.camera?.angle ?? autoCamera?.angle ?? 0;
  const events = keyframeLabelEvents(shot.keyframes ?? {});
  const labelled = KEYFRAMES.filter(
    (k) => typeof shot.keyframes?.[k] === "number" && KEYFRAME_LABEL_EVENTS[k],
  );
  const primary = computeShotKeyframes(win, {
    ...base,
    cameraAngle: angle,
    ...(labelled.length ? { events } : {}),
  });
  return {
    app,
    primary,
    labelled,
    autoCamera,
    angle,
    missingPoseShare:
      win.length === 0
        ? 1
        : win.filter((f) => !f.landmarks).length / win.length,
  };
}

/** Why a check's value was left out of an attempt (null = it counts). */
export function checkExclusion(
  m: Pick<KeyframeAttemptMeasurement, "primary" | "angle">,
  id: string,
  flags: Readonly<Record<string, string>>,
  limits: Readonly<Record<string, number>> = {},
): string | null {
  const c = m.primary.checks[id];
  if (!c || !c.reliable || !Number.isFinite(c.value))
    return c?.note ?? "not measured";
  if (flags[id] !== undefined) return `flagged: ${flags[id]}`;
  if (Math.abs(m.angle) > keyframeAngleLimit(id, limits))
    return "over camera-angle limit";
  return null;
}

// ---- build -----------------------------------------------------------------------

export interface KeyframeBuildConfig {
  readonly percentiles: {
    readonly default: readonly [number, number];
    readonly byCheck?: Readonly<Record<string, readonly [number, number]>>;
  };
  /** A player needs this many values of a check to count toward it. */
  readonly minValuesPerPlayer: number;
  readonly styleRatio: number;
  readonly styleScored: boolean;
  readonly angleLimits: Readonly<Record<string, number>>;
}

export const DEFAULT_KEYFRAME_BUILD_CONFIG: KeyframeBuildConfig = {
  percentiles: { default: [0.2, 0.8] },
  minValuesPerPlayer: 3,
  styleRatio: 2,
  styleScored: false,
  angleLimits: {},
};

export function keyframeBuildConfig(raw: unknown): KeyframeBuildConfig {
  const r = (
    raw && typeof raw === "object" ? raw : {}
  ) as Partial<KeyframeBuildConfig>;
  return {
    ...DEFAULT_KEYFRAME_BUILD_CONFIG,
    ...r,
    percentiles: {
      ...DEFAULT_KEYFRAME_BUILD_CONFIG.percentiles,
      ...(r.percentiles ?? {}),
    },
    angleLimits: { ...(r.angleLimits ?? {}) },
  };
}

/** One reviewed attempt's usable check values. */
export interface KeyframeAttemptValues {
  readonly player: string;
  readonly clip: string;
  readonly shotNumber: number;
  readonly angle: number;
  /** Check id → value (already limited / unflagged / reliable). */
  readonly values: Readonly<Record<string, number>>;
}

export interface KeyframePlayerCheck {
  readonly value: number;
  readonly spread: number;
  readonly n: number;
}

export interface KeyframeProProfile {
  readonly id: string;
  readonly name: string;
  readonly shootingHand: "left" | "right";
  readonly shots: number;
  readonly angles: readonly [number, number];
  readonly checks: Readonly<Record<string, KeyframePlayerCheck>>;
}

/** A pooled target plus how it was built. */
export interface ProKeyframeTarget extends KeyframeTarget {
  readonly players: number;
  readonly style: boolean;
  /** Between-player / median within-player spread (null: < 3 players). */
  readonly styleRatio: number | null;
}

export interface KeyframeCheckReport {
  readonly id: string;
  readonly players: number;
  readonly shots: number;
  readonly scored: boolean;
  readonly style: boolean;
  readonly styleRatio: number | null;
  /** Share of pro shots scoring 0 (player-weighted). */
  readonly zeroShare: number;
  /** Mean whole-number pro score (player-weighted). */
  readonly meanScore: number;
}

export interface KeyframeBuildResult {
  readonly targets: KeyframeTargets & {
    readonly checks: Readonly<Record<string, ProKeyframeTarget>>;
  };
  readonly profiles: readonly KeyframeProProfile[];
  readonly report: readonly KeyframeCheckReport[];
}

interface W {
  readonly v: number;
  readonly w: number;
}

const pct = (q: number) => `${Math.round(q * 100)}th`;

export function buildProKeyframeTargets(input: {
  readonly attempts: readonly KeyframeAttemptValues[];
  readonly players: Readonly<
    Record<string, { name: string; shootingHand: "left" | "right" }>
  >;
  readonly config?: KeyframeBuildConfig;
  readonly previous?: Pick<KeyframeTargets, "checks"> | null;
  readonly generatedAt?: string;
}): KeyframeBuildResult {
  const cfg = input.config ?? DEFAULT_KEYFRAME_BUILD_CONFIG;
  const byPlayer = new Map<string, KeyframeAttemptValues[]>();
  for (const a of input.attempts)
    byPlayer.set(a.player, [...(byPlayer.get(a.player) ?? []), a]);
  const players = [...byPlayer.keys()].sort();
  const ids = new Set<string>();
  for (const a of input.attempts)
    for (const id of Object.keys(a.values)) ids.add(id);

  // Per-player profiles (a check needs minValuesPerPlayer values).
  const profiles: KeyframeProProfile[] = players.map((p) => {
    const as = byPlayer.get(p)!;
    const checks: Record<string, KeyframePlayerCheck> = {};
    for (const id of ids) {
      const xs: W[] = as
        .filter((a) => a.values[id] !== undefined)
        .map((a) => ({ v: a.values[id]!, w: angleWeight(a.angle) }));
      if (xs.length < cfg.minValuesPerPlayer) continue;
      const tw = xs.reduce((s, x) => s + x.w, 0);
      checks[id] = {
        value: xs.reduce((s, x) => s + x.v * x.w, 0) / tw,
        spread: robustSpread(xs),
        n: xs.length,
      };
    }
    const angles = as.map((a) => a.angle);
    return {
      id: p,
      name: input.players[p]?.name ?? p,
      shootingHand: input.players[p]?.shootingHand ?? "right",
      shots: as.length,
      angles: [Math.min(...angles), Math.max(...angles)],
      checks,
    };
  });

  const checks: Record<string, ProKeyframeTarget> = {};
  const report: KeyframeCheckReport[] = [];
  for (const id of [...ids].sort(byCheckOrder)) {
    const key = parseCheckKey(id);
    if (!key) continue;
    const unit = CHECK_DEFS[key.check].unit;
    // Pooled values: players with enough values, each player's weights sum to 1.
    const with_ = profiles.filter((p) => p.checks[id]);
    const pooled: W[] = [];
    for (const p of with_) {
      const xs = byPlayer.get(p.id)!.filter((a) => a.values[id] !== undefined);
      const tw = xs.reduce((s, a) => s + angleWeight(a.angle), 0);
      for (const a of xs)
        pooled.push({ v: a.values[id]!, w: angleWeight(a.angle) / tw });
    }
    const [qLo, qHi] = cfg.percentiles.byCheck?.[id] ?? cfg.percentiles.default;
    const n = pooled.length;
    const passMin = n ? weightedQuantile(pooled, qLo) : 0;
    const passMax = n ? weightedQuantile(pooled, qHi) : 0;
    const ideal = n ? weightedQuantile(pooled, 0.5) : 0;
    const tw = pooled.reduce((s, x) => s + x.w, 0) || 1;
    const mean = pooled.reduce((s, x) => s + x.v * x.w, 0) / tw;
    const sd = Math.sqrt(
      pooled.reduce((s, x) => s + x.w * (x.v - mean) ** 2, 0) / tw,
    );
    let ratio: number | null = null;
    if (with_.length >= 3) {
      const between = robustSpread(
        with_.map((p) => ({ v: p.checks[id]!.value, w: 1 })),
      );
      const within = weightedQuantile(
        with_.map((p) => ({ v: p.checks[id]!.spread, w: 1 })),
        0.5,
      );
      ratio = within > 0 ? between / within : null;
    }
    const style = ratio !== null && ratio > cfg.styleRatio;
    const scored =
      n >= MIN_REFERENCE_VALUES &&
      with_.length >= 2 &&
      (!style || cfg.styleScored);
    const prev = input.previous?.checks[id];
    const t: ProKeyframeTarget = {
      keyframe: key.keyframe,
      check: key.check,
      unit,
      scored,
      ideal,
      sd,
      passMin,
      passMax,
      rampSd: Math.max(MIN_RAMP[unit], robustSpread(pooled) || sd),
      n,
      players: with_.length,
      style,
      styleRatio: ratio,
      ...(prev?.override ? { override: prev.override } : {}),
    };
    checks[id] = t;
    const scores = pooled.map((x) => ({
      s: wholeScore(scoreValue(t, x.v).score),
      w: x.w,
    }));
    const sw = scores.reduce((s, x) => s + x.w, 0) || 1;
    report.push({
      id,
      players: with_.length,
      shots: n,
      scored,
      style,
      styleRatio: ratio,
      zeroShare:
        scores.filter((x) => x.s === 0).reduce((s, x) => s + x.w, 0) / sw,
      meanScore: scores.reduce((s, x) => s + x.s * x.w, 0) / sw,
    });
  }

  const shots = input.attempts.length;
  const [lo, hi] = cfg.percentiles.default;
  return {
    targets: {
      version: KEYFRAME_TARGETS_VERSION,
      catalog: "keyframes",
      builtFrom: `reference-data: ${profiles.length} pros, ${shots} reviewed shots`,
      shootingHand: "right",
      shots,
      generatedAt: input.generatedAt ?? new Date().toISOString(),
      notes: [
        `Band = the ${pct(lo)}–${pct(hi)} percentile of pooled pro shots (each pro weighted equally; near-side-on shots count more): pros can score above 0.`,
        "Outside, the score climbs 1 point per rampSd (the pooled robust spread, floored per unit). Display caps at 10+.",
        "Checks measured as on a user's shot, at reviewer-confirmed keyframes (corrected where the app's detection was wrong), with the camera angle corrected; values flagged in review or beyond the check's camera-angle limit are left out.",
        "style = pros disagree far more than any one varies; unscored.",
        "Set `override` ({ passMin, passMax, scored }) to hand-tune a check; rebuilds keep it.",
      ],
      checks,
    },
    profiles,
    report,
  };
}

/** Whole-number display score, as the app shows it (rounded up, 10+ cap). */
export const wholeScore = (s: number) => Math.min(10, Math.ceil(s - 1e-9));

const ORDER = new Map<string, number>(
  KEYFRAMES.flatMap((k, i) =>
    (Object.keys(CHECK_DEFS) as CheckId[]).map(
      (c, j) => [`${k}.${c}`, i * 100 + j] as const,
    ),
  ),
);
function byCheckOrder(a: string, b: string): number {
  return (ORDER.get(a) ?? 1e9) - (ORDER.get(b) ?? 1e9) || a.localeCompare(b);
}

// ---- scoring attempts as the app does --------------------------------------------

export interface AttemptScorecard {
  /** Keyframe → mean score of its measured, scored checks (null: none). */
  readonly keyframes: Readonly<Record<Keyframe, number | null>>;
  /** Mean of the keyframe scores (null: none measured). */
  readonly overall: number | null;
  /** Check id → score (scored + measured only). */
  readonly checks: Readonly<Record<string, number>>;
}

/**
 * An attempt against targets with the app's rule (scoring/keyframes/score.ts
 * with every check enabled): per check `scoreValue`; keyframe = mean of its
 * checks; overall = mean of keyframe scores.
 */
export function scoreAttempt(
  values: Readonly<Record<string, number>>,
  targets: Pick<KeyframeTargets, "checks">,
): AttemptScorecard {
  const checks: Record<string, number> = {};
  const per: Record<string, number[]> = {};
  for (const [id, t] of Object.entries(targets.checks)) {
    const scored = t.override?.scored ?? t.scored;
    const v = values[id];
    if (!scored || v === undefined || !Number.isFinite(v)) continue;
    const s = scoreValue(t, v).score;
    checks[id] = s;
    (per[t.keyframe] ??= []).push(s);
  }
  const keyframes = Object.fromEntries(
    KEYFRAMES.map((k) => [
      k,
      per[k]?.length
        ? per[k]!.reduce((a, b) => a + b, 0) / per[k]!.length
        : null,
    ]),
  ) as Record<Keyframe, number | null>;
  const ks = Object.values(keyframes).filter((x): x is number => x !== null);
  return {
    keyframes,
    overall: ks.length ? ks.reduce((a, b) => a + b, 0) / ks.length : null,
    checks,
  };
}
