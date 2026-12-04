import { expect, test, type Page } from "./fixtures";
import { onboard, startLiveLoop } from "./helpers";

interface Heard {
  kind: string;
  text?: string;
}

/**
 * The feedback focus in live practice (docs/feedback-v2-plan.md, Phase 5): the
 * Focus pill on the camera view opens the same sheet as shot review; the
 * choice is saved (shared with review) and applies to the card and the voice
 * from the next shot.
 */
async function lastReadback(page: Page): Promise<string | null> {
  const log = await page.evaluate(
    () => (window as unknown as { __scAudioLog?: Heard[] }).__scAudioLog ?? [],
  );
  const said = log.filter((h) => h.kind === "speak").map((h) => h.text ?? "");
  const i = said.lastIndexOf("Analyzing");
  return i >= 0 ? (said[i + 1] ?? null) : null;
}

/** Opens the focus sheet from practice and picks Form + a Form area. */
async function formArea(page: Page, preset: string) {
  await page.getByTestId("practice-feedback").click();
  await expect(page.getByTestId("feedback-sheet")).toBeVisible();
  await page.getByTestId("focus-lead-form").click();
  await page.getByTestId("focus-tab-form").click();
  await page.getByTestId(`feedback-preset-${preset}`).click();
  await page.getByTestId("feedback-done").click();
}

test("the Focus pill picks a lead and an area, and it persists", async ({
  page,
}) => {
  await onboard(page, "?e2e=replay", "Feedback");
  await startLiveLoop(page);
  const pill = page.getByTestId("practice-feedback");
  await expect(pill).toContainText("Focus: Auto");

  await formArea(page, "set-point");
  await expect(pill).toContainText("Focus: Form");

  // Survives a reload (stored in settings, shared with shot review).
  await page.reload();
  await startLiveLoop(page);
  await expect(page.getByTestId("practice-feedback")).toContainText(
    "Focus: Form",
  );
  await page.getByTestId("practice-feedback").click();
  await expect(page.getByTestId("focus-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByTestId("feedback-preset-set-point").locator("input"),
  ).toBeChecked();

  // Pick checks: turning one check off makes it a custom set.
  await page.getByTestId("feedback-tab-pick").click();
  await page.getByTestId("feedback-chip-setPoint.elbow_bend").click();
  await page.getByTestId("feedback-tab-focus").click();
  await expect(page.getByTestId("focus-custom")).toBeVisible();
  await page.getByTestId("feedback-done").click();
});

test("Form → Leg drive: the card and the voice only cover the legs' standards", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onboard(page, "?e2e=replay", "Legs");
  await startLiveLoop(page);
  await formArea(page, "legs");

  await expect(page.getByTestId("rep-feedback")).toBeVisible({
    timeout: 60_000,
  });
  // Leg drive's standards are Load depth and Hips over knees.
  for (const t of await page.getByTestId("feedback-item").allTextContents()) {
    expect(t.trim()).toMatch(/^Hips, at load, too /);
  }
  await expect
    .poll(() => lastReadback(page))
    .toMatch(/^Hips, at load, too [^.]+ by \d+\.$|^All in zone\.$/);
});
