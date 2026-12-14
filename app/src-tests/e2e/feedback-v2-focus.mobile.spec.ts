import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  onboard,
  openShot,
  practiceShots,
  screen,
  startLiveLoop,
} from "./helpers";

/**
 * Feedback v2, Phase 5 (docs/feedback-v2-plan.md): the feedback focus sheet,
 * opened from practice and review; the focus limits what's spoken and
 * highlighted, never the scores. Screens: test-results/screens/feedback-v2/phase5/.
 */

test.use({ viewport: { width: 390, height: 844 } });

/** seq-release-late through the practice loop (every check). */
const LATE =
  "Ball, at release, waits too long by 10. Legs, at release, too far ahead by 6. Knees, at set point, too bent by 4.";

/** Opens the sheet from practice (the replay loop's camera view). */
async function openFromPractice(page: Page) {
  await page.goto("/practice?e2e=replay");
  await startLiveLoop(page);
  await page.getByTestId("practice-feedback").click();
  await expect(page.getByTestId("feedback-sheet")).toBeVisible();
}

const done = (page: Page) => page.getByTestId("feedback-done").click();
const score = async (page: Page, id: string) =>
  Number((await page.getByTestId(id).textContent())!.match(/[\d.]+$/)![0]);

test("the sheet: presets, pick checks, Custom (screens)", async ({ page }) => {
  test.setTimeout(120_000);
  await onboard(page, "?e2e=replay", "Sheet");
  await openFromPractice(page);
  // No lead and no Sequencing tab: one list of focus areas, All.
  await expect(page.getByTestId("focus-lead-auto")).toHaveCount(0);
  await expect(page.getByTestId("focus-tab-sequencing")).toHaveCount(0);
  await expect(
    page.getByTestId("feedback-preset-all").locator("input"),
  ).toBeChecked();
  await expect(page.getByTestId("feedback-preset-timing")).toBeVisible();
  await screen(page, "phase5", "practice-sheet-open");
  await page.getByTestId("feedback-preset-set-point").click();
  await expect(page.getByTestId("focus-faults").locator("input")).toBeChecked();
  await screen(page, "phase5", "focus-areas");

  // Pick checks: a toggle per keyframe; an edit shows Custom.
  await page.getByTestId("feedback-tab-pick").click();
  const chip = page.getByTestId("feedback-chip-arrival.elbow_lift");
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByTestId("feedback-chip-release.hand_height"),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("feedback-check-elbow_lift").scrollIntoViewIfNeeded();
  await screen(page, "phase5", "pick-checks");
  await page.getByTestId("feedback-tab-focus").click();
  await expect(page.getByTestId("focus-custom")).toBeVisible();
  await screen(page, "phase5", "custom");
  await done(page);
  await expect(page.getByTestId("practice-feedback")).toContainText(
    "Focus: Custom",
  );
});

test("Release: only release items are spoken; review opens at Release", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await onboard(page, "?e2e=replay", "Release");
  await openFromPractice(page);
  await page.getByTestId("feedback-preset-release").click();
  await done(page);

  // All feedback would also say the knees; Release only the lean (spoken at
  // the Finish keyframe, the release preset's frame).
  const [lines] = await practiceShots(page, "generated/fault-lean-back", 1);
  expect(lines).toEqual([
    "Shot captured",
    "Analyzing",
    "Elbow, at finish, too high by 1. Leaning, at finish, too far back by 1. Hands, at finish, too high by 1.",
  ]);
  await openShot(page);
  await expect(page.getByTestId("review-icon-release")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Out-of-focus rows are dimmed, not hidden.
  await page.getByTestId("review-icon-load").click();
  await expect(
    page.getByTestId("review-row-load.knee_bend").locator(".."),
  ).toHaveAttribute("data-focus", "off");
});

test("an unchecked check isn't spoken or highlighted; the score is unchanged", async ({
  page,
}) => {
  test.setTimeout(200_000);
  await onboard(page, "?e2e=replay", "Uncheck");
  let [lines] = await practiceShots(page, "generated/seq-release-late", 1, {
    pause: false,
  });
  expect(lines!.at(-1)).toBe(LATE);
  const before = await score(page, "rep-score-form");
  const beforeT = await score(page, "rep-score-timing");

  // Uncheck the legs at set point (from practice): not spoken, same score.
  await openFromPractice(page);
  await page.getByTestId("feedback-tab-pick").click();
  await page.getByTestId("feedback-chip-setPoint.leg_drive").click();
  await done(page);
  [lines] = await practiceShots(page, "generated/seq-release-late", 1, {
    pause: false,
  });
  expect(lines!.at(-1)).not.toContain("Legs, at release");
  expect(await score(page, "rep-score-form")).toBe(before);
  expect(await score(page, "rep-score-timing")).toBe(beforeT);

  // Review: the row is still red, but dimmed (not highlighted).
  await page.getByTestId("practice-pause").click();
  await openShot(page);
  await expect(page.getByTestId("review-score-form")).toHaveText(
    before.toFixed(1),
  );
  await expect(page.getByTestId("review-score-timing")).toHaveText(
    beforeT.toFixed(1),
  );
  await page.getByTestId("review-icon-setPoint").click();
  const row = page.getByTestId("review-row-setPoint.leg_drive");
  await expect(row).toHaveAttribute("data-band", "red");
  await expect(row.locator("..")).toHaveAttribute("data-focus", "off");

  // The pick survives a reload and is the same in review's sheet.
  await page.reload();
  await page.getByTestId("review-filter").click();
  await page.getByTestId("feedback-tab-pick").click();
  const chip = page.getByTestId("feedback-chip-setPoint.leg_drive");
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  // Back to every check: the full readback.
  await page.getByTestId("feedback-tab-focus").click();
  await page.getByTestId("feedback-preset-all").click();
  await done(page);
  [lines] = await practiceShots(page, "generated/seq-release-late", 1);
  expect(lines!.at(-1)).toBe(LATE);
});
