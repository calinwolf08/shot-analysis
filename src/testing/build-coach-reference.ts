#!/usr/bin/env npx tsx
/**
 * Measures every reference shot the way the app measures a user's shot, for
 * setting the coach targets (docs/feedback-v2-plan.md, Phase 2):
 *
 * - approved pro shots (reference-data/players),
 * - the side-on youth shots of the multi-angle clip
 *   (reference-data/view-tests/20231018_174116, shots 1, 2 and 8),
 * - the side-on test-data shots (test-data/, no video: values only).
 *
 * For each: the view check, every keyframe check, the sequencing offsets and
 * style, the event frames (for screenshot sheets) and the fault measures.
 * Writes reference-data/coach-reference.json (reference values, not targets).
 *
 *   npm run targets:measure
 */
import * as fs from "fs";
import * as path from "path";
import { EVENT_PAD_AFTER, EVENT_PAD_BEFORE } from "../metrics/v3/labeled";
import type { SignalFrame } from "../metrics/v3/signals";
import { measureCoachShot, type CoachShot } from "../coach/reference";

const OUT = path.resolve("reference-data/coach-reference.json");
const shots: (CoachShot & { excluded: Record<string, string> })[] = [];

type Shot = {
  shotNumber: number;
  startFrame: number;
  endFrame: number;
  status?: string;
  cameraOrientation?: string;
  /** Reviewer flags: check id → why its value is wrong. */
  metricFlags?: Record<string, string>;
};

/**
 * Values left out as doubtful (not flagged in review): check id → reason.
 * Listed in docs/feedback-v2-open-questions.md for the user to confirm.
 */
const DOUBTFUL: Record<string, Record<string, string>> = {
  "jj-redick #1": {
    "release.elbow_bend":
      "pose lost from f54 (camera pans), 3 frames after the detected release: the arm isn't extended yet",
    "release.hand_height": "same: release read before the arm extends",
    "release.back": "same: release read before the arm extends",
  },
  "damian-lillard #3": {
    "setPoint.hand_height":
      "shooting arm lost in the rise (f318-322: the ball is above his head, the skeleton's arm at chest and shoulder level; dark sleeve on a dark arena)",
    "setPoint.elbow_bend": "same: arm landmarks wrong at set point",
  },
};
function clip(
  dir: string,
  source: CoachShot["source"],
  hand: "left" | "right",
  keep: (s: Shot) => boolean,
  video: string | null,
  name: string,
) {
  const read = (f: string) =>
    JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const P = read("poses.json") as {
    width: number;
    height: number;
    fps?: number;
    frames: SignalFrame[];
  };
  for (const s of (read("labels.json") as { shots: Shot[] }).shots) {
    if (!keep(s)) continue;
    const frames = P.frames.slice(
      Math.max(0, s.startFrame - EVENT_PAD_BEFORE),
      s.endFrame + EVENT_PAD_AFTER + 1,
    );
    const id = `${name} #${s.shotNumber}`;
    const m = measureCoachShot(frames, {
      id,
      source,
      clip: path.relative(process.cwd(), dir),
      shot: s.shotNumber,
      video,
      fps: P.fps ?? 30,
      width: P.width,
      height: P.height,
      shootingHand: hand,
    });
    const drop = { ...(s.metricFlags ?? {}), ...(DOUBTFUL[id] ?? {}) };
    const checks = Object.fromEntries(
      Object.entries(m.checks).filter(([k]) => !(k in drop)),
    );
    shots.push({ ...m, checks, excluded: drop });
  }
}

const players = path.resolve("reference-data/players");
for (const p of fs.readdirSync(players).sort()) {
  const info = JSON.parse(
    fs.readFileSync(path.join(players, p, "player.json"), "utf8"),
  );
  for (const c of fs.readdirSync(path.join(players, p)).sort()) {
    const dir = path.join(players, p, c);
    if (!fs.existsSync(path.join(dir, "labels.json"))) continue;
    const name = c === "clip-1" ? p : `${p} ${c}`;
    clip(
      dir,
      "pro",
      info.shootingHand,
      (s) => s.status === "approved",
      path.relative(process.cwd(), path.join(dir, "video.mp4")),
      name,
    );
  }
}
clip(
  path.resolve("reference-data/view-tests/20231018_174116"),
  "youth",
  "right",
  (s) => [1, 2, 8].includes(s.shotNumber),
  "(local only) 20231018_174116.mp4",
  "youth",
);
const td = path.resolve("test-data");
for (const d of fs.readdirSync(td).sort()) {
  const dir = path.join(td, d);
  if (!fs.existsSync(path.join(dir, "labels.json"))) continue;
  clip(
    dir,
    "test",
    "right",
    (s) => String(s.cameraOrientation ?? "").startsWith("side"),
    null,
    d,
  );
}

fs.writeFileSync(
  OUT,
  JSON.stringify(
    {
      note: "Reference values for the coach targets (npm run targets:measure). Measured as the app measures a user's shot. Not targets: see reference-data/coach-targets.json.",
      shots,
    },
    null,
    1,
  ) + "\n",
);
const by = (s: CoachShot["source"]) => shots.filter((x) => x.source === s);
console.log(
  `Wrote ${path.relative(process.cwd(), OUT)}: ${by("pro").length} pro, ${by("youth").length} youth, ${by("test").length} test shots.`,
);
