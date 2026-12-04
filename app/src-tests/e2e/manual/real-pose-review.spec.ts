/**
 * Real-pose review screens (feedback v2, Phase 7): a recorded side-on shot
 * plays as the camera (`?liveVideo=`) through REAL MediaPipe; after one shot
 * the practice card, today's drawer, the Shots list and the review (both tabs,
 * each keyframe) are screenshotted at 390×844 for review against the mock.
 *
 *   LIVE_VIDEO=/path/to/side-on-shot.webm npx playwright test \
 *     src-tests/e2e/manual/real-pose-review.spec.ts --project chromium --trace off
 *
 * Screens: test-results/screens/feedback-v2/phase7-real/. Skips without
 * LIVE_VIDEO (no real footage is committed).
 */
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { onboard, screen, startLiveLoop } from "../helpers";

const VIDEO = process.env.LIVE_VIDEO;
/** The clip seeks after each tap: let the frame land before the screenshot. */
const settle = (page: import("@playwright/test").Page) =>
  page.waitForTimeout(500);

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 300_000 });

test("real shot: card, drawer, list and review screens", async ({ page }) => {
  test.skip(!VIDEO || !existsSync(VIDEO), "set LIVE_VIDEO to a shot clip");
  const bytes = readFileSync(VIDEO!);
  await page.route(
    (u) => u.pathname === "/__livevideo",
    (route) => route.fulfill({ contentType: "video/webm", body: bytes }),
  );
  await onboard(page, "?e2e=device", "Real");
  await page.goto("/practice?e2e=device&liveVideo=/__livevideo");
  await page.getByTestId("practice-loop").waitFor({ timeout: 150_000 });
  await startLiveLoop(page);

  // One shot read back: the card shows its scores and items.
  const card = page.getByTestId("rep-feedback");
  await expect(card).toBeVisible({ timeout: 240_000 });
  await expect(page.getByTestId("rep-score-form")).toHaveText(/\d+\.\d$/);
  const phase = "phase7-real";
  await screen(page, phase, "practice-card");
  await page.getByTestId("practice-pause").click();
  await page.getByTestId("rep-drawer-toggle").click();
  await expect(page.getByTestId("rep-row-1")).toBeVisible();
  await screen(page, phase, "practice-drawer");

  // The drawer row opens the shot's review.
  await page.getByTestId("rep-row-1").click();
  await expect(page.getByTestId("review-skeleton")).toBeVisible();
  await screen(page, phase, "review-open");
  await page.getByTestId("review-tab-sequencing").click();
  const chips = page.locator('[data-testid^="review-seq-chip-"]');
  for (let c = 0; c < (await chips.count()); c++) {
    const chip = chips.nth(c);
    await chip.click();
    const id = (await chip.getAttribute("data-testid"))!.replace(
      "review-seq-chip-",
      "",
    );
    await settle(page);
    await screen(page, phase, `review-seq-${id}`);
  }
  await page.getByTestId("review-tab-form").click();
  for (const k of ["setup", "load", "rise", "setPoint", "release"]) {
    await page.getByTestId(`review-icon-${k}`).click();
    await page.getByTestId("review-rows").scrollIntoViewIfNeeded();
    await settle(page);
    await screen(page, phase, `review-form-${k}`);
  }
  await page.getByTestId("review-icon-load").click();
  await page.getByTestId("review-row-load.load_depth").click();
  await page.getByTestId("review-skeleton").scrollIntoViewIfNeeded();
  await settle(page);
  await screen(page, phase, "review-form-load-depth");

  await page.getByTestId("tab-shots").click();
  await expect(page.locator('[data-testid^="shot-row-"]')).toHaveCount(1);
  await screen(page, phase, "shots-list");
});
