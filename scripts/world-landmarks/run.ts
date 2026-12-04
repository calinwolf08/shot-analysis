/**
 * Re-runs the app's MediaPipe settings on pro clips and saves the 2D and
 * world (3D, metres) landmarks of every detected person per frame to
 * reference-data/players/<player>/<clip>/world-landmarks.json.
 *
 *   npx tsx scripts/world-landmarks/run.ts <player>/<clip> [...]
 *
 * Used by reference-data/camera-angle-experiments.md. Needs the clip's
 * local video.mp4.
 */
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { chromium } from "playwright";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const PROS = path.join(ROOT, "reference-data/players");
const MP = path.join(ROOT, "app/static/mediapipe");
const HERE = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, "node_modules/.cache/world-landmarks");
const clips = process.argv.slice(2);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const bundle = path.join(OUT, "bundle.js");
  await esbuild.build({ entryPoints: [path.join(HERE, "entry.ts")], bundle: true, format: "iife", platform: "browser", outfile: bundle, logLevel: "error", nodePaths: [path.join(ROOT, "node_modules")] });
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p === "/") { res.writeHead(200, { "Content-Type": "text/html" }); res.end(`<!doctype html><script src="/b.js"></script>`); return; }
    const file = p === "/b.js" ? bundle : p.startsWith("/mediapipe/") ? path.join(MP, p.slice(11)) : p.startsWith("/video/") ? path.join(PROS, p.slice(7)) : null;
    if (!file || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(file);
    res.writeHead(200, { "Content-Type": ext === ".js" ? "text/javascript" : ext === ".wasm" ? "application/wasm" : ext === ".mp4" ? "video/mp4" : "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as any).port;
  for (const c of clips) {
    const out = path.join(PROS, c, "world-landmarks.json");
    if (fs.existsSync(out)) continue;
    const pre = process.env.PW_CHROMIUM ?? "/opt/pw-browsers/chromium";
    const browser = await chromium.launch(fs.existsSync(pre) ? { executablePath: pre } : {});
    const page = await browser.newPage();
    await page.goto(`http://localhost:${port}/`);
    const t0 = Date.now();
    const r: any = await page.evaluate((u) => (window as any).extract(u, { fps: 30, numPoses: 1, mode: "VIDEO" }), `/video/${c}/video.mp4`);
    fs.writeFileSync(out, JSON.stringify(r));
    console.log(`${c}: ${r.frames.length} frames (${((Date.now() - t0) / 1000) | 0}s)`);
    await browser.close();
  }
  server.close();
})();
