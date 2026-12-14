import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import {
  backdateShots,
  listShots,
  onboard,
  practiceShots,
  screen,
} from "./helpers";

/**
 * Feedback v2, Phase 6 (docs/feedback-v2-plan.md): the progress screen. Shots
 * are practiced through the replay loop and back-dated, then each range's
 * numbers, lists and trend points are checked against the seeded shots' own
 * scores (read from their review screens).
 */

test.use({ viewport: { width: 390, height: 844 } });

interface Seeded {
  id: string;
  daysAgo: number;
  form: number;
  timing: number;
}

async function practiceAndDate(
  page: Page,
  fixture: string,
  n: number,
  daysAgo: number,
  seen: Set<string>,
): Promise<{ id: string; daysAgo: number }[]> {
  await practiceShots(page, fixture, n, { speed: 4 });
  const fresh = (await listShots(page)).filter((s) => !seen.has(s.id));
  expect(fresh).toHaveLength(n);
  for (const s of fresh) seen.add(s.id);
  if (daysAgo > 0)
    await backdateShots(
      page,
      fresh.map((s) => s.id),
      daysAgo,
    );
  return fresh.map((s) => ({ id: s.id, daysAgo }));
}

const num = async (page: Page, id: string) =>
  Number((await page.getByTestId(id).textContent())!.trim());
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

test("an empty range shows the empty state", async ({ page }) => {
  await onboard(page, "?e2e=replay", "Empty");
  await page.goto("/insights");
  await expect(page.getByTestId("insights")).toContainText("Your progress");
  for (const r of ["today", "7d", "last20", "all"]) {
    await page.getByTestId(`range-${r}`).click();
    await expect(page.getByTestId("progress-empty")).toBeVisible();
  }
  await screen(page, "phase6", "empty");
});

test("each range recalculates from the seeded shots", async ({ page }) => {
  test.setTimeout(300_000);
  await onboard(page, "?e2e=replay", "Progress");
  const seen = new Set<string>();
  const plan = [
    ...(await practiceAndDate(page, "generated/seq-release-late", 2, 8, seen)),
    ...(await practiceAndDate(
      page,
      "generated/style-two-motion-bottom",
      1,
      8,
      seen,
    )),
    ...(await practiceAndDate(
      page,
      "generated/fault-shoulder-shrug",
      1,
      2,
      seen,
    )),
    ...(await practiceAndDate(page, "generated/seq-base", 2, 0, seen)),
  ];

  // Each shot's scores, from its review.
  const shots: Seeded[] = [];
  for (const s of plan) {
    await page.goto(`/shots/${s.id}`);
    await expect(page.getByTestId("review-score-form")).toHaveText(/\d/);
    shots.push({
      ...s,
      form: await num(page, "review-score-form"),
      timing: await num(page, "review-score-timing"),
    });
  }

  await page.goto("/insights");
  const check = async (
    range: string,
    pick: (s: Seeded) => boolean,
    days: number,
    points: number,
    name: string,
  ) => {
    await page.getByTestId(`range-${range}`).click();
    const set = shots.filter(pick);
    await expect(page.getByTestId("progress-count")).toHaveText(
      new RegExp(
        `^${set.length} shots? over ${days} days? · everything below is for this range$`,
      ),
    );
    for (const k of ["form", "timing"] as const) {
      const shown = await num(page, `progress-avg-${k}`);
      expect(Math.abs(shown - mean(set.map((s) => s[k])))).toBeLessThanOrEqual(
        0.1,
      );
    }
    const trend = page.getByTestId("progress-trend");
    await expect(trend).toHaveAttribute("data-points", String(points));
    await expect(trend).toHaveAttribute(
      "aria-label",
      new RegExp(
        `^(Per-shot scores|Daily averages) over ${points} (shots?|days?): Form .*; Timing`,
      ),
    );
    await screen(page, "phase6", name);
    return set;
  };

  // Today: the two base shots, per shot.
  await check("today", (s) => s.daysAgo === 0, 1, 2, "range-today");
  await expect(page.getByTestId("progress-faults")).toContainText(
    "No faults in this range.",
  );
  // Both base shots sit deep at set point (D33), out on both shots.
  await expect(
    page.locator('[data-testid^="progress-least-"]').first(),
  ).toContainText("In zone on 0% of 2 shots");
  // The style isn't shown.
  await expect(page.getByTestId("progress-styles")).toHaveCount(0);

  // 7 days: + the shrug (2 days ago), per day.
  await check("7d", (s) => s.daysAgo <= 2, 2, 2, "range-7d");
  await expect(page.getByTestId("progress-fault-shoulder_shrug")).toContainText(
    "1 of 3 shots",
  );

  // Last 20: every shot, per shot.
  await check("last20", () => true, 3, 6, "range-last-20");

  // All time: every shot, per day. The fixtures share the base shot's
  // misses (bent knees at set point, elbow and hands): out on every shot.
  await check("all", () => true, 3, 3, "range-all");
  await expect(page.getByTestId("progress-fault-shoulder_shrug")).toContainText(
    "1 of 6 shots",
  );
  await expect(
    page.locator('[data-testid^="progress-least-"]').first(),
  ).toContainText("In zone on 0% of 6 shots");
  // Legs at set point: out in the first half, in zone in the second.
  await expect(
    page.getByTestId("progress-improved-setPoint.leg_drive"),
  ).toContainText("In zone on 100% (was 33% in the first half)");
  await page.getByTestId("progress-improved").scrollIntoViewIfNeeded();
  await screen(page, "phase6", "range-all-lists");

  const axe = await new AxeBuilder({ page })
    .include('[data-testid="insights"]')
    .analyze();
  expect(
    axe.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => v.id),
  ).toEqual([]);
});
