#!/usr/bin/env npx tsx
/**
 * Finds the shot attempts in pro reference clips with the app's shot
 * detector (ShotDetector + the app's boundary setting, as in the replay
 * pipeline) and writes them to each clip's labels.json (v2) as `unreviewed`
 * attempts with the automatic camera-angle estimate. Attempts already in a
 * labels.json are kept; only new, non-overlapping windows are added.
 *
 *   npx tsx scripts/detect-pro-attempts.ts [player[/clip] ...]
 *   npx tsx scripts/detect-pro-attempts.ts --add <player>/<clip>:<release>,<release>,...
 *
 * --add adds attempts the detector missed, given the (approximate) release
 * frame of each, with a window like the detector's own (release ± 11 frames:
 * the app's windows run from about the load to just after the release).
 * Attempts found by the detector are noted "found by the app detector";
 * hand-added ones "added by hand (missed by the app detector)".
 */
import * as fs from "fs";
import * as path from "path";
import { ShotDetector } from "../src/detection/integrated-shot-detector";
import {
  newAttempt,
  upgradeLabels,
  type AttemptLabel,
} from "../src/pro-reference/labels";
import { measureKeyframeAttempt } from "../src/pro-reference/keyframe-build";

const PROS =
  process.env.PROS_DIR ?? path.join(process.cwd(), "reference-data", "players");
/** The app's boundary setting (app replay-pipeline APP_SHOT_DETECTOR). */
const APP_SHOT_DETECTOR = { boundaryConfig: { velocityThreshold: 0.0085 } };

interface Lm {
  x: number;
  y: number;
  z?: number;
  visibility: number;
}
interface Poses {
  video?: string;
  width: number;
  height: number;
  fps?: number;
  frames: { frameIndex: number; timestamp: number; landmarks: Lm[] | null }[];
}

const argv = process.argv.slice(2);
const addAt = argv.indexOf("--add");
const adds = new Map<string, number[]>();
if (addAt >= 0) {
  for (const spec of argv.slice(addAt + 1)) {
    const [clip, list] = spec.split(":");
    adds.set(clip!, list!.split(",").map(Number));
  }
}
const only = addAt >= 0 ? [...adds.keys()] : argv;
/** Hand-added window around a release frame (frames before / after). */
const ADD_BEFORE = 11;
const ADD_AFTER = 11;
for (const player of fs.readdirSync(PROS).sort()) {
  if (player.startsWith("_")) continue;
  const pdir = path.join(PROS, player);
  if (!fs.statSync(pdir).isDirectory()) continue;
  const info = JSON.parse(
    fs.readFileSync(path.join(pdir, "player.json"), "utf8"),
  );
  for (const clip of fs.readdirSync(pdir).sort()) {
    const cdir = path.join(pdir, clip);
    if (!fs.statSync(cdir).isDirectory()) continue;
    if (
      only.length &&
      !only.some((o) => o === player || o === `${player}/${clip}`)
    )
      continue;
    const posesPath = path.join(cdir, "poses.json");
    if (!fs.existsSync(posesPath)) continue;
    const poses = JSON.parse(fs.readFileSync(posesPath, "utf8")) as Poses;
    // Pose-only frames, as the app feeds the detector; map back to source frames.
    const tracked = poses.frames.filter(
      (f) => f.landmarks && f.landmarks.length,
    );
    const shots = new ShotDetector(APP_SHOT_DETECTOR).processFrames(
      tracked.map((f) => ({
        landmarks: f.landmarks!,
        poseConfidence:
          f.landmarks!.reduce((s, l) => s + (l.visibility ?? 0), 0) /
          f.landmarks!.length,
      })) as never,
    );
    const labelsPath = path.join(cdir, "labels.json");
    const existing = fs.existsSync(labelsPath)
      ? upgradeLabels(
          JSON.parse(fs.readFileSync(labelsPath, "utf8")),
          poses.video,
        )
      : upgradeLabels({ video: poses.video ?? "", labeledBy: "claude" });
    const overlaps = (s: { startFrame: number; endFrame: number }) =>
      existing.shots.some(
        (e) => s.startFrame <= e.endFrame && s.endFrame >= e.startFrame,
      );
    const added: AttemptLabel[] = [];
    const windows =
      addAt >= 0
        ? (adds.get(`${player}/${clip}`) ?? []).map((r) => ({
            startFrame: Math.max(0, r - ADD_BEFORE),
            endFrame: Math.min(poses.frames.length - 1, r + ADD_AFTER),
            notes: "added by hand (missed by the app detector)",
          }))
        : shots.map((s) => ({
            startFrame: tracked[s.frameRange.start]!.frameIndex,
            endFrame: tracked[s.frameRange.end]!.frameIndex,
            notes: "found by the app detector",
          }));
    for (const w of windows) {
      const { startFrame, endFrame } = w;
      if (
        overlaps({ startFrame, endFrame }) ||
        added.some((e) => startFrame <= e.endFrame && endFrame >= e.startFrame)
      ) {
        console.log(
          `  ${player}/${clip}: ${startFrame}-${endFrame} overlaps an attempt; skipped`,
        );
        continue;
      }
      const a = { ...newAttempt(startFrame, endFrame), notes: w.notes };
      const m = measureKeyframeAttempt(poses as never, a, {
        shootingHand: info.shootingHand,
      });
      const cam = m.autoCamera;
      added.push({
        ...a,
        camera: cam
          ? {
              autoAngle: round1(cam.angle),
              autoDetail: {
                shoulders: round1(cam.shoulders),
                hips: round1(cam.hips),
                frames: [cam.frames[0]!, cam.frames.at(-1)!],
              },
              angle: round1(cam.angle),
              source: "auto",
              confirmed: false,
              standingOpen: cam.standingOpen,
            }
          : null,
      });
    }
    const out = upgradeLabels(
      {
        ...existing,
        labeledBy: existing.labeledBy || "claude",
        labeledAt: new Date().toISOString(),
        shots: [...existing.shots, ...added],
      },
      poses.video,
    );
    fs.writeFileSync(labelsPath, JSON.stringify(out, null, 2) + "\n");
    console.log(
      `${player}/${clip}: ${addAt >= 0 ? "by hand" : `${shots.length} detected`}, ${added.length} added, ${out.shots.length} attempts`,
    );
  }
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
