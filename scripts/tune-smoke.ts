#!/usr/bin/env npx tsx
/**
 * Smoke test for the metric tuning page (/tune): the app's scores load,
 * a window edit re-scores and re-ranks live, an export saves (to a temporary
 * folder), and a poses.json measures in the page.
 *
 *   npm run test:tune     (builds the bundles first)
 */
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { chromium } from "playwright";

const PORT = 3400 + Math.floor(Math.random() * 500);
const tuning = fs.mkdtempSync(path.join(os.tmpdir(), "tune-"));
const server = spawn("npx", ["tsx", "server.ts", String(PORT)], {
  env: { ...process.env, TUNING_DIR: tuning },
  stdio: "ignore",
  detached: true,
});
const fail = (msg: string): never => {
  throw new Error(msg);
};
const stop = () => {
  try {
    process.kill(-server.pid!, "SIGKILL");
  } catch {
    /* gone */
  }
};
const watchdog = setTimeout(() => {
  console.error("tune smoke: FAILED — timed out");
  stop();
  process.exit(1);
}, 120_000);

async function main(): Promise<void> {
  const base = `http://localhost:${PORT}`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/tune/data`)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  // CHROMIUM_PATH: a preinstalled browser when the pinned one is not downloaded.
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  const page = await browser.newPage({
    viewport: { width: 1500, height: 900 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => void d.accept());
  await page.goto(`${base}/tune`);
  await page.waitForSelector(".sh");
  const shots = await page.locator(".sh").count();
  if (shots < 60) fail(`only ${shots} shots listed`);
  console.log(`[smoke] ${shots} shots`);

  const klay = async () =>
    (
      await page
        .locator("#rankMain tr", { hasText: "Klay Thompson" })
        .innerText()
    ).replace(/\s+/g, " ");
  await page.click('button[data-tab="rankings"]');
  const before = await klay();
  if (!before.includes("97.1") || !before.includes("94.0"))
    fail(`Klay not at the app's Form 97.1 / Timing 94.0: ${before}`);

  await page.click('button[data-tab="windows"]');
  await page.fill(
    'input[data-id="release.elbow_lift"][data-f="passMin"]',
    "130",
  );
  await page.waitForTimeout(300);
  if ((await page.textContent("#changes")) !== "1") fail("edit not counted");
  await page.click('button[data-tab="rankings"]');
  const after = await klay();
  if (after === before) fail("Klay's row did not change");
  console.log(`[smoke] Klay: ${before} → ${after}`);

  await page.click("#openExport");
  await page.fill("#exName", "smoke");
  await page.click("#exSave");
  await page.waitForTimeout(500);
  const saved = JSON.parse(
    fs.readFileSync(path.join(tuning, "smoke.json"), "utf8"),
  );
  if (
    saved.checks["release.elbow_lift"].passMin !== 130 ||
    saved.changes.length !== 1
  )
    fail("export content");
  console.log("[smoke] export saved");

  await page.click('button[data-tab="shots"]');
  await page.click("#openLoad");
  await page.fill("#ldName", "Loaded clip");
  await page.setInputFiles(
    "#ldPoses",
    "reference-data/fault-clips/clip-7/poses.json",
  );
  await page.click("#ldGo");
  await page.waitForSelector('.sh:has-text("Loaded clip #1")', {
    timeout: 30_000,
  });
  console.log(
    `[smoke] loaded: ${await page.locator('.sh:has-text("Loaded clip")').count()} shots`,
  );

  if (errors.length) fail(`page errors: ${errors.join("; ")}`);
  await browser.close();
}

main()
  .then(() => {
    console.log("tune smoke: OK");
    clearTimeout(watchdog);
    stop();
    process.exit(0);
  })
  .catch((e) => {
    console.error(`tune smoke: FAILED — ${(e as Error).message}`);
    stop();
    process.exit(1);
  });
