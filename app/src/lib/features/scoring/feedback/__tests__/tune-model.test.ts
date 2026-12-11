/**
 * The validator's tuning model (tools/tune/model.ts): the app's settings
 * reproduce the app's scores, and edits move them as the offline
 * experiments did (docs/band-experiment-load-depth-ball-path.md).
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { KeyframeTargets } from "basketball-shot-analysis";
import { scoreShot } from "../score";
import {
  applyParams,
  diffParams,
  exportParams,
  importParams,
  paramsFromTargets,
  playerRows,
  scoreAll,
  type TuneParams,
  type TuneShot,
} from "../../../../../../../tools/tune/model";

const ROOT = resolve(process.cwd(), "..");
const targets = JSON.parse(
  readFileSync(join(ROOT, "app/static/reference/live-targets-keyframes.json"), "utf8"),
) as KeyframeTargets;
const cache = JSON.parse(
  readFileSync(join(ROOT, "reference-data/metric-cache.json"), "utf8"),
) as { sources: Record<string, { shots: TuneShot[] }> };
const shots = Object.values(cache.sources).flatMap((s) => s.shots);
const app = paramsFromTargets(targets);

const klay = (p: TuneParams) =>
  playerRows(scoreAll(shots, targets, p)).find((r) => r.player === "Klay Thompson")!;
const round1 = (x: number | null) => Math.round(x! * 10) / 10;
/** Within 0.1 (the offline sheets rounded half to even). */
const near = (x: number | null, want: number) =>
  expect(Math.abs(x! - want)).toBeLessThanOrEqual(0.1 + 1e-9);
const withCheck = (p: TuneParams, id: string, w: Partial<TuneParams["checks"][string]>) => ({
  ...p,
  checks: { ...p.checks, [id]: { ...p.checks[id]!, ...w } },
});

describe("tuning model", () => {
  it("reads the app's windows", () => {
    expect(app.checks["load.load_depth"]).toMatchObject({
      passMin: 0.66,
      passMax: 1,
      rampSd: 0.03,
      scored: true,
      ideal: [0.77, 1],
    });
    expect(app.checks["release.hand_height"]?.scored).toBe(false);
    expect(app.checks["rise.ball_path"]?.scored).toBe(false);
    expect(app.scoring.worstWeight).toBe(0.25);
  });

  it("the app's settings give the app's scores, shot by shot", () => {
    const results = scoreAll(shots, targets, app);
    expect(results.length).toBeGreaterThan(60);
    for (const r of results)
      expect(r.overall).toBe(scoreShot(r.shot.keyframes, targets).score);
  });

  it("matches the offline experiments for Klay", () => {
    // D31: no load depth upper limit, ball path hidden.
    expect(round1(klay(app).overall)).toBe(97.4);
    expect(klay(app).sequencing).toBe(100);
    // The windows before D31 give the earlier experiments' numbers.
    const before = withCheck(
      withCheck(app, "load.load_depth", { passMax: 0.88, ideal: [0.77, 0.88] }),
      "rise.ball_path",
      { scored: true },
    );
    expect(round1(klay(before).overall)).toBe(79.4);
    near(klay(withCheck(before, "load.load_depth", { passMax: 0.95 })).overall, 81.3);
    near(
      klay(withCheck(withCheck(before, "load.load_depth", { passMax: 0.95 }), "rise.ball_path", { scored: false }))
        .overall,
      93.1,
    );
    near(klay({ ...before, scoring: { ...before.scoring, worstWeight: 0 } }).overall, 89);
  });

  it("disabling a fault removes its threshold", () => {
    const p = { ...app, faults: { ...app.faults, elbow_hitch: { ...app.faults.elbow_hitch!, enabled: false } } };
    expect(applyParams(targets, p).faults?.elbow_hitch).toBeUndefined();
  });

  it("ranks players, ties sharing a rank", () => {
    const rows = playerRows(scoreAll(shots, targets, app));
    const ranks = rows.map((r) => r.rank.overall).filter((x) => x !== null);
    expect(Math.min(...(ranks as number[]))).toBe(1);
    // Ties (equal to one decimal) share a rank.
    const fake = (player: string, overall: number) =>
      ({ shot: { player, group: "pro" }, overall, sequencing: null, form: null, items: [] }) as never;
    const t = playerRows([fake("a", 90.04), fake("b", 89.96), fake("c", 80)]);
    expect(t.map((r) => r.rank.overall)).toEqual([1, 1, 3]);
  });

  it("exports the changes and imports them back", () => {
    const tuned = withCheck(app, "load.load_depth", { passMax: 0.95, ideal: [0.77, 0.92] });
    expect(diffParams(app, tuned)).toEqual([
      { id: "load.load_depth", field: "passMax", app: 1, tuned: 0.95 },
      { id: "load.load_depth", field: "ideal", app: [0.77, 1], tuned: [0.77, 0.92] },
    ]);
    const off = { ...tuned, faults: { ...tuned.faults, head_drift: { ...tuned.faults.head_drift!, enabled: false } } };
    const x = JSON.parse(JSON.stringify(exportParams("t", app, off)));
    expect(x.disabledFaults).toEqual(["head_drift"]);
    expect(importParams(app, x)).toEqual(off);
    expect(importParams(app, JSON.parse(JSON.stringify(off)))).toEqual(off);
  });
});
