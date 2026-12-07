import { writeFileSync, mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { listShots, onboard, openShot, practiceShots } from "./helpers";

/**
 * UX walkthrough (manual: UX_WALKTHROUGH=1 npx playwright test ux-walkthrough):
 * one rep practiced through the replay loop (UX_FIXTURE; default fault clip
 * 1, rep 1: set point early), then every review page. Writes screenshots,
 * the spoken lines and the stored shot to ../docs/ux-walkthrough/<fixture>/.
 */

const FIXTURE = process.env.UX_FIXTURE ?? "fault-clips/clip-1-rep1";
const OUT = `../docs/ux-walkthrough/${FIXTURE.replace(/\//g, "-")}`;
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
test.skip(!process.env.UX_WALKTHROUGH, "manual: UX_WALKTHROUGH=1");

let n = 0;
const snap = async (page: Page, name: string) => {
  n++;
  await page.screenshot({
    path: `${OUT}/${String(n).padStart(2, "0")}-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
};

test(`walkthrough: ${FIXTURE}`, async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await onboard(page, "?e2e=replay", "Walkthrough");
  // Half speed: the headless browser can't keep up with 30 fps, and a
  // dropped-frame shot loses the end of the arm extension (UX_SPEED to vary).
  const [lines] = await practiceShots(page, FIXTURE, 1, {
    pause: false,
    speed: Number(process.env.UX_SPEED ?? 0.5),
    timeoutMs: 90_000,
  });
  await expect(page.getByTestId("rep-feedback")).toBeVisible();
  await snap(page, "practice-card");

  await page.getByTestId("practice-pause").click();
  await openShot(page);
  await expect(page.getByTestId("review-skeleton")).toBeVisible();
  await snap(page, "review-opens");

  // Sequencing: each chip.
  await page.getByTestId("review-tab-sequencing").click();
  const chips = page.locator('[data-testid^="review-seq-chip-"]');
  const ids: string[] = [];
  for (let i = 0; i < (await chips.count()); i++) {
    const id = (await chips.nth(i).getAttribute("data-testid"))!.replace(
      "review-seq-chip-",
      "",
    );
    ids.push(id);
    await chips.nth(i).click();
    await snap(page, `sequencing-${id}`);
  }

  // Form: each keyframe.
  await page.getByTestId("review-tab-form").click();
  for (const k of ["setup", "load", "rise", "setPoint", "release"]) {
    await page.getByTestId(`review-icon-${k}`).click();
    await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
      "data-keyframe",
      k,
    );
    await snap(page, `form-${k}`);
  }

  const seq = await page.getByTestId("review-score-sequencing").textContent();
  const form = await page.getByTestId("review-score-form").textContent();
  // What the live loop stored, for checking against the offline analysis.
  writeFileSync(
    `${OUT}/stored-shot.json`,
    JSON.stringify((await listShots(page))[0], null, 1),
  );
  writeFileSync(
    `${OUT}/spoken.json`,
    JSON.stringify(
      { spoken: lines, sequencing: seq, form, chips: ids },
      null,
      2,
    ) + "\n",
  );
});
