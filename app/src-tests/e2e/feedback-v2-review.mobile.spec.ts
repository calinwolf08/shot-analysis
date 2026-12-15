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

test("timing: legs at release and the hold, drawn on the body", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/seq-release-late");
  expect(line).toBe(
    "Ball, at release, waits too long by 7. Legs, at release, too far ahead by 6. Leaning, at set point, too far forward by 4.",
  );
  // Two scores (Form, Timing), no tabs.
  await expect(page.getByTestId("review-tab-sequencing")).toHaveCount(0);
  for (const k of ["form", "timing"]) {
    const score = page.getByTestId(`review-score-${k}`);
    const n = await num(score);
    await expect(score).toHaveAttribute(
      "data-band",
      n >= 80 ? "green" : n >= 60 ? "yellow" : "red",
    );
  }
  // Opens on the worst item: the ball waiting before the release starts (D39),
  // with the legs straight there too
  // (the Release keyframe; internal id setPoint).
  await expect(page.getByTestId("review-icon-setPoint")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("review-badge")).toHaveText("Release");
  const legs = page.getByTestId("review-row-setPoint.leg_drive");
  await expect(legs).toContainText("Release before legs straight");
  await expect(legs).toHaveAttribute("data-band", "red");
  await legs.click();
  const stage = page.getByTestId("review-skeleton");
  await expect(stage).toHaveAttribute("data-selected", "setPoint.leg_drive");
  // Where the hips should be: a box, and which way they're off.
  await expect(stage).toHaveAttribute("data-zone", "box");
  await expect(stage).toHaveAttribute("data-label", "legs too straight");
  await shot(page, "timing-legs-at-release", page.getByTestId("review-rows"));

  // The hold is a Set point check, shaded on the scrubber from Set point to
  // Release.
  const setPoint = page.getByTestId("review-icon-arrival");
  await setPoint.click();
  await expect(stage).toHaveAttribute("data-keyframe", "arrival");
  await expect(page.getByTestId("review-badge")).toHaveText("Set point");
  await expect(page.getByTestId("review-row-arrival.hold")).toBeVisible();
  await expect(page.getByTestId("review-hold-span")).toBeVisible();
  // The knees too bent at Set point: a box of knee positions (D37).
  await page.getByTestId("review-row-arrival.knee_bend").click();
  await expect(stage).toHaveAttribute("data-zone", "box");
  await expect(stage).toHaveAttribute("data-label", "knees too bent");
  await shot(page, "timing-set-point", page.getByTestId("review-rows"));
});

test("timing: set at the bottom says the hips are still dropping", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/style-two-motion-bottom");
  await page.getByTestId("review-icon-arrival").click();
  const row = page.getByTestId("review-row-arrival.leg_drive");
  await expect(row).toContainText("too slow");
  await row.click();
  // Arrows: down where the hips are going, up where they should be going.
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-zone",
    "arrows",
  );
  await shot(page, "timing-still-going-down", page.getByTestId("review-rows"));
});

test("the five keyframes are always shown, in order", async ({ page }) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/seq-base");
  const chips = page.locator('[data-testid^="review-icon-"]');
  expect(
    await chips.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-testid")),
    ),
  ).toEqual([
    "review-icon-setup",
    "review-icon-load",
    "review-icon-arrival",
    "review-icon-setPoint",
    "review-icon-release",
  ]);
  const names = ["Load", "Rise", "Set point", "Release", "Finish"];
  for (const [i, k] of [
    "setup",
    "load",
    "arrival",
    "setPoint",
    "release",
  ].entries()) {
    await page.getByTestId(`review-icon-${k}`).click();
    await expect(page.getByTestId("review-badge")).toHaveText(names[i]!);
    await expect(page.getByTestId(`review-tick-${k}`)).toHaveCount(1);
  }
});

test("form: a fault is first on its keyframe and marks the chip and scrubber", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/fault-shoulder-shrug");
  expect(line).toBe(
    "Shoulders, at rise, shrugged. Leaning, at set point, too far forward by 3. Ball, at release, waits too long by 3.",
  );
  // The ball wait is 3 since D42 (no longer the worst), so the review opens
  // on the fault's keyframe, Rise, and marks it red.
  await expect(page.getByTestId("review-icon-load")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const rise = page.getByTestId("review-icon-load");
  await rise.click();
  await expect(rise).toHaveAttribute("aria-pressed", "true");
  await expect(rise).toHaveAttribute("data-fault", "true");
  await expect(rise).toHaveAttribute("data-band", "red");
  await expect(page.getByTestId("review-tick-load")).toHaveAttribute(
    "data-fault",
    "true",
  );
  await expect(page.getByTestId("review-tick-arrival")).toHaveAttribute(
    "data-fault",
    "false",
  );
  const first = page.locator('[data-testid^="review-row-"]').first();
  await expect(first).toHaveAttribute("data-kind", "fault");
  await expect(first).toContainText("FAULT");
  await expect(first).toContainText("Shoulders");
  await shot(page, "form-rise-fault", page.getByTestId("review-rows"));

  // The keyframes: each one moves the clip and lists its rows.
  for (const [k, name] of [
    ["setup", "form-load"],
    ["arrival", "form-set-point"],
    ["setPoint", "form-release"],
  ] as const) {
    await page.getByTestId(`review-icon-${k}`).click();
    await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
      "data-keyframe",
      k,
    );
    await expect(page.getByTestId("review-badge")).not.toBeEmpty();
    await shot(page, name, page.getByTestId("review-rows"));
  }
  // Standard rows select their check on the body.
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

  // Every check is measured on its keyframe: picking a row never moves the
  // clip off the keyframe's frame.
  const scrub = page.getByTestId("review-scrubber");
  await page.getByTestId("review-icon-load").click();
  await page.getByTestId("review-row-load.hips_over_knees").click();
  const riseFrame = Number(await scrub.inputValue());
  await page.getByTestId("review-row-load.knee_bend").click();
  await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
    "data-selected",
    "load.knee_bend",
  );
  expect(Number(await scrub.inputValue())).toBe(riseFrame);
  await expect(page.getByTestId("review-badge")).toHaveText("Rise");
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
  await shot(page, "form-finish", page.getByTestId("review-rows"));
  await page.getByTestId("review-icon-load").click();
  await shot(page, "form-rise", page.getByTestId("review-rows"));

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
