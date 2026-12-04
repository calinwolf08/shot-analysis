import { expect, test } from "./fixtures";
import { onboard } from "./helpers";

/**
 * The Progress tab (route /insights): range aggregates over the player's
 * shots. A fresh player has no shots, so it shows the empty state behind the
 * range chips. Full flows: feedback-v2-progress.mobile.spec.ts.
 */
test("progress tab shows range chips and an empty state before any shots", async ({
  page,
}) => {
  await onboard(page, "?e2e=replay", "Insighter");

  await page.getByTestId("tab-insights").click();
  await page.waitForURL("**/insights**");
  await expect(page.getByTestId("insights")).toBeVisible();

  for (const r of ["today", "7d", "last20", "all"])
    await expect(page.getByTestId(`range-${r}`)).toBeVisible();

  await expect(page.getByTestId("empty-state")).toBeVisible();
});
