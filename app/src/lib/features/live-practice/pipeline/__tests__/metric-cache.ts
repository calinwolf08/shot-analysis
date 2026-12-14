/**
 * Metric cache (reference-data/metric-cache.json): each validation shot's
 * measured keyframes (checks, sequencing, faults), so reports and scoring
 * experiments score from stored metrics instead of re-running pose → metrics.
 *
 * A source (one poses.json) is re-measured only when its poses or the
 * measuring code change: each entry stores the poses' hash and the
 * algorithm hash (the built library, the app's keyframe / pipeline code and
 * the schema version). Scores are never cached: they come from the targets.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  KEYFRAME_SCHEMA_VERSION,
  type KeyframeTargets,
  type PoseData,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import {
  POSE_PAD_AFTER,
  POSE_PAD_BEFORE,
  keyframesForPoses,
} from "$lib/features/scoring/keyframes";
import { analyzeAndScore } from "../core";

export const ROOT = resolve(process.cwd(), "..");
export const CACHE_FILE = join(ROOT, "reference-data/metric-cache.json");

export type ShotGroup = "pro" | "youth" | "fault-clip";

export interface CachedShot {
  /** "buddy-hield #3", "youth #1", "clip-7 #2". */
  readonly id: string;
  readonly player: string;
  readonly group: ShotGroup;
  /** false: a comparison pro (player.json "bands": false), not in the ideal bands. */
  readonly inBands?: false;
  /** Fault clips: the practiced fault. */
  readonly fault?: string;
  readonly keyframes: ShotKeyframes;
}

interface CacheFile {
  readonly note: string;
  readonly sources: Record<
    string,
    { poses: string; algorithm: string; shots: CachedShot[] }
  >;
}

const sha = (s: string | Buffer) =>
  createHash("sha1").update(s).digest("hex").slice(0, 16);

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? e.name === "__tests__"
          ? []
          : filesUnder(join(dir, e.name))
        : [join(dir, e.name)],
    )
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort();
}

/** Everything that turns poses into metrics. */
function algorithmHash(): string {
  const app = resolve(process.cwd(), "src/lib/features");
  const files = [
    join(ROOT, "dist/index.js"),
    // The library's measuring code (dist/index.js only re-exports it).
    ...filesUnder(join(ROOT, "src/metrics")),
    ...filesUnder(join(app, "scoring/keyframes")),
    ...filesUnder(join(app, "live-practice/pipeline")),
    ...filesUnder(join(app, "analysis")),
  ];
  return sha(
    [
      String(KEYFRAME_SCHEMA_VERSION),
      ...files.map((f) => readFileSync(f)),
    ].join("\0"),
  );
}

type RawPoses = {
  fps?: number;
  width: number;
  height: number;
  frames: PoseData["frames"];
};

type Labels = {
  shots: {
    shotNumber: number;
    startFrame: number;
    endFrame: number;
    status?: string;
  }[];
};

/** A labeled shot's keyframes, from its window (the app's padding). */
function windowKeyframes(
  poses: RawPoses,
  start: number,
  end: number,
  hand: "left" | "right",
): ShotKeyframes {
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
  return keyframesForPoses(
    { fps: poses.fps ?? 30, width: poses.width, height: poses.height, frames },
    hand,
  );
}

interface Source {
  key: string;
  poses: string;
  /** Other files the shots depend on (labels, player info): a change re-measures. */
  deps?: string[];
  measure: (poses: RawPoses) => CachedShot[];
}

function labeledSource(
  dir: string,
  player: string,
  name: string,
  group: ShotGroup,
  hand: "left" | "right",
  keep: (s: Labels["shots"][number]) => boolean,
): Source {
  return {
    key: dir.slice(ROOT.length + 1),
    poses: join(dir, "poses.json"),
    deps: [join(dir, "labels.json"), join(dir, "..", "player.json")],
    measure: (poses) => {
      const labels = JSON.parse(
        readFileSync(join(dir, "labels.json"), "utf8"),
      ) as Labels;
      return labels.shots.filter(keep).map((s) => ({
        id: `${name} #${s.shotNumber}`,
        player,
        group,
        keyframes: windowKeyframes(poses, s.startFrame, s.endFrame, hand),
      }));
    },
  };
}

function sources(targets: KeyframeTargets): Source[] {
  const out: Source[] = [];
  const players = join(ROOT, "reference-data/players");
  for (const p of readdirSync(players).sort()) {
    if (p.startsWith("_")) continue;
    const info = JSON.parse(
      readFileSync(join(players, p, "player.json"), "utf8"),
    ) as { name: string; shootingHand: "left" | "right"; bands?: boolean };
    for (const c of readdirSync(join(players, p)).sort()) {
      const dir = join(players, p, c);
      if (!existsSync(join(dir, "labels.json"))) continue;
      const src = labeledSource(
        dir,
        info.name,
        c === "clip-1" ? p : `${p} ${c}`,
        "pro",
        info.shootingHand,
        (s) => s.status === "approved",
      );
      out.push(
        info.bands === false
          ? {
              ...src,
              measure: (poses) =>
                src
                  .measure(poses)
                  .map((x) => ({ ...x, inBands: false as const })),
            }
          : src,
      );
    }
  }
  out.push(
    labeledSource(
      join(ROOT, "reference-data/view-tests/20231018_174116"),
      "Youth (uploaded clip)",
      "youth",
      "youth",
      "right",
      (s) => [1, 2, 8].includes(s.shotNumber),
    ),
  );
  // Self-recorded fault clips: the live-practice core finds the shots.
  const faults = join(ROOT, "reference-data/fault-clips");
  const manifest = JSON.parse(
    readFileSync(join(faults, "manifest.json"), "utf8"),
  ) as {
    clips: { clip: string; fault: string; shootingHand: "left" | "right" }[];
  };
  for (const c of manifest.clips) {
    out.push({
      key: `reference-data/fault-clips/${c.clip}`,
      poses: join(faults, c.clip, "poses.json"),
      measure: (raw) => {
        // The extractor stores timestamps in ms; PoseData carries seconds.
        const pose = {
          ...raw,
          fps: raw.fps ?? 30,
          frames: raw.frames.map((f) => ({
            ...f,
            timestamp: f.timestamp / 1000,
          })),
        } as unknown as PoseData;
        return analyzeAndScore(
          pose,
          { shootingHand: c.shootingHand, profile: "pro-form" },
          targets,
        ).shots.map((s, i) => ({
          id: `${c.clip} #${i + 1}`,
          player: `Me (${c.clip})`,
          group: "fault-clip" as const,
          fault: c.fault,
          keyframes: s.analysis.keyframes!,
        }));
      },
    });
  }
  return out;
}

/**
 * Every validation shot's keyframes: from the cache, re-measuring (and
 * rewriting the cache) only the sources whose poses or algorithm changed.
 */
export function loadMetricCache(targets: KeyframeTargets): {
  shots: CachedShot[];
  remeasured: string[];
} {
  const cache: CacheFile = existsSync(CACHE_FILE)
    ? (JSON.parse(readFileSync(CACHE_FILE, "utf8")) as CacheFile)
    : { note: "", sources: {} };
  const algorithm = algorithmHash();
  const next: CacheFile["sources"] = {};
  const remeasured: string[] = [];
  for (const s of sources(targets)) {
    const text = readFileSync(s.poses);
    const poses = sha(
      Buffer.concat([
        text,
        ...(s.deps ?? []).filter(existsSync).map((d) => readFileSync(d)),
      ]),
    );
    const hit = cache.sources[s.key];
    if (hit && hit.poses === poses && hit.algorithm === algorithm) {
      next[s.key] = hit;
      continue;
    }
    remeasured.push(s.key);
    next[s.key] = {
      poses,
      algorithm,
      shots: s.measure(JSON.parse(text.toString("utf8")) as RawPoses),
    };
  }
  const changed =
    remeasured.length > 0 ||
    Object.keys(cache.sources).length !== Object.keys(next).length;
  if (changed)
    writeFileSync(
      CACHE_FILE,
      JSON.stringify(
        {
          note: "Generated by app/src/lib/features/live-practice/pipeline/__tests__/metric-cache.ts: each validation shot's measured keyframes. Re-measured automatically when a source's poses or the measuring code change.",
          sources: next,
        },
        null,
        0,
      ) + "\n",
    );
  return {
    shots: Object.values(next).flatMap((x) => x.shots),
    remeasured,
  };
}
