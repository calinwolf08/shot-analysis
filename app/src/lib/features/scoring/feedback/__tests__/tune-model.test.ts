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
  readFileSync(
    join(ROOT, "app/static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
const cache = JSON.parse(
  readFileSync(join(ROOT, "reference-data/metric-cache.json"), "utf8"),
) as { sources: Record<string, { shots: TuneShot[] }> };
const shots = Object.values(cache.sources).flatMap((s) => s.shots);
const app = paramsFromTargets(targets);

const klay = (p: TuneParams) =>
  playerRows(scoreAll(shots, targets, p)).find(
    (r) => r.player === "Klay Thompson",
  )!;
const round1 = (x: number | null) => Math.round(x! * 10) / 10;
const withCheck = (
  p: TuneParams,
  id: string,
  w: Partial<TuneParams["checks"][string]>,
) => ({
  ...p,
  checks: { ...p.checks, [id]: { ...p.checks[id]!, ...w } },
});

describe("tuning model", () => {
  it("reads the app's windows", () => {
    // D33: a "too bent" knee floor at Rise replaces load depth; D34: and a
    // "too straight" ceiling; D36: the zone is the pros' 10th–90th
    // percentile, and no ideal band (the whole zone is full points); D43:
    // the 9 range pros, one vote each.
    expect(app.checks["load.knee_bend"]).toMatchObject({
      passMin: 88,
      passMax: 158,
      rampSd: 8,
      scored: true,
      ideal: [88, 158],
    });
    expect(app.checks["load.load_depth"]).toBeUndefined();
    expect(app.checks["release.hand_height"]?.scored).toBe(false);
    expect(app.scoring.faultPoints).toBe(40);
  });

  it("the app's settings give the app's scores, shot by shot", () => {
    const results = scoreAll(shots, targets, app);
    expect(results.length).toBeGreaterThan(60);
    for (const r of results)
      expect({ form: r.form, timing: r.timing }).toEqual({
        form: scoreShot(r.shot.keyframes, targets).scores.form,
        timing: scoreShot(r.shot.keyframes, targets).scores.timing,
      });
  });

  it("matches the offline experiments for Klay", () => {
    // D31: no load depth upper limit, ball path hidden; D33: Set point always
    // counted; D34: #2's straight knees at Load (173°) count.
    // D37: elbow and hand positions; D38: the elbow as an angle, the hands
    // in arm lengths. D39: the ball waits 75–83 ms at set point (2–3).
    // D41: Form and Timing. D42: the wait counts half while the legs rise
    // and the first 35 ms are free: Timing 94.
    expect(round1(klay(app).form)).toBe(97.1);
    expect(round1(klay(app).timing)).toBe(94);
    // A shorter hold limit can only lower Timing.
    const narrow = withCheck(app, "arrival.hold", {
      passMax: 5,
      ideal: [0, 5],
    });
    expect(klay(narrow).timing!).toBeLessThan(klay(app).timing!);
    expect(klay(narrow).form).toBe(klay(app).form);
  });

  it("disabling a fault removes its threshold", () => {
    const p = {
      ...app,
      faults: {
        ...app.faults,
        elbow_hitch: { ...app.faults.elbow_hitch!, enabled: false },
      },
    };
    expect(applyParams(targets, p).faults?.elbow_hitch).toBeUndefined();
  });

  it("ranks players, ties sharing a rank", () => {
    const rows = playerRows(scoreAll(shots, targets, app));
    const ranks = rows.map((r) => r.rank.form).filter((x) => x !== null);
    expect(Math.min(...(ranks as number[]))).toBe(1);
    // Ties (equal to one decimal) share a rank.
    const fake = (player: string, form: number) =>
      ({
        shot: { player, group: "pro" },
        form,
        timing: null,
        items: [],
      }) as never;
    const t = playerRows([fake("a", 90.04), fake("b", 89.96), fake("c", 80)]);
    expect(t.map((r) => r.rank.form)).toEqual([1, 1, 3]);
  });

  it("exports the changes and imports them back", () => {
    const tuned = withCheck(app, "load.knee_bend", {
      passMin: 95,
      ideal: [100, 159],
    });
    expect(diffParams(app, tuned)).toEqual([
      { id: "load.knee_bend", field: "passMin", app: 88, tuned: 95 },
      {
        id: "load.knee_bend",
        field: "ideal",
        app: [88, 158],
        tuned: [100, 159],
      },
    ]);
    const off = {
      ...tuned,
      faults: {
        ...tuned.faults,
        head_drift: { ...tuned.faults.head_drift!, enabled: false },
      },
    };
    const x = JSON.parse(JSON.stringify(exportParams("t", app, off)));
    expect(x.disabledFaults).toEqual(["head_drift"]);
    expect(importParams(app, x)).toEqual(off);
    expect(importParams(app, JSON.parse(JSON.stringify(off)))).toEqual(off);
  });
});
