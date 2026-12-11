import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { onboard, openShot, practiceShots, screen } from "./helpers";

/**
 * Feedback v2, Phase 4 (docs/feedback-v2-plan.md): the shot review, one
 * Form page with one score (docs/sequencing-redesign-confirmation.md), on
 * shots practiced through the replay loop.
 * Screens: test-results/screens/feedback-v2/phase4/ (docs/feedback-v2-screens.md).
 */

test.use({ viewport: { width: 390, height: 844 } });

async function practiceAndOpen(
  page: Page,
  fixture: string,
  fakecam = false,
): Promise<string> {
  await onboard(page, "?e2e=replay", "Review");
  const [lines] = await practiceShots(page, fixture, 1, { fakecam });
  await openShot(page);
  await expect(page.getByTestId("review-skeleton")).toBeVisible();
  return lines!.at(-1)!;
}

const num = async (l: Locator) => Number(await l.textContent());
const shot = async (page: Page, name: string, el?: Locator) => {
  if (el) await el.scrollIntoViewIfNeeded();
  await screen(page, "phase4", name);
};

test("timing: legs at set point and the hold, drawn on the body; Arrival only when it fails", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/seq-release-late");
  expect(line).toBe(
    "Legs, at set point, too far ahead by 6. Hold, at set point, too long by 2. Hips, at load, too low by 1.",
  );
  // One score, no tabs.
  await expect(page.getByTestId("review-tab-sequencing")).toHaveCount(0);
  const score = page.getByTestId("review-score");
  const n = await num(score);
  await expect(score).toHaveAttribute(
    "data-band",
    n >= 80 ? "green" : n >= 60 ? "yellow" : "red",
  );
  // Opens on the worst item: the legs straight when the release starts.
  await expect(page.getByTestId("review-icon-setPoint")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const legs = page.getByTestId("review-row-setPoint.leg_drive");
  await expect(legs).toContainText("Release before legs straight");
  await expect(legs).toHaveAttribute("data-band", "red");
  await legs.click();
  const stage = page.getByTestId("review-skeleton");
  await expect(stage).toHaveAttribute("data-selected", "setPoint.leg_drive");
  // Where the leg should be: a ghost leg at the limit, and which way it's off.
  await expect(stage).toHaveAttribute("data-zone", "ghost");
  await expect(stage).toHaveAttribute("data-label", "knees too straight");
  await shot(page, "timing-legs-at-set-point", page.getByTestId("review-rows"));
  await expect(page.getByTestId("review-row-setPoint.hold")).toBeVisible();

  // The hold fails, so Arrival is shown, between Rise and Set point.
  const arrival = page.getByTestId("review-icon-arrival");
  await expect(arrival).toBeVisible();
  await arrival.click();
  await expect(stage).toHaveAttribute("data-keyframe", "arrival");
  await expect(page.getByTestId("review-badge")).toHaveText("Arrival");
  await page.getByTestId("review-row-arrival.leg_drive").click();
  await expect(stage).toHaveAttribute("data-zone", "ghost");
  await shot(page, "timing-arrival", page.getByTestId("review-rows"));
});

test("timing: set at the bottom says the knees are still bending", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/style-two-motion-bottom");
  await page.getByTestId("review-icon-arrival").click();
  const row = page.getByTestId("review-row-arrival.leg_drive");
  await expect(row).toContainText("too slow");
  await row.click();
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-label",
    "knees still bending",
  );
  await shot(page, "timing-still-going-down", page.getByTestId("review-rows"));
});

test("an in-zone shot has no Arrival keyframe", async ({ page }) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/seq-base");
  await expect(page.getByTestId("review-icon-setPoint")).toBeVisible();
  await expect(page.getByTestId("review-icon-arrival")).toHaveCount(0);
  await expect(page.getByTestId("review-tick-arrival")).toHaveCount(0);
});

test("form: a fault is first on its keyframe and marks the chip and scrubber", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/fault-shoulder-shrug");
  expect(line).toBe(
    "Shoulders, at load, shrugged. Hips, at load, too low by 1.",
  );
  // The fault (red) is the worst item, so the review opens at Load.
  const load = page.getByTestId("review-icon-load");
  await expect(load).toHaveAttribute("aria-pressed", "true");
  await expect(load).toHaveAttribute("data-fault", "true");
  await expect(load).toHaveAttribute("data-band", "red");
  await expect(page.getByTestId("review-tick-load")).toHaveAttribute(
    "data-fault",
    "true",
  );
  await expect(page.getByTestId("review-tick-rise")).toHaveAttribute(
    "data-fault",
    "false",
  );
  const first = page.locator('[data-testid^="review-row-"]').first();
  await expect(first).toHaveAttribute("data-kind", "fault");
  await expect(first).toContainText("FAULT");
  await expect(first).toContainText("Shoulders");
  await shot(page, "form-load-fault", page.getByTestId("review-rows"));

  // The keyframes: each one moves the clip and lists its rows.
  for (const [k, name] of [
    ["setup", "form-setup"],
    ["rise", "form-rise"],
    ["setPoint", "form-set-point"],
  ] as const) {
    await page.getByTestId(`review-icon-${k}`).click();
    await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
      "data-keyframe",
      k,
    );
    await expect(page.getByTestId("review-badge")).not.toBeEmpty();
    await shot(page, name, page.getByTestId("review-rows"));
  }
  // Standard rows select their check on the body (Rise has none since ball
  // path is hidden, D31).
  await page.getByTestId("review-icon-setPoint").click();
  const std = page.locator(
    '[data-testid^="review-row-"][data-kind="standard"]',
  );
  const id = (await std.first().getAttribute("data-testid"))!.replace(
    "review-row-",
    "",
  );
  await std.first().click();
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-selected",
    id,
  );

  // A check measured on its own frame (Load depth: at the deepest knee bend,
  // after the Load frame) moves the stage there, still at Load; the others
  // go back to the Load frame (open question 12).
  const scrub = page.getByTestId("review-scrubber");
  await page.getByTestId("review-icon-load").click();
  await page.getByTestId("review-row-load.hips_over_knees").click();
  const loadFrame = Number(await scrub.inputValue());
  await page.getByTestId("review-row-load.load_depth").click();
  await expect
    .poll(async () => Number(await scrub.inputValue()))
    .toBeGreaterThan(loadFrame);
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-keyframe",
    "load",
  );
  await expect(page.getByTestId("review-badge")).toHaveText("Load");
  await expect(page.getByTestId("review-icon-load")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await shot(
    page,
    "form-load-depth-own-frame",
    page.getByTestId("review-rows"),
  );
  await page.getByTestId("review-row-load.hips_over_knees").click();
  await expect
    .poll(async () => Number(await scrub.inputValue()))
    .toBe(loadFrame);
});

test("form: release hand height is hidden (arc not measured yet)", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/form-release-low");
  await page.getByTestId("review-icon-release").click();
  await expect(page.getByTestId("review-rows")).toBeVisible();
  await expect(page.getByTestId("review-row-release.hand_height")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("review-hint-release.hand_height")).toHaveCount(
    0,
  );
});

test("play, focus pill, keyboard and axe", async ({ page }) => {
  test.setTimeout(150_000);
  // The fake camera records a clip, so the review has a video to play.
  await practiceAndOpen(page, "20190103_180930", true);
  await expect(page.getByTestId("review-filter")).toHaveText("Focus: All");
  // The style isn't shown.
  await expect(page.getByTestId("review-style")).toHaveCount(0);

  // Play moves the scrubber.
  const scrub = page.getByTestId("review-scrubber");
  const play = page.getByTestId("review-play");
  await expect(play).toBeEnabled({ timeout: 20_000 });
  await scrub.fill(String(await scrub.getAttribute("min")));
  const before = Number(await scrub.inputValue());
  await play.click();
  await expect
    .poll(async () => Number(await scrub.inputValue()), { timeout: 10_000 })
    .toBeGreaterThan(before);

  // Keyboard: the keyframe chips are buttons.
  await page.getByTestId("review-icon-release").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-keyframe",
    "release",
  );
  await shot(page, "form-release", page.getByTestId("review-rows"));
  await page.getByTestId("review-icon-load").click();
  await shot(page, "form-load", page.getByTestId("review-rows"));

  const axe = await new AxeBuilder({ page })
    .include('[data-testid="shot-review"]')
    .analyze();
  // The repo's a11y gate: no serious or critical violations.
  expect(
    axe.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => v.id),
  ).toEqual([]);
});
