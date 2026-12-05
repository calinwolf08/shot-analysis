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

const BP = "Ball, at rise, too far out from body by 1.";
const HIPS = "Hips, at load, too low by 1.";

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

test("the sheet: lead, tabs, presets, pick checks, Custom (screens)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await onboard(page, "?e2e=replay", "Sheet");
  await openFromPractice(page);
  // Auto: opens on Sequencing, Focus areas, All.
  await expect(
    page.getByTestId("focus-lead-auto").locator("input"),
  ).toBeChecked();
  await expect(page.getByTestId("focus-tab-sequencing")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("focus-lead-note")).toHaveText(
    "Auto: up to 3 items, sequencing first, then faults, then form.",
  );
  await screen(page, "phase5", "practice-sheet-open");
  await screen(page, "phase5", "lead-auto");
  await expect(
    page.getByTestId("feedback-preset-all").locator("input"),
  ).toBeChecked();
  await page.getByTestId("feedback-preset-all").scrollIntoViewIfNeeded();
  await screen(page, "phase5", "seq-focus-areas");

  // Sequencing Pick checks: the 2 scored checks toggle; Dip and Rise are style.
  await page.getByTestId("feedback-tab-pick").click();
  await expect(
    page.getByTestId("focus-check-seq.dip").locator("input"),
  ).toHaveCount(0);
  await expect(page.getByTestId("focus-check-seq.dip")).toContainText("Style");
  await page.getByTestId("focus-check-seq.release").click();
  await expect(
    page.getByTestId("focus-check-seq.release").locator("input"),
  ).not.toBeChecked();
  await page.getByTestId("focus-check-seq.release").scrollIntoViewIfNeeded();
  await screen(page, "phase5", "seq-pick-checks");
  // With 2 checks, Release off is the Set point preset (no Custom).
  await page.getByTestId("feedback-tab-focus").click();
  await expect(
    page.getByTestId("feedback-preset-set-point").locator("input"),
  ).toBeChecked();
  await page.getByTestId("feedback-preset-all").click();
  await expect(page.getByTestId("focus-custom")).toHaveCount(0);

  // Form: lead Form, Focus areas with the Faults switch.
  await page.getByTestId("focus-lead-form").click();
  await page.getByTestId("focus-tab-form").click();
  await page.getByTestId("feedback-preset-set-point").click();
  await expect(page.getByTestId("focus-faults").locator("input")).toBeChecked();
  await page.getByTestId("focus-lead-note").scrollIntoViewIfNeeded();
  await screen(page, "phase5", "form-focus-areas");

  // Pick checks: a toggle per keyframe; an edit shows Custom.
  await page.getByTestId("feedback-tab-pick").click();
  const chip = page.getByTestId("feedback-chip-setPoint.elbow_bend");
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByTestId("feedback-chip-release.hand_height"),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("feedback-check-elbow_bend").scrollIntoViewIfNeeded();
  await screen(page, "phase5", "form-pick-checks");
  await page.getByTestId("feedback-tab-focus").click();
  await expect(page.getByTestId("focus-custom")).toBeVisible();
  await screen(page, "phase5", "custom");
  await done(page);
  await expect(page.getByTestId("practice-feedback")).toContainText(
    "Focus: Form",
  );
});

test("Form → Release: only release items are spoken; review opens on Form at Release", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await onboard(page, "?e2e=replay", "Release");
  await openFromPractice(page);
  await page.getByTestId("focus-lead-form").click();
  await page.getByTestId("focus-tab-form").click();
  await page.getByTestId("feedback-preset-release").click();
  await done(page);

  // Auto would say the lean and the ball path; Form → Release only the lean.
  const [lines] = await practiceShots(page, "generated/fault-lean-back", 1);
  expect(lines).toEqual([
    "Shot captured",
    "Analyzing",
    "Leaning, at release, too far back by 1.",
  ]);
  await openShot(page);
  await expect(page.getByTestId("review-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("review-icon-release")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Out-of-focus rows are dimmed, not hidden.
  await page.getByTestId("review-icon-rise").click();
  await expect(
    page.getByTestId("review-row-rise.ball_path").locator(".."),
  ).toHaveAttribute("data-focus", "off");
});

test("an unchecked sequencing check isn't spoken or highlighted; the score is unchanged; Auto restores the order", async ({
  page,
}) => {
  test.setTimeout(200_000);
  await onboard(page, "?e2e=replay", "Uncheck");
  const full = `Release out of sequence, starts after legs straight. ${HIPS} ${BP}`;
  let [lines] = await practiceShots(page, "generated/seq-release-late", 1, {
    pause: false,
  });
  expect(lines!.at(-1)).toBe(full);
  const seqBefore = await score(page, "rep-score-sequencing");

  // Uncheck Release (from practice): not spoken, same Sequencing score.
  await openFromPractice(page);
  await page.getByTestId("feedback-tab-pick").click();
  await page.getByTestId("focus-check-seq.release").click();
  await done(page);
  [lines] = await practiceShots(page, "generated/seq-release-late", 1, {
    pause: false,
  });
  expect(lines!.at(-1)).toBe(`${HIPS} ${BP}`);
  expect(await score(page, "rep-score-sequencing")).toBe(seqBefore);

  // Review: the Release chip is still red, but dimmed (not highlighted).
  await page.getByTestId("practice-pause").click();
  await openShot(page);
  await expect(page.getByTestId("review-score-sequencing")).toHaveText(
    seqBefore.toFixed(1),
  );
  // Auto without Release: the worst item in focus is Form's ball path.
  await expect(page.getByTestId("review-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByTestId("review-tab-sequencing").click();
  const chip = page.getByTestId("review-seq-chip-seq.release");
  await expect(chip).toHaveAttribute("data-band", "red");
  await expect(chip).toHaveAttribute("data-focus", "off");

  // The pick survives a reload and is the same in review's sheet.
  await page.reload();
  await page.getByTestId("review-filter").click();
  await page.getByTestId("feedback-tab-pick").click();
  await expect(
    page.getByTestId("focus-check-seq.release").locator("input"),
  ).not.toBeChecked();
  // Back to every check and Auto: the full readback, in priority order.
  await page.getByTestId("focus-check-seq.release").click();
  await page.getByTestId("focus-lead-auto").click();
  await done(page);
  [lines] = await practiceShots(page, "generated/seq-release-late", 1);
  expect(lines!.at(-1)).toBe(full);
});
