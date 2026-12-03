/**
 * Pro sequencing thresholds: the v2 Sequencing gaps (signed time between
 * consecutive shot events, as a share of the shot) built from reviewed pro
 * shots, in the shape of thresholds.json.
 *
 *  - Each gap's band = the configured percentiles (default 20th–80th) of the
 *    pooled pro shots, every pro weighted equally.
 *  - Gaps whose events the camera angle shifts (`SEQUENCE_ANGLE_LIMITS`: the
 *    "legs extend" and "arm extension" events, found from knee / elbow angles)
 *    only use shots within that angle of side-on.
 *  - Gaps whose events coincide in most pro shots (≥ FLAT_SHARE of the
 *    pro-weighted shots share one value) carry no information: reported
 *    only, never scored.
 *  - A gap needs `minPlayers` pros to be scored; scored gaps weigh 1 each.
 *
 * Pure; src/testing/build-pro-sequencing-thresholds.ts does the I/O.
 */
import { labelFor, type MetricThreshold } from "../metrics/v2/thresholds";
import { weightedQuantile } from "./build";

/** Max camera angle (° off side-on) per gap; absent = any angle. */
export const SEQUENCE_ANGLE_LIMITS: Readonly<Record<string, number>> = {
  "seq.set_point__legs_extend": 25,
  "seq.legs_extend__release": 25,
  "seq.release__arm_extension": 25,
};

/** Share of pro shots with one identical value that makes a gap uninformative. */
export const FLAT_SHARE = 0.75;

export interface SequenceAttempt {
  readonly player: string;
  readonly angle: number;
  /** Gap id (seq.<from>__<to>) → value; unreliable gaps left out. */
  readonly gaps: Readonly<Record<string, number>>;
}

export interface SequenceBuildConfig {
  readonly percentiles: readonly [number, number];
  readonly minPlayers: number;
  readonly angleLimits: Readonly<Record<string, number>>;
}

export const DEFAULT_SEQUENCE_BUILD_CONFIG: SequenceBuildConfig = {
  percentiles: [0.2, 0.8],
  minPlayers: 3,
  angleLimits: SEQUENCE_ANGLE_LIMITS,
};

export interface SequenceGapReport {
  readonly id: string;
  readonly shots: number;
  readonly players: number;
  readonly median: number;
  readonly angleLimit: number | null;
  readonly scored: boolean;
  readonly why: string | null;
}

export function buildProSequenceThresholds(
  attempts: readonly SequenceAttempt[],
  config: SequenceBuildConfig = DEFAULT_SEQUENCE_BUILD_CONFIG,
): { metrics: Record<string, MetricThreshold>; report: SequenceGapReport[] } {
  const ids = [...new Set(attempts.flatMap((a) => Object.keys(a.gaps)))].sort();
  const metrics: Record<string, MetricThreshold> = {};
  const report: SequenceGapReport[] = [];
  for (const id of ids) {
    const limit = config.angleLimits[id] ?? null;
    const use = attempts.filter(
      (a) =>
        Number.isFinite(a.gaps[id]) && (limit === null || a.angle <= limit),
    );
    const perPlayer = new Map<string, number>();
    for (const a of use)
      perPlayer.set(a.player, (perPlayer.get(a.player) ?? 0) + 1);
    // Every pro counts equally: each shot weighs 1 / (that pro's shots).
    const pts = use.map((a) => ({
      v: a.gaps[id]!,
      w: 1 / perPlayer.get(a.player)!,
    }));
    const [plo, phi] = config.percentiles;
    const lo = weightedQuantile(pts, plo);
    const hi = weightedQuantile(pts, phi);
    const median = weightedQuantile(pts, 0.5);
    // No information: most pro shots have the very same value (the two events
    // land on the same frame), so the band collapses onto it.
    // Shares are pro-weighted, like the band.
    const counts = new Map<number, number>();
    const shares = new Map<number, number>();
    for (const p of pts) {
      counts.set(p.v, (counts.get(p.v) ?? 0) + 1);
      shares.set(p.v, (shares.get(p.v) ?? 0) + p.w);
    }
    const flat =
      pts.length > 0 &&
      Math.max(...shares.values()) >= FLAT_SHARE * perPlayer.size;
    const why =
      pts.length === 0
        ? "no usable shots"
        : flat
          ? `no spread: the two events land on the same frame in ${Math.max(...counts.values())} of ${pts.length} pro shots`
          : perPlayer.size < config.minPlayers
            ? `only ${perPlayer.size} pros`
            : null;
    const scored = why === null;
    if (pts.length > 0) {
      metrics[id] = {
        band: [lo, hi],
        weight: scored ? 1 : 0,
        tightness: scored ? 1 : 0,
        coverage: 1,
        category: "sequencing",
        label: labelFor(id),
        reportedOnly: !scored,
      };
    }
    report.push({
      id,
      shots: pts.length,
      players: perPlayer.size,
      median,
      angleLimit: limit,
      scored,
      why,
    });
  }
  return { metrics, report };
}

/** Replaces every sequencing entry of a thresholds file with `seq`. */
export function withSequencing<
  T extends { metrics: Record<string, MetricThreshold> },
>(thresholds: T, seq: Record<string, MetricThreshold>): T {
  const metrics: Record<string, MetricThreshold> = {};
  for (const [id, m] of Object.entries(thresholds.metrics))
    if (m.category !== "sequencing") metrics[id] = m;
  for (const [id, m] of Object.entries(seq)) metrics[id] = m;
  const sorted = Object.fromEntries(
    Object.keys(metrics)
      .sort()
      .map((k) => [k, metrics[k]!]),
  );
  return { ...thresholds, metrics: sorted };
}
