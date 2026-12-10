#!/usr/bin/env npx tsx
/**
 * Builds the Sequencing thresholds (the v2 scorecard's `seq.*` entries in
 * thresholds.json) from the REVIEWED pro library, and scores every pro shot
 * against them.
 *
 *   npm run targets:build:pros:sequencing [-- --dry-run]
 *
 * Each approved attempt is measured exactly as the app's replay pipeline does
 * it: pose-only frames, the app's event detection (detectKeyframesFromFrames)
 * on the attempt's detected window, metricsForShot. Bands and rules:
 * src/pro-reference/sequencing-build.ts. Writes the sequencing entries of
 * app/static/reference/thresholds.json and reference/thresholds.json (other
 * metrics untouched) and reference-data/pro-sequencing-report.md.
 */
import * as fs from "fs";
import * as path from "path";
import { detectKeyframesFromFrames } from "../detection/keyframe-phases";
import { flattenMetrics, metricsForShot, type Thresholds } from "../metrics/v2";
import { scoreShot } from "../scoring/v2";
import { upgradeLabels } from "../pro-reference/labels";
import { listLibrary } from "../pro-reference/library";
import {
  DEFAULT_SEQUENCE_BUILD_CONFIG,
  buildProSequenceThresholds,
  withSequencing,
  type SequenceAttempt,
} from "../pro-reference/sequencing-build";

const dryRun = process.argv.includes("--dry-run");
const root = path.resolve("reference-data/players");
const thresholdFiles = [
  path.resolve("app/static/reference/thresholds.json"),
  path.resolve("reference/thresholds.json"),
];
const reportPath = path.resolve("reference-data/pro-sequencing-report.md");
const FPS = 30;

interface Lm {
  x: number;
  y: number;
  z?: number;
  visibility: number;
}
interface PoseFile {
  frames: { frameIndex: number; landmarks: Lm[] | null }[];
}
interface Shot extends SequenceAttempt {
  name: string;
  clip: string;
  shotNumber: number;
  metrics: ReturnType<typeof metricsForShot>;
}

const readJson = <T>(p: string): T =>
  JSON.parse(fs.readFileSync(p, "utf8")) as T;
const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const f = (x: number | null | undefined, d = 0) =>
  x === null || x === undefined || !Number.isFinite(x) ? "–" : x.toFixed(d);
const fs3 = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(3);

async function main(): Promise<void> {
  const shots: Shot[] = [];
  for (const p of await listLibrary(root)) {
    // Comparison players are reported, never part of the bands.
    if (p.bands === false) continue;
    for (const c of p.clips.filter((c) => c.poses)) {
      const dir = path.join(root, p.id, c.id);
      const poses = readJson<PoseFile>(path.join(dir, "poses.json"));
      const labels = upgradeLabels(readJson(path.join(dir, "labels.json")));
      // The app feeds detection the frames with a pose, rebased (replay-pipeline).
      const src: number[] = [];
      const frames = poses.frames
        .filter((fr) => fr.landmarks?.length)
        .map((fr, i) => {
          src.push(fr.frameIndex);
          const lm = fr.landmarks!;
          return {
            frameIndex: i,
            timestamp: i / FPS,
            poseConfidence:
              lm.reduce((s, l) => s + (l.visibility ?? 0), 0) / lm.length,
            landmarks: lm,
          };
        });
      const rebase = (fi: number) => {
        let best = 0;
        src.forEach((s, i) => {
          if (Math.abs(s - fi) < Math.abs(src[best]! - fi)) best = i;
        });
        return best;
      };
      for (const s of labels.shots) {
        if (s.status !== "approved") continue;
        const a = rebase(s.startFrame);
        const b = rebase(s.endFrame);
        const kf = detectKeyframesFromFrames(frames as never, a, b);
        const conf = mean(
          frames.slice(a, b + 1).map((fr) => fr.poseConfidence),
        );
        const metrics = metricsForShot(
          frames as never,
          kf,
          { startFrame: a, endFrame: b },
          {
            fps: FPS,
            cameraOrientation: "side",
            shootingHand: p.shootingHand,
            poseConfidence: conf,
          },
        );
        const gaps: Record<string, number> = {};
        for (const m of flattenMetrics(metrics))
          if (m.id.startsWith("seq.") && m.reliable && Number.isFinite(m.value))
            gaps[m.id] = m.value;
        shots.push({
          player: p.id,
          name: p.name,
          clip: c.id,
          shotNumber: s.shotNumber,
          angle: s.camera?.angle ?? 0,
          gaps,
          metrics,
        });
      }
    }
  }

  const cfg = DEFAULT_SEQUENCE_BUILD_CONFIG;
  const { metrics: seq, report } = buildProSequenceThresholds(shots, cfg);
  const current = readJson<Thresholds>(thresholdFiles[0]!);
  const next = withSequencing(current, seq);

  // Score every pro shot as the app does (scoreShot), and leave-one-pro-out.
  const players = [...new Set(shots.map((s) => s.player))];
  const score = (s: Shot, th: Thresholds) =>
    scoreShot(s.metrics, th).sequencing;
  const lopo = new Map<string, number[]>();
  for (const pl of players) {
    const th = withSequencing(
      current,
      buildProSequenceThresholds(
        shots.filter((s) => s.player !== pl),
        cfg,
      ).metrics,
    );
    lopo.set(
      pl,
      shots
        .filter((s) => s.player === pl)
        .map((s) => score(s, th).score)
        .filter((x): x is number => x !== null),
    );
  }
  const scored = shots.map((s) => ({
    s,
    card: score(s, next),
    old: score(s, current),
  }));

  const L: string[] = [];
  const [plo, phi] = cfg.percentiles;
  L.push(
    "# Pro sequencing thresholds — statistics",
    "",
    `Generated by \`npm run targets:build:pros:sequencing\`. ${shots.length} approved shots from ${players.length} pros (reference-data/players), measured exactly as the app's replay pipeline measures a user's shot (the app's own event detection, no reviewer input).`,
    "",
    `Each gap is the signed time between two consecutive shot events as a share of the shot (positive = in the expected order). Band = ${Math.round(plo * 100)}th–${Math.round(phi * 100)}th percentile of the pooled pro shots, every pro weighted equally. Gaps involving "legs extend" or "arm extension" (found from knee / elbow angles, which read differently off side-on) use only shots within their angle limit. A gap needs ${cfg.minPlayers} pros to be scored; scored gaps weigh equally.`,
    "",
    "Scoring (the app's v2 rule): 100 inside the band, falling smoothly to 0 at two band-widths outside; a gap in the wrong order (sign opposite to the band's middle) scores at most 10. Sequencing score = mean of the scored gaps (0–100, higher is better).",
    "",
    "## Thresholds",
    "",
    "| Gap | Scored | Band | Pro median | Shots | Pros | Angle limit | Previous (placeholder) band |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const r of report) {
    const m = seq[r.id];
    const old = current.metrics[r.id];
    L.push(
      `| ${m?.label ?? r.id} | ${r.scored ? "yes" : `no (${r.why})`} | ${m ? `${fs3(m.band[0])} to ${fs3(m.band[1])}` : "–"} | ${fs3(r.median)} | ${r.shots} | ${r.players} | ${r.angleLimit === null ? "–" : `≤ ${r.angleLimit}°`} | ${old ? `${fs3(old.band[0])} to ${fs3(old.band[1])}${old.reportedOnly ? " (reported only)" : ""}` : "–"} |`,
    );
  }
  L.push(
    "",
    "## Pro scores",
    "",
    "**Leave-one-out** = the pro's shots scored against bands built without them (how a new pro-level shooter would score). **Placeholder** = the same shots against the previous thresholds.",
    "",
    "| Pro | Shots | Sequencing score (mean) | Range | Leave-one-out | In order | Placeholder score |",
    "|---|---|---|---|---|---|---|",
  );
  for (const pl of players) {
    const mine = scored.filter((x) => x.s.player === pl);
    const sc = mine
      .map((x) => x.card.score)
      .filter((x): x is number => x !== null);
    const ord = mine
      .map((x) => x.card.orderScore)
      .filter((x): x is number => x !== null);
    const old = mine
      .map((x) => x.old.score)
      .filter((x): x is number => x !== null);
    L.push(
      `| ${mine[0]!.s.name} | ${mine.length} | ${f(mean(sc))} | ${f(Math.min(...sc))}–${f(Math.max(...sc))} | ${f(mean(lopo.get(pl) ?? []))} | ${f(mean(ord))}% | ${f(mean(old))} |`,
    );
  }
  const all = scored
    .map((x) => x.card.score)
    .filter((x): x is number => x !== null);
  const allLopo = [...lopo.values()].flat();
  L.push(
    "",
    `All pro shots: mean ${f(mean(all))}, leave-one-out ${f(mean(allLopo))}.`,
    "",
    "## Every shot",
    "",
    `| Shot | Angle | Score | ${report.map((r) => seq[r.id]?.label ?? r.id).join(" | ")} |`,
    `|---|---|---|${report.map(() => "---").join("|")}|`,
  );
  for (const { s, card } of scored) {
    const cells = report.map((r) => {
      const m = card.metrics.find((x) => x.id === r.id);
      if (!m || m.value === null) return "–";
      const mark =
        m.weight <= 0 ? "" : m.score === 100 ? "" : ` (${f(m.score)})`;
      return `${fs3(m.value)}${mark}`;
    });
    L.push(
      `| ${s.name} ${s.clip} #${s.shotNumber} | ${f(s.angle)}° | ${f(card.score)} | ${cells.join(" | ")} |`,
    );
  }
  L.push(
    "",
    "Cell = the shot's gap; (n) = its score when outside the band.",
    "",
  );
  fs.writeFileSync(reportPath, L.join("\n"));
  if (!dryRun)
    for (const p of thresholdFiles)
      fs.writeFileSync(p, JSON.stringify(next, null, 2) + "\n");
  console.log(
    `${shots.length} shots, ${players.length} pros → ${report.filter((r) => r.scored).length} scored gaps` +
      (dryRun ? " [dry run: report only]" : ""),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
