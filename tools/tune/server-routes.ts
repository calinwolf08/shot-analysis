/**
 * Server routes for the metric tuning page (`/tune`, tools/tune/main.ts).
 *
 *   GET  /tune                         - The page
 *   GET  /dist/tune.js(.map)           - Its bundle (npm run build:browser)
 *   GET  /api/tune/data                - App targets + every validation shot's
 *                                        stored keyframes (reference-data/
 *                                        metric-cache.json) + where each
 *                                        shot's poses / video are
 *   GET  /api/tune/file?src=<key>&f=poses.json|video
 *                                      - A source's poses or its local video
 *                                        (range requests, so it seeks)
 *   GET  /api/tune/exports             - Saved tunings (reference-data/tuning)
 *   GET  /api/tune/exports/<name>      - One saved tuning
 *   POST /api/tune/exports             - Save { name, data }
 */
import * as http from "http";
import * as fs from "fs/promises";
import { createReadStream } from "fs";
import * as path from "path";

const ROOT = process.cwd();
const CACHE = path.join(ROOT, "reference-data", "metric-cache.json");
const TARGETS = path.join(
  ROOT,
  "app",
  "static",
  "reference",
  "live-targets-keyframes.json",
);
const TUNING_DIR =
  process.env.TUNING_DIR ?? path.join(ROOT, "reference-data", "tuning");
const PAGE = path.join(ROOT, "tools", "tune", "tune.html");
const BUNDLE = path.join(ROOT, "dist", "tune.js");
const VIDEO_RE = /\.(mp4|mov|webm|m4v)$/i;
const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

interface CacheFile {
  sources: Record<string, { shots: { id: string; group: string }[] }>;
}

export interface TuneSource {
  /** Folder under the repo, e.g. reference-data/players/klay-thompson/clip-1. */
  readonly key: string;
  readonly poses: boolean;
  /** Video file name in the folder (local only, gitignored), or null. */
  readonly video: string | null;
  /**
   * Keyframe frames count only frames that have landmarks (fault clips,
   * measured through the live-practice core); otherwise they are the
   * poses' frameIndex values.
   */
  readonly rebased: boolean;
}

function json(res: http.ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function cache(): Promise<CacheFile> {
  return JSON.parse(await fs.readFile(CACHE, "utf8")) as CacheFile;
}

async function sourceInfo(key: string, group: string): Promise<TuneSource> {
  const dir = path.join(ROOT, key);
  let files: string[] = [];
  try {
    files = await fs.readdir(dir);
  } catch {
    /* gone */
  }
  return {
    key,
    poses: files.includes("poses.json"),
    video: files.find((f) => VIDEO_RE.test(f)) ?? null,
    rebased: group === "fault-clip",
  };
}

/** A safe export name: letters, digits, - and _. */
export const exportName = (s: string) =>
  s
    .replace(/\.json$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .slice(0, 80);

async function sendFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  file: string,
): Promise<void> {
  const stat = await fs.stat(file);
  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/json";
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && VIDEO_RE.test(file)) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2]
      ? Math.min(Number(range[2]), stat.size - 1)
      : stat.size - 1;
    res.writeHead(206, {
      "Content-Type": type,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
    });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
  });
  createReadStream(file).pipe(res);
}

/** The /tune routes; true when handled. */
export async function handleTune(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
): Promise<boolean> {
  const p = url.pathname;
  if (req.method === "GET" && p === "/tune") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(await fs.readFile(PAGE, "utf8"));
    return true;
  }
  if (
    req.method === "GET" &&
    (p === "/dist/tune.js" || p === "/dist/tune.js.map")
  ) {
    try {
      const body = await fs.readFile(
        p.endsWith(".map") ? `${BUNDLE}.map` : BUNDLE,
        "utf8",
      );
      res.writeHead(200, {
        "Content-Type": p.endsWith(".map")
          ? "application/json"
          : "application/javascript",
      });
      res.end(body);
    } catch {
      json(res, { error: "Bundle not built: run npm run build:browser" }, 404);
    }
    return true;
  }
  if (req.method === "GET" && p === "/api/tune/data") {
    const c = await cache();
    const sources: TuneSource[] = [];
    const shots: unknown[] = [];
    for (const [key, s] of Object.entries(c.sources)) {
      if (s.shots.length === 0) continue;
      sources.push(await sourceInfo(key, s.shots[0]!.group));
      for (const shot of s.shots) shots.push({ ...shot, source: key });
    }
    json(res, {
      targets: JSON.parse(await fs.readFile(TARGETS, "utf8")),
      sources,
      shots,
    });
    return true;
  }
  if (req.method === "GET" && p === "/api/tune/file") {
    const key = url.searchParams.get("src") ?? "";
    const f = url.searchParams.get("f") ?? "";
    // Only the folders the cache names (no path from the request is trusted).
    const c = await cache();
    const s = c.sources[key];
    if (!s || (f !== "poses.json" && f !== "video")) {
      json(res, { error: "Not found" }, 404);
      return true;
    }
    const info = await sourceInfo(key, s.shots[0]?.group ?? "");
    const name = f === "video" ? info.video : info.poses ? "poses.json" : null;
    if (!name) {
      json(res, { error: "Not found" }, 404);
      return true;
    }
    await sendFile(req, res, path.join(ROOT, key, name));
    return true;
  }
  if (p === "/api/tune/exports" && req.method === "GET") {
    let files: string[] = [];
    try {
      files = (await fs.readdir(TUNING_DIR)).filter((f) => f.endsWith(".json"));
    } catch {
      /* none yet */
    }
    json(res, { exports: files.sort().map((f) => f.slice(0, -5)) });
    return true;
  }
  if (p.startsWith("/api/tune/exports/") && req.method === "GET") {
    const name = exportName(
      decodeURIComponent(p.slice("/api/tune/exports/".length)),
    );
    try {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(await fs.readFile(path.join(TUNING_DIR, `${name}.json`), "utf8"));
    } catch {
      json(res, { error: "Not found" }, 404);
    }
    return true;
  }
  if (p === "/api/tune/exports" && req.method === "POST") {
    const body = JSON.parse(await readBody(req)) as {
      name?: string;
      data?: unknown;
    };
    const name = exportName(body.name ?? "");
    if (!name || !body.data) {
      json(res, { error: "name and data are required" }, 400);
      return true;
    }
    await fs.mkdir(TUNING_DIR, { recursive: true });
    const file = path.join(TUNING_DIR, `${name}.json`);
    await fs.writeFile(file, JSON.stringify(body.data, null, 2) + "\n");
    json(res, { success: true, name, path: path.relative(ROOT, file) });
    return true;
  }
  return false;
}
