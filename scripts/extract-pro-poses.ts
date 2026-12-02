#!/usr/bin/env npx tsx
/**
 * Extracts poses.json for pro reference clips in headless Chromium, with the
 * app's MediaPipe settings (see ./extract-pro-poses.entry.ts), following ONE
 * person — the shooter — through the clip.
 *
 *   npx tsx scripts/extract-pro-poses.ts [--force] [--select-only] [player[/clip] ...]
 *
 * Clips are reference-data/players/<player>/<clip>/ folders holding a video
 * (mp4 / webm; Chromium can't open .mov — remux with
 * `ffmpeg -i in.mov -map 0:v:0 -c copy out.mp4`).
 *
 * Two steps:
 *  1. Detection (by default the app's settings: one person, VIDEO mode;
 *     see NUM_POSES / POSE_MODE) → `candidates.json` (local only,
 *     gitignored; skipped when present unless --force).
 *  2. Selection → `poses.json`: the shooter's track, followed frame to frame
 *     from a seed (nearest hips, similar body size). The seed is the clip's
 *     `track.json` ({ "frame": 120, "x": 0.45 } = at that frame, the person
 *     whose hips are nearest x), else the biggest person in the first frame
 *     with anyone. --select-only re-runs just this step (after editing
 *     track.json).
 */
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const PROS =
  process.env.PROS_DIR ?? path.join(ROOT, "reference-data", "players");
const MEDIAPIPE = path.join(ROOT, "app", "static", "mediapipe");
const FPS = 30;
/**
 * People per frame. Default 1 with VIDEO mode = exactly the app's settings.
 * NUM_POSES=3 POSE_MODE=IMAGE finds everyone in every frame and follows the
 * shooter (a coach or rebounder in the picture); in practice MediaPipe's
 * person detector still misses a shooter who overlaps someone, so attempts
 * are checked by eye either way and excluded when the track isn't on the
 * shooter.
 */
const NUM_POSES = Number(process.env.NUM_POSES ?? 1);
/** VIDEO (the app's mode) or IMAGE (every frame detected on its own). */
const MODE = (process.env.POSE_MODE ?? "VIDEO") as "IMAGE" | "VIDEO";

const args = process.argv.slice(2);
const force = args.includes("--force");
const selectOnly = args.includes("--select-only");
const only = args.filter((a) => !a.startsWith("--"));

interface Landmark {
  x: number;
  y: number;
  z?: number;
  visibility: number;
}
interface Candidates {
  fps: number;
  totalFrames: number;
  width: number;
  height: number;
  frames: { frameIndex: number; timestamp: number; candidates: Landmark[][] }[];
}

function clips(): {
  player: string;
  clip: string;
  dir: string;
  video: string;
}[] {
  const out: { player: string; clip: string; dir: string; video: string }[] =
    [];
  for (const player of fs.readdirSync(PROS).sort()) {
    if (player.startsWith("_")) continue;
    const pdir = path.join(PROS, player);
    if (!fs.statSync(pdir).isDirectory()) continue;
    for (const clip of fs.readdirSync(pdir).sort()) {
      const dir = path.join(pdir, clip);
      if (!fs.statSync(dir).isDirectory()) continue;
      const video = fs.readdirSync(dir).find((f) => /\.(mp4|webm)$/i.test(f));
      if (!video) continue;
      if (
        only.length &&
        !only.some((o) => o === player || o === `${player}/${clip}`)
      )
        continue;
      out.push({ player, clip, dir, video });
    }
  }
  return out;
}

// ---- selection ------------------------------------------------------------------

interface Body {
  /** Hip centre, x in frame heights (aspect-correct), y in frame heights. */
  hx: number;
  hy: number;
  /** Shoulder centre → hip centre length (frame heights). */
  torso: number;
}

function body(lm: Landmark[], aspect: number): Body | null {
  const [ls, rs, lh, rh] = [lm[11], lm[12], lm[23], lm[24]];
  if (!ls || !rs || !lh || !rh) return null;
  const hx = ((lh.x + rh.x) / 2) * aspect;
  const hy = (lh.y + rh.y) / 2;
  const sx = ((ls.x + rs.x) / 2) * aspect;
  const sy = (ls.y + rs.y) / 2;
  const torso = Math.hypot(hx - sx, hy - sy);
  return torso > 0 ? { hx, hy, torso } : null;
}

/** Cost of `b` continuing the track last seen as `ref` (lower = same person). */
const cost = (b: Body, ref: Body) =>
  Math.hypot(b.hx - ref.hx, b.hy - ref.hy) / ref.torso +
  2 * Math.abs(Math.log(b.torso / ref.torso));

/** Accept a match below this cost; after a gap (camera cut) a looser one. */
const MAX_COST = 1.2;
const MAX_COST_AFTER_GAP = 3;
const GAP_FRAMES = 6;

export function selectTrack(
  c: Candidates,
  seed: { frame: number; x: number } | null,
): { landmarks: Landmark[] | null; picked: number | null }[] {
  const aspect = c.width / c.height;
  const bodies = c.frames.map((f) => f.candidates.map((l) => body(l, aspect)));
  // Seed frame and candidate.
  let s = seed?.frame ?? c.frames.findIndex((f) => f.candidates.length > 0);
  if (s < 0) return c.frames.map(() => ({ landmarks: null, picked: null }));
  s = Math.max(0, Math.min(c.frames.length - 1, s));
  while (s < c.frames.length && c.frames[s]!.candidates.length === 0) s++;
  const pick0 = bodies[s]!.map((b, i) => ({ b, i }))
    .filter((x): x is { b: Body; i: number } => x.b !== null)
    .sort((a, b) =>
      seed
        ? Math.abs(a.b.hx / aspect - seed.x) -
          Math.abs(b.b.hx / aspect - seed.x)
        : b.b.torso - a.b.torso,
    )[0];
  const out: { landmarks: Landmark[] | null; picked: number | null }[] =
    c.frames.map(() => ({ landmarks: null, picked: null }));
  if (!pick0) return out;
  out[s] = { landmarks: c.frames[s]!.candidates[pick0.i]!, picked: pick0.i };
  for (const dir of [1, -1]) {
    let ref = pick0.b;
    let since = 0;
    for (let i = s + dir; i >= 0 && i < c.frames.length; i += dir) {
      since++;
      let best: { i: number; cost: number; b: Body } | null = null;
      bodies[i]!.forEach((b, j) => {
        if (!b) return;
        const k = cost(b, ref);
        if (!best || k < best.cost) best = { i: j, cost: k, b };
      });
      const limit = since > GAP_FRAMES ? MAX_COST_AFTER_GAP : MAX_COST;
      const b = best as { i: number; cost: number; b: Body } | null;
      if (b && b.cost <= limit) {
        out[i] = { landmarks: c.frames[i]!.candidates[b.i]!, picked: b.i };
        ref = b.b;
        since = 0;
      }
    }
  }
  return out;
}

// ---- detection ------------------------------------------------------------------

const TYPES: Record<string, string> = {
  ".js": "application/javascript",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

async function detectAll(
  todo: { player: string; clip: string; dir: string; video: string }[],
): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pro-extract-"));
  const bundle = path.join(tmp, "extract.js");
  await esbuild.build({
    entryPoints: [path.join(ROOT, "scripts", "extract-pro-poses.entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    outfile: bundle,
    logLevel: "error",
  });
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<!doctype html><script src="/extract.js"></script>`);
      return;
    }
    let file: string | null = null;
    if (p === "/extract.js") file = bundle;
    else if (p.startsWith("/mediapipe/"))
      file = path.join(MEDIAPIPE, p.slice("/mediapipe/".length));
    else if (p.startsWith("/video/"))
      file = path.join(PROS, p.slice("/video/".length));
    const safe =
      file &&
      (file === bundle ||
        file.startsWith(MEDIAPIPE + path.sep) ||
        file.startsWith(PROS + path.sep));
    if (!safe || !fs.existsSync(file!)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        TYPES[path.extname(file!).toLowerCase()] ?? "application/octet-stream",
    });
    fs.createReadStream(file!).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  // A pre-installed Chromium when the package's own download isn't there.
  const pre = process.env.PW_CHROMIUM ?? "/opt/pw-browsers/chromium";
  const browser = await chromium.launch(
    fs.existsSync(pre) ? { executablePath: pre } : {},
  );
  try {
    for (const c of todo) {
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.error(`  page error: ${e.message}`));
      await page.goto(`http://localhost:${port}/`);
      const t0 = Date.now();
      const url = `/video/${c.player}/${c.clip}/${c.video}`;
      const res = (await page.evaluate(
        ([u, fps, n, mode]) =>
          (
            window as unknown as {
              extract: (u: string, o: object) => Promise<unknown>;
            }
          ).extract(u, { fps, numPoses: n, mode }),
        [url, FPS, NUM_POSES, MODE] as const,
      )) as Candidates;
      fs.writeFileSync(
        path.join(c.dir, "candidates.json"),
        JSON.stringify({
          video: c.video,
          numPoses: NUM_POSES,
          runningMode: MODE,
          ...res,
        }),
      );
      const multi = res.frames.filter((f) => f.candidates.length > 1).length;
      console.log(
        `${c.player}/${c.clip}: ${res.frames.length} frames, ${multi} with 2+ people (${((Date.now() - t0) / 1000).toFixed(0)} s)`,
      );
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const all = clips();
  const todo = selectOnly
    ? []
    : all.filter(
        (c) => force || !fs.existsSync(path.join(c.dir, "candidates.json")),
      );
  if (todo.length) await detectAll(todo);
  for (const c of all) {
    const cf = path.join(c.dir, "candidates.json");
    if (!fs.existsSync(cf)) continue;
    const cand = JSON.parse(fs.readFileSync(cf, "utf8")) as Candidates;
    const tf = path.join(c.dir, "track.json");
    const seed = fs.existsSync(tf)
      ? JSON.parse(fs.readFileSync(tf, "utf8"))
      : null;
    // One person per frame: nothing to choose (the app's own track).
    const track =
      cand.frames.every((f) => f.candidates.length <= 1) && !seed
        ? cand.frames.map((f) => ({
            landmarks: f.candidates[0] ?? null,
            picked: 0,
          }))
        : selectTrack(cand, seed);
    const poses = {
      video: c.video,
      fps: cand.fps,
      totalFrames: cand.totalFrames,
      width: cand.width,
      height: cand.height,
      model: "pose_landmarker_full",
      runningMode: (cand as { runningMode?: string }).runningMode ?? "VIDEO",
      numPoses: NUM_POSES,
      ...(seed ? { trackSeed: seed } : {}),
      extractedAt: new Date().toISOString(),
      frames: cand.frames.map((f, i) => ({
        frameIndex: f.frameIndex,
        timestamp: f.timestamp,
        landmarks: track[i]!.landmarks,
      })),
    };
    fs.writeFileSync(path.join(c.dir, "poses.json"), JSON.stringify(poses));
    const n = track.filter((t) => t.landmarks).length;
    const withPeople = cand.frames.filter((f) => f.candidates.length).length;
    console.log(
      `${c.player}/${c.clip}: poses.json — shooter tracked in ${n}/${cand.frames.length} frames (${withPeople} with anyone)`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
