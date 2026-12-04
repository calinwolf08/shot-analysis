import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { onboard, openShot, practiceShots, screen } from "./helpers";

/**
 * Feedback v2, Phase 4 (docs/feedback-v2-plan.md): the shot review's
 * Sequencing and Form tabs, on shots practiced through the replay loop.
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

test("sequencing: opens on the worst item; chips move the clip and match the readback", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/seq-release-late");
  // Auto focus: release out of sequence (red 4) is the worst item.
  await expect(page.getByTestId("review-tab-sequencing")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const release = page.getByTestId("review-seq-chip-seq.release");
  await expect(release).toHaveAttribute("aria-pressed", "true");
  await expect(release).toHaveAttribute("data-band", "red");
  await expect(release).toContainText("out of sequence");
  // The detail card's sentence is the spoken item.
  const sentence = (await page
    .getByTestId("review-seq-sentence")
    .textContent())!.trim();
  expect(line.startsWith(sentence)).toBe(true);
  await expect(page.getByTestId("review-badge")).toHaveText("Release");
  await shot(
    page,
    "seq-out-of-sequence",
    page.getByTestId("review-seq-detail"),
  );
  await shot(page, "seq-release");

  // Each chip moves the scrubber to its hand event (earlier events earlier).
  const scrub = page.getByTestId("review-scrubber");
  const at: number[] = [];
  for (const [id, name] of [
    ["seq.dip", "seq-dip"],
    ["seq.rise", "seq-rise"],
    ["seq.set_point", "seq-set-point"],
  ] as const) {
    await page.getByTestId(`review-seq-chip-${id}`).click();
    await expect(page.getByTestId(`review-seq-chip-${id}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    at.push(Number(await scrub.inputValue()));
    await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
      "data-selected",
      id,
    );
    await shot(page, name, page.getByTestId("review-seq-detail"));
  }
  await release.click();
  at.push(Number(await scrub.inputValue()));
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  expect(new Set(at).size).toBe(4);

  // The tab score is the stored one (green ≥ 80).
  const seq = page.getByTestId("review-score-sequencing");
  const s = await num(seq);
  await expect(seq).toHaveAttribute(
    "data-band",
    s >= 80 ? "green" : s >= 60 ? "yellow" : "red",
  );
});

test("form: a fault is first on its keyframe and marks the chip and scrubber", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const line = await practiceAndOpen(page, "generated/fault-shoulder-shrug");
  expect(line).toBe("Shoulders, at load, shrugged.");
  // Auto: the fault (red) is the worst item, so the review opens on Form, at Load.
  await expect(page.getByTestId("review-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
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
  // Standard rows select their check on the body.
  await page.getByTestId("review-icon-rise").click();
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

test("form: hands released low show the arc hint", async ({ page }) => {
  test.setTimeout(150_000);
  await practiceAndOpen(page, "generated/form-release-low");
  await page.getByTestId("review-tab-form").click();
  await page.getByTestId("review-icon-release").click();
  const row = page.getByTestId("review-row-release.hand_height");
  await expect(row).toHaveAttribute("data-kind", "standard");
  await expect(row).not.toHaveAttribute("data-band", "green");
  await expect(page.getByTestId("review-hint-release.hand_height")).toHaveText(
    "For your set point, release a bit higher for a good arc.",
  );
  await shot(page, "form-release-arc-hint", page.getByTestId("review-rows"));
});

test("style info, play, focus pill, keyboard and axe", async ({ page }) => {
  test.setTimeout(150_000);
  // The fake camera records a clip, so the review has a video to play.
  await practiceAndOpen(page, "20190103_180930", true);
  // All in zone: Auto opens Sequencing (ties go to Sequencing).
  await expect(page.getByTestId("review-tab-sequencing")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("review-filter")).toHaveText("Focus: Auto");
  await expect(page.getByTestId("review-style")).toContainText("Style:");
  await page.getByTestId("review-style-info-toggle").click();
  await expect(page.getByTestId("review-style-info")).toContainText(
    "Style is information only.",
  );
  await shot(page, "style-info", page.getByTestId("review-style-info"));
  await page.getByTestId("review-style-info-toggle").click();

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

  // Keyboard: the tabs and chips are buttons.
  await page.getByTestId("review-tab-form").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("review-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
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
