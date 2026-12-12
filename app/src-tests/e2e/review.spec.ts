import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";
import { onboard, screenPath, startLiveLoop } from "./helpers";

/**
 * Shot review, Form tab (docs/feedback-v2-plan.md, Phase 4): dots on joints at
 * each keyframe, a zone for where each should be, keyframe chips to jump
 * between keyframes, rows that select a check, and the shared feedback sheet.
 * The Sequencing tab: feedback-v2-review.mobile.spec.ts.
 */
const KEYFRAMES = [
  ["setup", "Load"],
  ["load", "Rise"],
  ["arrival", "Set point"],
  ["setPoint", "Release"],
  ["release", "Finish"],
] as const;

interface Stack {
  ids: string[];
  x: number;
  y: number;
}

async function openReview(page: Page, name = "Review") {
  await onboard(page, "?e2e=replay", name);
  await startLiveLoop(page);
  await expect(page.getByTestId("rep-feedback")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId("tab-shots").click();
  const firstShot = page.locator('[data-testid^="shot-row-"]').first();
  await expect(firstShot).toBeVisible({ timeout: 10_000 });
  await firstShot.click();
  await expect(page.getByTestId("shot-review")).toBeVisible();
  await expect(page.getByTestId("review-skeleton")).toBeVisible();
}

async function stacks(page: Page): Promise<Stack[]> {
  const raw = await page
    .getByTestId("review-skeleton")
    .getAttribute("data-stacks");
  return raw ? (JSON.parse(raw) as Stack[]) : [];
}

async function tapStack(page: Page, s: Stack) {
  const box = (await page.getByTestId("review-skeleton").boundingBox())!;
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

test("Form keyframes: each moves the clip, draws its checks and lists its rows", async ({
  page,
}) => {
  await openReview(page);
  const canvas = page.getByTestId("review-skeleton");
  for (const [k, name] of KEYFRAMES) {
    await page.getByTestId(`review-icon-${k}`).click();
    await expect(page.getByTestId("review-badge")).toHaveText(name);
    await expect(canvas).toHaveAttribute("data-keyframe", k);
    await expect(page.getByTestId(`review-icon-${k}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Every keyframe lists its checks.
    await expect(
      page.locator('[data-testid^="review-row-"]').first(),
    ).toBeVisible();
    // Keyframes with standards draw them as dots on joints, the worst selected.
    const standards = page.locator(
      '[data-testid^="review-row-"][data-kind="standard"]',
    );
    if ((await standards.count()) > 0) {
      await expect
        .poll(async () => (await stacks(page)).length)
        .toBeGreaterThan(0);
      expect(await canvas.getAttribute("data-selected")).toMatch(
        new RegExp(`^${k}\\.`),
      );
    }
  }
});

test("tapping a dot selects its check; a stack cycles through its checks", async ({
  page,
}) => {
  await openReview(page);
  const canvas = page.getByTestId("review-skeleton");
  await page.getByTestId("review-icon-load").click();
  await expect.poll(async () => (await stacks(page)).length).toBeGreaterThan(0);
  for (const st of await stacks(page)) {
    const seen = new Set<string>();
    for (let i = 0; i < st.ids.length; i++) {
      await tapStack(page, st);
      const id = (await canvas.getAttribute("data-selected"))!;
      expect(st.ids).toContain(id);
      seen.add(id);
    }
    expect(seen.size).toBe(st.ids.length);
  }
  // A standard row selects its check too.
  const row = page
    .locator('[data-testid^="review-row-"][data-kind="standard"]')
    .last();
  const id = (await row.getAttribute("data-testid"))!.slice(
    "review-row-".length,
  );
  await row.click();
  await expect(canvas).toHaveAttribute("data-selected", id);
  await expect(row).toHaveAttribute("aria-pressed", "true");
});

test("the Focus pill opens the feedback sheet; the focus is remembered", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openReview(page, "Filter");
  const pill = page.getByTestId("review-filter");
  await expect(pill).toHaveText("Focus: All");
  await pill.click();
  await expect(page.getByTestId("feedback-sheet")).toBeVisible();
  await page.getByTestId("feedback-preset-legs").click();
  await page.screenshot({ path: screenPath("keyframes", "sheet-focus") });
  await page.getByTestId("feedback-done").click();
  await expect(pill).toHaveText("Focus: Legs");

  // Remembered (shared with practice).
  await page.reload();
  await expect(page.getByTestId("review-filter")).toHaveText("Focus: Legs");

  await page.getByTestId("review-filter").click();
  await page.getByTestId("feedback-preset-all").click();
  await page.getByTestId("feedback-done").click();
  await expect(page.getByTestId("review-filter")).toHaveText("Focus: All");
  await page.screenshot({ path: screenPath("keyframes", "review-desktop") });
});
