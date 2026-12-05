import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  onboard,
  openShot,
  practiceShots,
  screen,
  startLiveLoop,
} from "./helpers";

/**
 * Feedback v2, Phase 7 (docs/feedback-v2-plan.md): the user journey, end to
 * end. Onboard; practice four shots (in zone, a sequencing issue, a fault, a
 * two-motion shot), hearing each readback; check today's shots and their
 * averages; review each shot from the Shots tab; change the focus and practice
 * again; open Progress and step through the ranges.
 * Screens: test-results/screens/feedback-v2/phase7/.
 */

test.use({ viewport: { width: 390, height: 844 } });

const BP = "Ball, at rise, too far out from body by 1.";
/** The base shot's load (0.640) is deeper than the 0.66 limit (open question 24). */
const HIPS = "Hips, at load, too low by 1.";

interface Step {
  fixture: string;
  /** The readback after "Analyzing". */
  line: string;
  /** The card items' areas, in order (the in-zone clip: checked in the drawer). */
  areas: string[] | null;
  /** The review's opening tab (Auto focus). */
  tab: "sequencing" | "form";
}

const STEPS: Step[] = [
  // The side-on shot of a real clip; the clip's second shot faces the camera,
  // so this one pauses before it (the card is checked in the drawer instead).
  {
    fixture: "20190103_180930",
    line: "All in zone.",
    areas: null,
    tab: "sequencing",
  },
  {
    fixture: "generated/seq-release-late",
    line: `Release out of sequence, starts after legs straight. ${HIPS} ${BP}`,
    areas: ["sequencing", "form", "form"],
    tab: "sequencing",
  },
  {
    fixture: "generated/fault-shoulder-shrug",
    line: `Shoulders, at load, shrugged. ${HIPS}`,
    areas: ["fault", "form"],
    tab: "form",
  },
  // Two-motion from the bottom: set point well before leg drive now reads
  // early (open question 25).
  {
    fixture: "generated/style-two-motion-bottom",
    line: `Set point vs leg drive, early by 5. ${HIPS}`,
    areas: ["sequencing", "form"],
    tab: "sequencing",
  },
];

const TAG: Record<string, string> = {
  sequencing: "Sequencing",
  fault: "Fault",
  form: "Form",
};

/** A "/100" score shown with one decimal, or null for "–". */
const score = (t: string | null) => {
  const m = (t ?? "").match(/(\d+(?:\.\d)?)\s*$/);
  return m ? Number(m[1]) : null;
};
const band = (n: number) => (n >= 80 ? "green" : n >= 60 ? "yellow" : "red");

async function checkCard(page: Page, step: Step) {
  const items = page.getByTestId("feedback-item");
  await expect(items).toHaveCount(step.areas!.length);
  if (step.areas!.length === 0) {
    await expect(page.getByTestId("feedback-all-in-zone")).toHaveText(
      step.line,
    );
    return;
  }
  // The text is the spoken line; the area tag is CSS only (not in the text).
  expect((await items.allTextContents()).map((t) => t.trim()).join(" ")).toBe(
    step.line,
  );
  const tags = await items.evaluateAll((els) =>
    els.map((e) => ({
      area: e.getAttribute("data-area"),
      tag: getComputedStyle(e, "::after").content,
    })),
  );
  expect(tags.map((t) => t.area)).toEqual(step.areas);
  expect(tags.map((t) => t.tag)).toEqual(step.areas!.map((a) => `"${TAG[a]}"`));
}

test("user journey: practice, review, focus, progress", async ({ page }) => {
  test.setTimeout(600_000);
  await onboard(page, "?e2e=replay", "Journey");

  // 1. Practice four shots, hearing each readback.
  for (const [i, step] of STEPS.entries()) {
    const single = step.areas !== null;
    const [lines] = await practiceShots(page, step.fixture, 1, {
      pause: !single,
    });
    expect(lines, step.fixture).toEqual([
      "Shot captured",
      "Analyzing",
      step.line,
    ]);
    if (single) {
      await checkCard(page, step);
      if (i === 1) {
        await screen(page, "phase7", "practice-card-tags");
        await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
          "practice-card-sequencing.png",
        );
      }
      if (i === 2)
        await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
          "practice-card-fault.png",
        );
      await page.getByTestId("practice-pause").click();
    }
  }

  // 2. Today's shots: newest first, both scores and the first readback line;
  // the footer averages them.
  await page.goto("/practice?e2e=replay");
  await startLiveLoop(page);
  await page.getByTestId("practice-pause").click();
  await page.getByTestId("rep-drawer-toggle").click();
  const drawer = page.getByTestId("rep-drawer");
  await expect(drawer).toBeVisible();
  const seqs: number[] = [];
  const forms: number[] = [];
  for (const [i, step] of STEPS.entries()) {
    const row = drawer.getByTestId(`rep-row-${i + 1}`);
    await expect(row.getByTestId("rep-row-note")).toHaveText(
      step.line.split(/(?<=\.) /)[0]!,
    );
    const s = score(await row.getByTestId("rep-row-sequencing").textContent());
    const f = score(await row.getByTestId("rep-row-form").textContent());
    if (s !== null) {
      seqs.push(s);
      await expect(row.getByTestId("rep-row-sequencing")).toHaveAttribute(
        "data-band",
        band(s),
      );
    }
    forms.push(f!);
    await expect(row.getByTestId("rep-row-form")).toHaveAttribute(
      "data-band",
      band(f!),
    );
  }
  const order = await drawer
    .locator('[data-testid^="rep-row-"][href]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order).toEqual(["rep-row-4", "rep-row-3", "rep-row-2", "rep-row-1"]);
  await screen(page, "phase7", "practice-today-drawer");
  await expect(drawer).toHaveScreenshot("practice-today-drawer.png");
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  await expect(page.getByTestId("session-avg-sequencing")).toHaveText(
    String(Math.round(mean(seqs))),
  );
  await expect(page.getByTestId("session-avg-form")).toHaveText(
    String(Math.round(mean(forms))),
  );
  // A row opens that shot's review.
  await drawer.getByTestId("rep-row-2").click();
  await expect(page.getByTestId("shot-review")).toBeVisible();
  await expect(page.getByTestId("review-tab-sequencing")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("review-score-sequencing")).toHaveText(
    seqs[1]!.toFixed(1),
  );

  // 3. The Shots tab: the same scores and lines; review each shot.
  await page.getByTestId("tab-shots").click();
  const rows = page.locator('[data-testid^="shot-row-"]');
  await expect(rows).toHaveCount(4);
  const newestFirst = [...STEPS].reverse();
  const formsNewestFirst = [...forms].reverse();
  for (const [i, step] of newestFirst.entries()) {
    await expect(rows.nth(i).getByTestId("shot-note")).toHaveText(
      step.line.split(/(?<=\.) /)[0]!,
    );
    await expect(rows.nth(i).getByTestId("shot-score-form")).toHaveText(
      `Form${Math.round(formsNewestFirst[i]!)}`,
    );
  }
  await screen(page, "phase7", "shots-list");
  await expect(page.getByTestId("shots-list")).toHaveScreenshot(
    "shots-list.png",
    { mask: [page.locator(".time")] },
  );

  for (const [i, step] of newestFirst.entries()) {
    await openShot(page, i + 1);
    await expect(page.getByTestId("review-skeleton")).toBeVisible();
    await expect(page.getByTestId(`review-tab-${step.tab}`)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByTestId("review-score-form")).toHaveText(
      formsNewestFirst[i]!.toFixed(1),
    );
    // Form: each keyframe moves the clip; the scrubber moves the frame.
    await page.getByTestId("review-tab-form").click();
    for (const k of ["setup", "load", "rise", "setPoint", "release"]) {
      await page.getByTestId(`review-icon-${k}`).click();
      await expect(page.getByTestId("review-skeleton")).toHaveAttribute(
        "data-keyframe",
        k,
      );
    }
    const scrub = page.getByTestId("review-scrubber");
    await scrub.fill(String(await scrub.getAttribute("min")));
    const at = await scrub.inputValue();
    await scrub.fill(String(await scrub.getAttribute("max")));
    expect(await scrub.inputValue()).not.toBe(at);
    // Sequencing: the chips select their hand event.
    await page.getByTestId("review-tab-sequencing").click();
    const chips = page.locator('[data-testid^="review-seq-chip-"]');
    for (let c = 0; c < (await chips.count()); c++) {
      await chips.nth(c).click();
      await expect(chips.nth(c)).toHaveAttribute("aria-pressed", "true");
    }
    await screen(page, "phase7", `review-${i + 1}`);
    if (step.fixture === "generated/seq-release-late") {
      await page.getByTestId("review-seq-chip-seq.release").click();
      await expect(page.getByTestId("review-seq-detail")).toHaveScreenshot(
        "review-seq-out-of-sequence.png",
      );
    }
    if (step.fixture === "generated/fault-shoulder-shrug") {
      await page.getByTestId("review-tab-form").click();
      await page.getByTestId("review-icon-load").click();
      await expect(
        page.locator('[data-testid^="review-row-"]').first(),
      ).toHaveScreenshot("review-form-load-fault-row.png");
    }
  }

  // 4. Change the focus (Form → Release) and practice again: only the release
  // item is spoken.
  await page.goto("/practice?e2e=replay");
  await startLiveLoop(page);
  await page.getByTestId("practice-feedback").click();
  await page.getByTestId("focus-lead-form").click();
  await page.getByTestId("focus-tab-form").click();
  await page.getByTestId("feedback-preset-release").click();
  await page.getByTestId("feedback-done").click();
  await expect(page.getByTestId("practice-feedback")).toContainText(
    "Focus: Form",
  );
  const [focused] = await practiceShots(page, "generated/fault-lean-back", 1, {
    pause: false,
  });
  expect(focused).toEqual([
    "Shot captured",
    "Analyzing",
    "Leaning, at release, too far back by 1.",
  ]);
  await checkCard(page, {
    fixture: "generated/fault-lean-back",
    line: "Leaning, at release, too far back by 1.",
    areas: ["form"],
    tab: "form",
  });
  await screen(page, "phase7", "practice-focused");
  await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
    "practice-card-focused.png",
  );
  // The review link opens this shot, on Form at Release.
  await page.getByTestId("rep-review").click();
  await expect(page.getByTestId("review-tab-form")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("review-icon-release")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // 5. Progress: every range holds today's five shots.
  await page.goto("/insights");
  for (const r of ["today", "7d", "last20", "all"]) {
    await page.getByTestId(`range-${r}`).click();
    await expect(page.getByTestId("progress-count")).toHaveText(
      /^5 shots over 1 day · everything below is for this range$/,
    );
    await expect(page.getByTestId("progress-avg-form")).toHaveText(/\d/);
    await screen(page, "phase7", `progress-${r}`);
    // (The trend is left out: its labels are clock times.)
    await expect(page.locator("section.avgs")).toHaveScreenshot(
      `progress-averages-${r}.png`,
    );
  }
  for (const id of ["progress-least", "progress-faults", "progress-styles"])
    await expect(page.getByTestId(id)).toHaveScreenshot(`${id}.png`);
});
