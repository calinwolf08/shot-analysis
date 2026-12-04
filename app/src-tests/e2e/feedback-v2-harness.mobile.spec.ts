import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import {
  backdateShots,
  listShots,
  onboard,
  openShot,
  practiceShots,
  screen,
} from "./helpers";

/**
 * Feedback v2, Phase 0 (docs/feedback-v2-plan.md): the validation harness
 * drives today's app end to end the way a player does: practice → hear →
 * open the shot → review → focus sheet → Insights. It also takes the baseline
 * screenshots of today's screens (test-results/screens/feedback-v2/baseline/)
 * that later phases are compared against.
 */

const generated = JSON.parse(
  readFileSync(
    join(process.cwd(), "src-tests/fixtures/poses/generated/manifest.json"),
    "utf8",
  ),
) as { fixtures: { id: string }[] };

// The screen size the mockups are drawn at (the device preset's viewport is
// shorter: it leaves room for browser chrome).
test.use({ viewport: { width: 390, height: 844 } });

const KEYFRAMES = ["setup", "load", "rise", "setPoint", "release"] as const;

test("practice → hear → open the shot → review, with baseline screenshots", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await onboard(page, "?e2e=replay", "Harness");

  // Practice: two shots of the generated base fixture, heard shot by shot.
  const spoken = await practiceShots(page, "generated/seq-base", 2, {
    pause: false,
  });
  expect(spoken).toHaveLength(2);
  for (const lines of spoken) {
    // Today's readback: "Shot captured", "Analyzing", then the feedback.
    expect(lines.slice(0, 2)).toEqual(["Shot captured", "Analyzing"]);
    expect(lines.length).toBeGreaterThan(2);
  }
  await expect(page.getByTestId("rep-feedback")).toBeVisible();
  await screen(page, "baseline", "practice-post-shot-card");
  await page.getByTestId("practice-pause").click();

  // The shots are stored.
  const shots = await listShots(page);
  expect(shots.length).toBeGreaterThanOrEqual(2);

  // Shots tab, then the newest shot's review at each keyframe.
  await page.getByTestId("tab-shots").click();
  await expect(
    page.locator('[data-testid^="shot-row-"]').first(),
  ).toBeVisible();
  await screen(page, "baseline", "shots-list");
  await openShot(page, 1);
  await expect(page.getByTestId("review-skeleton")).toBeVisible();
  await screen(page, "baseline", "review-default");
  await page.getByTestId("review-tab-form").click();
  for (const k of KEYFRAMES) {
    await page.getByTestId(`review-icon-${k}`).click();
    await screen(page, "baseline", `review-${k}`);
  }

  // The feedback focus sheet, both tabs.
  await page.getByTestId("review-filter").click();
  await expect(page.getByTestId("feedback-sheet")).toBeVisible();
  await screen(page, "baseline", "feedback-sheet-focus");
  await page.getByTestId("feedback-tab-pick").click();
  await screen(page, "baseline", "feedback-sheet-pick");
  await page.getByTestId("feedback-done").click();
});

test("back-dated shots move to past days for Insights", async ({ page }) => {
  test.setTimeout(180_000);
  await onboard(page, "?e2e=replay", "Backdate");
  await practiceShots(page, "generated/seq-base", 2, { speed: 4 });
  const [newest, older] = await listShots(page);
  expect(older).toBeDefined();

  await backdateShots(page, [older!.id], 3);
  const after = await listShots(page);
  const moved = after.find((s) => s.id === older!.id)!;
  expect(older!.createdAt - moved.createdAt).toBe(3 * 86_400_000);
  expect(after.find((s) => s.id === newest!.id)!.createdAt).toBe(
    newest!.createdAt,
  );

  // Insights shows the back-dated shot in 7 days but not in Today.
  const insights = page.getByTestId("insights");
  const shown = async (window: string, count: number, name: string) => {
    await page.getByTestId(`window-${window}`).click();
    await expect(insights).not.toContainText("Loading");
    await expect(insights).toContainText(
      new RegExp(`avg score · ${count} shots? `),
    );
    await screen(page, "baseline", name);
  };
  await page.getByTestId("tab-insights").click();
  await expect(insights).toBeVisible();
  await shown("7d", 2, "insights-7-days");
  await shown("today", 1, "insights-today");
});

test("every generated fixture replays into a live shot with feedback", async ({
  page,
}) => {
  test.setTimeout(60_000 + generated.fixtures.length * 30_000);
  await onboard(page, "?e2e=replay", "Fixtures");
  for (const f of generated.fixtures) {
    const spoken = await practiceShots(page, f.id, 1, {
      speed: 4,
      timeoutMs: 30_000,
    });
    expect(spoken, f.id).toHaveLength(1);
    expect(spoken[0]!.slice(0, 2), f.id).toEqual([
      "Shot captured",
      "Analyzing",
    ]);
  }
});
