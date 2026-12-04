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
  seq: number;
  form: number;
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
      seq: await num(page, "review-score-sequencing"),
      form: await num(page, "review-score-form"),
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
    for (const [id, f] of [
      ["sequencing", (s: Seeded) => s.seq],
      ["form", (s: Seeded) => s.form],
    ] as const) {
      const shown = await num(page, `progress-avg-${id}`);
      expect(Math.abs(shown - mean(set.map(f)))).toBeLessThanOrEqual(0.1);
    }
    const trend = page.getByTestId("progress-trend");
    await expect(trend).toHaveAttribute("data-points", String(points));
    await expect(trend).toHaveAttribute(
      "aria-label",
      new RegExp(
        `^(Per-shot scores|Daily averages) over ${points} (shots?|days?): Sequencing`,
      ),
    );
    await screen(page, "phase6", name);
    return set;
  };

  // Today: the two base shots, per shot; one style only.
  await check("today", (s) => s.daysAgo === 0, 1, 2, "range-today");
  await expect(page.getByTestId("progress-faults")).toContainText(
    "No faults in this range.",
  );
  // Both base shots read Ball path just out (open question 17).
  await expect(page.getByTestId("progress-least-rise.ball_path")).toContainText(
    "In zone on 0% of 2 shots",
  );
  await expect(page.getByTestId("progress-style-one-motion")).toHaveText(
    /One-motion 100%/,
  );
  await expect(
    page.locator('[data-testid^="progress-style-"]').filter({ hasText: "%" }),
  ).toHaveCount(1);
  await page.getByTestId("progress-styles").scrollIntoViewIfNeeded();
  await screen(page, "phase6", "one-style");
  await page.evaluate(() => window.scrollTo(0, 0));

  // 7 days: + the shrug (2 days ago), per day.
  await check("7d", (s) => s.daysAgo <= 2, 2, 2, "range-7d");
  await expect(page.getByTestId("progress-fault-shoulder_shrug")).toContainText(
    "1 of 3 shots",
  );

  // Last 20: every shot, per shot.
  await check("last20", () => true, 3, 6, "range-last-20");

  // All time: every shot, per day; both styles; Release in zone on 4 of 6.
  await check("all", () => true, 3, 3, "range-all");
  await expect(page.getByTestId("progress-fault-shoulder_shrug")).toContainText(
    "1 of 6 shots",
  );
  await expect(page.getByTestId("progress-least-seq.release")).toContainText(
    "In zone on 67% of 6 shots",
  );
  await expect(
    page.getByTestId("progress-style-two-motion-set-at-bottom"),
  ).toHaveText(/Two-motion, set at the bottom 17%/);
  // Release: out of sequence in the first half, in zone in the second.
  await expect(page.getByTestId("progress-improved-seq.release")).toContainText(
    "In zone on 100% (was 33% in the first half)",
  );
  await page.getByTestId("progress-styles").scrollIntoViewIfNeeded();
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
