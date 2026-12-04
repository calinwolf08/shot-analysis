import { expect, test } from "./fixtures";
import { onboard, screenPath } from "./helpers";

/**
 * Live scoring (docs/feedback-v2-plan.md), reached through the debug tools:
 * Profile → Debug tools → Replay scoring, then load a recorded shot.
 */
test("replayed shot: Sequencing and Form /100, readback and every item off", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await onboard(page, "?e2e=replay", "Scorer");
  await page.getByTestId("tab-profile").click();
  await page.getByTestId("debug-tools-link").click();
  await page.getByTestId("debug-link-replay").click();

  await page
    .locator('input[type="file"]')
    .setInputFiles("src-tests/fixtures/poses/20201212_134104.json");
  const seq = page.getByTestId("replay-score-sequencing");
  await expect(seq).toBeVisible({ timeout: 30_000 });
  for (const [el, name] of [
    [seq, "Sequencing"],
    [page.getByTestId("replay-score-form"), "Form"],
  ] as const) {
    const m = (await el.textContent())!.match(
      new RegExp(`^${name} (\\d+\\.\\d|–)$`),
    );
    expect(m).not.toBeNull();
    if (m![1] !== "–") {
      const n = Number(m![1]);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(100);
    }
  }

  // The readback: up to 3 of the items off, in the same words, or all in zone.
  const spoken = (await page.getByTestId("replay-readback").textContent())!;
  const items = await page.getByTestId("replay-item").evaluateAll((els) =>
    els.map((e) => ({
      area: e.getAttribute("data-area"),
      text: (e.textContent ?? "")
        .replace(/^\s*(sequencing|fault|form)\s*/, "")
        .trim(),
    })),
  );
  if (items.length === 0) {
    expect(spoken).toContain("All in zone.");
  } else {
    expect(spoken).toContain(items[0]!.text);
    const said = items.filter((i) => spoken.includes(i.text));
    expect(said.length).toBeGreaterThan(0);
    expect(said.length).toBeLessThanOrEqual(3);
  }
  for (const i of items) {
    expect(i.text).not.toMatch(/°|%|length/);
    expect(["sequencing", "fault", "form"]).toContain(i.area);
  }
  await page.screenshot({
    path: screenPath("keyframes", "replay-scores"),
    fullPage: true,
  });
});
