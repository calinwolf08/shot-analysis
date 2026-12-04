import { expect, test } from "./fixtures";
import { onboard, startLiveLoop } from "./helpers";

/**
 * The live-first loop: continuous, session-less practice. A replayed pose
 * stream produces scored shots; each is persisted rooted on the player (no
 * session, no end-of-session summary) and shows up in the Shots tab to review.
 */
test("live practice: replayed reps score and persist to the Shots tab", async ({
  page,
}) => {
  await onboard(page, "?e2e=replay", "Live");

  await startLiveLoop(page);

  // A scored shot surfaces as per-shot feedback: the Sequencing and Form
  // scores out of 100 and up to 3 items (feedback v2).
  await expect(page.getByTestId("rep-feedback")).toBeVisible({
    timeout: 30_000,
  });
  for (const id of ["rep-score-sequencing", "rep-score-form"])
    await expect(page.getByTestId(id)).toHaveText(/\d+\.\d\s*$/);
  // Each item: "<subject>, at <keyframe>, ..." — no degrees or percentages.
  const items = page.getByTestId("feedback-item");
  expect(await items.count()).toBeLessThanOrEqual(3);
  for (const t of await items.allTextContents()) {
    expect(t.trim()).toMatch(/^[A-Z][^,]*(, at [a-z ]+, | vs | out of )/);
    expect(t).not.toMatch(/°|%/);
  }

  // Leaving is just switching tabs — the shot is already persisted (no
  // summary), and the Shots tab lists it; opening it reviews the scorecard.
  await page.getByTestId("tab-shots").click();
  const firstShot = page.locator('[data-testid^="shot-row-"]').first();
  await expect(firstShot).toBeVisible({ timeout: 10_000 });
  await firstShot.click();

  await expect(page.getByTestId("shot-review")).toBeVisible();
  await expect(page.getByTestId("review-scrubber")).toBeVisible();
  // The review: Sequencing and Form, each scored; Form has a chip per keyframe.
  await expect(page.getByTestId("review-score-sequencing")).toBeVisible();
  await page.getByTestId("review-tab-form").click();
  await expect(page.getByTestId("review-icon-setup")).toBeVisible();
  await expect(page.getByTestId("review-icon-release")).toBeVisible();
  await expect(page.getByTestId("review-rows")).toBeVisible();
});

test("the voice says the card's words", async ({ page }) => {
  test.setTimeout(90_000);
  await onboard(page, "?e2e=replay", "Wording");
  await startLiveLoop(page);
  await expect(page.getByTestId("rep-feedback")).toBeVisible({
    timeout: 60_000,
  });
  const texts = (await page.getByTestId("feedback-item").allTextContents())
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  const readback = async () => {
    const log = await page.evaluate(
      () =>
        (
          window as unknown as {
            __scAudioLog?: { kind: string; text?: string }[];
          }
        ).__scAudioLog ?? [],
    );
    const spoken = log.filter((h) => h.kind === "speak").map((h) => h.text);
    const i = spoken.lastIndexOf("Analyzing");
    return i >= 0 ? (spoken[i + 1] ?? "") : "";
  };
  await expect.poll(readback).not.toBe("");
  expect(await readback()).toBe(
    texts.length ? texts.join(" ") : "All in zone.",
  );
});
