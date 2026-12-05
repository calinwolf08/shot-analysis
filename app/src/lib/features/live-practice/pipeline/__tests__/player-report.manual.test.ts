/**
 * Per-player metrics and scores, for checking the targets make sense
 * (manual: PLAYER_REPORT=<out.md> npx vitest run player-report).
 *
 * Every approved pro shot, the side-on youth shots and one self-recorded
 * fault clip, scored exactly as the app scores a shot: keyframes from the
 * shot's poses (same padding), then the shipped targets. Values a reviewer
 * flagged as wrong (reference-data/coach-reference.json `excluded`) are left
 * out of the metric averages; the scores are the app's, all checks in.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import type {
  KeyframeTargets,
  PoseData,
  ShotKeyframes,
} from "basketball-shot-analysis";
import {
  POSE_PAD_AFTER,
  POSE_PAD_BEFORE,
  keyframesForPoses,
} from "$lib/features/scoring/keyframes";
import {
  scoreShot,
  type ShotScore,
} from "$lib/features/scoring/feedback/score";
import { analyzeAndScore } from "../core";

const OUT = process.env.PLAYER_REPORT;
const ROOT = resolve(process.cwd(), "..");
const targets = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "static/reference/live-targets-keyframes.json"),
    "utf8",
  ),
) as KeyframeTargets;
const coachRef = JSON.parse(
  readFileSync(join(ROOT, "reference-data/coach-reference.json"), "utf8"),
) as { shots: { id: string; excluded: Record<string, string> }[] };
const excludedOf = new Map(coachRef.shots.map((s) => [s.id, s.excluded]));

interface Row {
  player: string;
  id: string;
  score: ShotScore;
  excluded: Record<string, string>;
}

function scoreWindow(
  poses: { fps?: number; width: number; height: number; frames: PoseData["frames"] },
  start: number,
  end: number,
  hand: "left" | "right",
): ShotScore {
  const frames = poses.frames
    .slice(Math.max(0, start - POSE_PAD_BEFORE), end + POSE_PAD_AFTER + 1)
    .filter((f) => f.landmarks && f.landmarks.length > 0)
    .map((f) => ({
      frameIndex: f.frameIndex,
      t: f.timestamp,
      landmarks: f.landmarks!.map((l) => ({
        x: l.x,
        y: l.y,
        visibility: l.visibility ?? 1,
      })),
    }));
  const kf: ShotKeyframes = keyframesForPoses(
    { fps: poses.fps ?? 30, width: poses.width, height: poses.height, frames },
    hand,
  );
  return scoreShot(kf, targets);
}

type Labels = {
  shots: {
    shotNumber: number;
    startFrame: number;
    endFrame: number;
    status?: string;
  }[];
};

function labeledClip(
  dir: string,
  player: string,
  name: string,
  hand: "left" | "right",
  keep: (s: Labels["shots"][number]) => boolean,
): Row[] {
  const poses = JSON.parse(readFileSync(join(dir, "poses.json"), "utf8"));
  const labels = JSON.parse(
    readFileSync(join(dir, "labels.json"), "utf8"),
  ) as Labels;
  return labels.shots.filter(keep).map((s) => {
    const id = `${name} #${s.shotNumber}`;
    return {
      player,
      id,
      score: scoreWindow(poses, s.startFrame, s.endFrame, hand),
      excluded: excludedOf.get(id) ?? {},
    };
  });
}

const METRICS: { id: string; label: string; unit: string; fmt: (v: number) => string }[] = [
  { id: "seq.set_point", label: "Set point vs leg drive", unit: "% of shot", fmt: (v) => v.toFixed(0) },
  { id: "seq.release", label: "Release vs legs straight", unit: "ms", fmt: (v) => v.toFixed(0) },
  { id: "load.load_depth", label: "Load depth", unit: "ratio", fmt: (v) => v.toFixed(3) },
  { id: "load.hips_over_knees", label: "Hips over knees at load", unit: "torso", fmt: (v) => v.toFixed(2) },
  { id: "rise.ball_path", label: "Ball path at rise", unit: "torso", fmt: (v) => v.toFixed(3) },
  { id: "setPoint.hand_height", label: "Set point hand height", unit: "torso", fmt: (v) => v.toFixed(2) },
  { id: "setPoint.elbow_bend", label: "Set point elbow bend", unit: "°", fmt: (v) => v.toFixed(0) },
  { id: "release.elbow_bend", label: "Release elbow bend", unit: "°", fmt: (v) => v.toFixed(0) },
  { id: "release.back", label: "Lean at release", unit: "°", fmt: (v) => v.toFixed(1) },
];

/** A metric's value and whether it's outside its zone (null: not measured). */
function valueOf(r: Row, id: string): { v: number; out: boolean } | null {
  if (id in r.excluded) return null;
  if (id.startsWith("seq.")) {
    const q = r.score.sequencing.items.find((x) => x.id === id);
    if (!q || q.value === null) return null;
    return { v: q.value, out: (q.score ?? 0) > 0 };
  }
  const s = r.score.form.standards.find((x) => x.id === id);
  if (!s || s.value === null) return null;
  return { v: s.value, out: (s.score ?? 0) > 0 };
}

function zoneOf(id: string): string {
  if (id.startsWith("seq.")) {
    const z = targets.sequencing?.[id];
    return z ? `${z.passMin} to ${z.passMax}` : "";
  }
  const t = targets.checks[id];
  const o = t?.override;
  return o && "passMin" in o && o.passMin !== undefined
    ? `${o.passMin} to ${o.passMax}`
    : "";
}

const stat = (xs: number[]) => ({
  mean: xs.reduce((a, b) => a + b, 0) / xs.length,
  min: Math.min(...xs),
  max: Math.max(...xs),
});

it.skipIf(!OUT)("player metrics report", () => {
  const rows: Row[] = [];
  const players = join(ROOT, "reference-data/players");
  for (const p of readdirSync(players).sort()) {
    if (p.startsWith("_")) continue;
    const info = JSON.parse(
      readFileSync(join(players, p, "player.json"), "utf8"),
    ) as { name: string; shootingHand: "left" | "right" };
    for (const c of readdirSync(join(players, p)).sort()) {
      const dir = join(players, p, c);
      if (!existsSync(join(dir, "labels.json"))) continue;
      rows.push(
        ...labeledClip(
          dir,
          info.name,
          c === "clip-1" ? p : `${p} ${c}`,
          info.shootingHand,
          (s) => s.status === "approved",
        ),
      );
    }
  }
  rows.push(
    ...labeledClip(
      join(ROOT, "reference-data/view-tests/20231018_174116"),
      "Youth (uploaded clip)",
      "youth",
      "right",
      (s) => [1, 2, 8].includes(s.shotNumber),
    ),
  );
  // Me: one fault clip, scored as live practice scores it.
  const SELF = "clip-7";
  const raw = JSON.parse(
    readFileSync(join(ROOT, `reference-data/fault-clips/${SELF}/poses.json`), "utf8"),
  ) as PoseData;
  const pose = {
    ...raw,
    frames: raw.frames.map((f) => ({ ...f, timestamp: f.timestamp / 1000 })),
  };
  const mine = analyzeAndScore(
    pose,
    { shootingHand: "right", profile: "pro-form" },
    targets,
  ).shots;
  mine.forEach((s, i) =>
    rows.push({
      player: `Me (fault clip 7, low arc: hidden)`,
      id: `me #${i + 1}`,
      score: s.score,
      excluded: {},
    }),
  );
  expect(rows.length).toBeGreaterThan(20);

  const order = [...new Set(rows.map((r) => r.player))];
  const lines: string[] = [
    "# Player metrics and scores",
    "",
    "Generated by `PLAYER_REPORT=<out.md> npx vitest run player-report` (app/).",
    "Every approved pro shot, the three side-on youth shots and one of my fault",
    "clips, scored exactly as the app scores a shot against the shipped targets.",
    "Cells: mean (min–max); `out` = shots outside the zone. Values a reviewer",
    "flagged as wrong are left out of the metrics (the scores keep every check).",
    "",
    "## Scores",
    "",
    "| Player | Shots | Sequencing | Form | Shots with a fault |",
    "|---|---|---|---|---|",
  ];
  const fmtStat = (xs: number[], f: (v: number) => string) => {
    if (xs.length === 0) return "–";
    const s = stat(xs);
    return `${f(s.mean)} (${f(s.min)}–${f(s.max)})`;
  };
  for (const p of order) {
    const rs = rows.filter((r) => r.player === p);
    const seq = rs.map((r) => r.score.sequencing.score).filter((x): x is number => x !== null);
    const form = rs.map((r) => r.score.form.score).filter((x): x is number => x !== null);
    const faults = rs.filter((r) => r.score.form.faults.some((f) => f.fails)).length;
    lines.push(
      `| ${p} | ${rs.length} | ${fmtStat(seq, (v) => v.toFixed(0))} | ${fmtStat(form, (v) => v.toFixed(0))} | ${faults} |`,
    );
  }
  for (const m of METRICS) {
    lines.push(
      "",
      `## ${m.label} (${m.unit}; zone ${zoneOf(m.id)})`,
      "",
      "| Player | n | mean (min–max) | out |",
      "|---|---|---|---|",
    );
    for (const p of order) {
      const vs = rows
        .filter((r) => r.player === p)
        .map((r) => valueOf(r, m.id))
        .filter((x): x is { v: number; out: boolean } => x !== null);
      lines.push(
        `| ${p} | ${vs.length} | ${fmtStat(vs.map((x) => x.v), m.fmt)} | ${vs.filter((x) => x.out).length} |`,
      );
    }
  }
  lines.push("", "## Per shot", "", "| Shot | Sequencing | Form | Readback items |", "|---|---|---|---|");
  for (const r of rows) {
    const flag = (id: string) => (id in r.excluded ? " (flagged: wrong value)" : "");
    const items = [
      ...r.score.sequencing.items.filter((q) => (q.score ?? 0) > 0).map((q) => `${q.id} ${q.outOfSequence ? "out of sequence" : (q.direction ?? "")}${flag(q.id)}`),
      ...r.score.form.faults.filter((f) => f.fails).map((f) => `fault ${f.id}`),
      ...r.score.form.standards.filter((s) => (s.score ?? 0) > 0).map((s) => `${s.id} ${s.direction} ${Math.ceil(s.score!)}${flag(s.id)}`),
    ];
    lines.push(
      `| ${r.id} | ${r.score.sequencing.score ?? "–"} | ${r.score.form.score ?? "–"} | ${items.join("; ") || "all in zone"} |`,
    );
  }
  writeFileSync(OUT!, lines.join("\n") + "\n");
});
