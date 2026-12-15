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
 * end. Onboard; practice four shots (in zone, a late release, a fault, a
 * shot set at the bottom), hearing each readback; check today's shots and
 * their average; review each shot from the Shots tab; change the focus and practice
 * again; open Progress and step through the ranges.
 * Screens: test-results/screens/feedback-v2/phase7/.
 */

test.use({ viewport: { width: 390, height: 844 } });

/** The base shot leans forward at set point (D43 zones). */
const LEAN = "Leaning, at set point, too far forward by 4.";
/** The ball waits at set point (D39, split by the legs D42): longest on the late release. */
const LATE = `Ball, at release, waits too long by 7. Legs, at release, too far ahead by 6. ${LEAN}`;
const BOTTOM =
  "Legs, at set point, too slow by 10. Ball, at set point, set too early by 10. Leaning, at set point, too far forward by 6.";

/**
 * The leg drive at set point moves by a point between runs (9 or 10): the
 * live replay doesn't always land on the same frames. Compare it loosely.
 */
const steady = (line: string) =>
  line.replace(/(Legs, at set point, too slow by) (9|10)\./, "$1 10.");

interface Step {
  fixture: string;
  /** The readback after "Analyzing". */
  line: string;
  /** The card items' areas, in order (the in-zone clip: checked in the drawer). */
  areas: string[] | null;
  /** The card's tag per item (D41: a Timing item is tagged Timing). */
  tags?: string[];
}

const STEPS: Step[] = [
  // The side-on shot of a real clip; the clip's second shot faces the camera,
  // so this one pauses before it (the card is checked in the drawer instead).
  {
    fixture: "20190103_180930",
    line: "Leaning, at load, too far back by 2. Ball, at rise, too close to body by 1. Hips, at set point, too far forward by 1.",
    areas: null,
  },
  {
    fixture: "generated/seq-release-late",
    line: LATE,
    areas: ["form", "form", "form"],
    tags: ["Timing", "Timing", "Form"],
  },
  {
    fixture: "generated/fault-shoulder-shrug",
    line: `Shoulders, at rise, shrugged. Leaning, at set point, too far forward by 3. Ball, at release, waits too long by 3.`,
    areas: ["fault", "form", "form"],
    tags: ["Fault", "Form", "Timing"],
  },
  // Set at the bottom: the ball waits at set point while the hips are still
  // going down.
  {
    fixture: "generated/style-two-motion-bottom",
    line: BOTTOM,
    areas: ["form", "form", "form"],
    tags: ["Timing", "Timing", "Form"],
  },
];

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
  expect(
    steady((await items.allTextContents()).map((t) => t.trim()).join(" ")),
  ).toBe(step.line);
  const tags = await items.evaluateAll((els) =>
    els.map((e) => ({
      area: e.getAttribute("data-area"),
      tag: getComputedStyle(e, "::after").content,
    })),
  );
  expect(tags.map((t) => t.area)).toEqual(step.areas);
  expect(tags.map((t) => t.tag)).toEqual(step.tags!.map((a) => `"${a}"`));
}

/**
 * The screen baselines below compare pixels, so text must lay out the same on
 * every machine. The app's system-ui font is Inter on the dev container and
 * something else on CI's Ubuntu runner, which moves line wraps. Liberation
 * Sans is on both (CI: fonts-liberation, via `playwright install --with-deps`).
 */
const PIN_FONT = `*, *::before, *::after {
  font-family: "Liberation Sans", sans-serif !important;
}`;

test("user journey: practice, review, focus, progress", async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript((css) => {
    const add = () => {
      const s = document.createElement("style");
      s.textContent = css;
      document.head.appendChild(s);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  }, PIN_FONT);
  await onboard(page, "?e2e=replay", "Journey");

  // 1. Practice four shots, hearing each readback.
  for (const [i, step] of STEPS.entries()) {
    const single = step.areas !== null;
    const [lines] = await practiceShots(page, step.fixture, 1, {
      pause: !single,
    });
    expect(lines.map(steady), step.fixture).toEqual([
      "Shot captured",
      "Analyzing",
      step.line,
    ]);
    if (single) {
      await checkCard(page, step);
      if (i === 1) {
        await screen(page, "phase7", "practice-card-tags");
        await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
          "practice-card-timing.png",
        );
      }
      if (i === 2)
        await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
          "practice-card-fault.png",
        );
      await page.getByTestId("practice-pause").click();
    }
  }

  // 2. Today's shots: newest first, the score and the first readback line;
  // the footer averages them.
  await page.goto("/practice?e2e=replay");
  await startLiveLoop(page);
  await page.getByTestId("practice-pause").click();
  await page.getByTestId("rep-drawer-toggle").click();
  const drawer = page.getByTestId("rep-drawer");
  await expect(drawer).toBeVisible();
  const KS = ["form", "timing"] as const;
  type Two = Record<(typeof KS)[number], number>;
  const scores: Two[] = [];
  for (const [i, step] of STEPS.entries()) {
    const row = drawer.getByTestId(`rep-row-${i + 1}`);
    await expect(row.getByTestId("rep-row-note")).toBeVisible();
    expect(
      steady((await row.getByTestId("rep-row-note").textContent())!.trim()),
    ).toBe(step.line.split(/(?<=\.) /)[0]!);
    const two = {} as Two;
    for (const k of KS) {
      const cell = row.getByTestId(`rep-row-score-${k}`);
      const f = score(await cell.textContent());
      two[k] = f!;
      await expect(cell).toHaveAttribute("data-band", band(f!));
    }
    scores.push(two);
  }
  const order = await drawer
    .locator('[data-testid^="rep-row-"][href]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(order).toEqual(["rep-row-4", "rep-row-3", "rep-row-2", "rep-row-1"]);
  await screen(page, "phase7", "practice-today-drawer");
  await expect(drawer).toHaveScreenshot("practice-today-drawer.png");
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  for (const k of KS)
    await expect(page.getByTestId(`session-avg-${k}`)).toHaveText(
      String(Math.round(mean(scores.map((s) => s[k])))),
    );
  // A row opens that shot's review.
  await drawer.getByTestId("rep-row-2").click();
  await expect(page.getByTestId("shot-review")).toBeVisible();
  for (const k of KS)
    await expect(page.getByTestId(`review-score-${k}`)).toHaveText(
      scores[1]![k].toFixed(1),
    );

  // 3. The Shots tab: the same scores and lines; review each shot.
  await page.getByTestId("tab-shots").click();
  const rows = page.locator('[data-testid^="shot-row-"]');
  await expect(rows).toHaveCount(4);
  const newestFirst = [...STEPS].reverse();
  const scoresNewestFirst = [...scores].reverse();
  for (const [i, step] of newestFirst.entries()) {
    await expect(rows.nth(i).getByTestId("shot-note")).toBeVisible();
    expect(
      steady(
        (await rows.nth(i).getByTestId("shot-note").textContent())!.trim(),
      ),
    ).toBe(step.line.split(/(?<=\.) /)[0]!);
    for (const k of KS)
      await expect(rows.nth(i).getByTestId(`shot-score-${k}`)).toHaveText(
        new RegExp(`${Math.round(scoresNewestFirst[i]![k])}$`),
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
    for (const k of KS)
      await expect(page.getByTestId(`review-score-${k}`)).toHaveText(
        scoresNewestFirst[i]![k].toFixed(1),
      );
    // Each of the five keyframes moves the clip; the scrubber moves the frame.
    const kfs = ["setup", "load", "arrival", "setPoint", "release"];
    await expect(page.locator('[data-testid^="review-icon-"]')).toHaveCount(5);
    for (const k of kfs) {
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
    await screen(page, "phase7", `review-${i + 1}`);
    if (step.fixture === "generated/seq-release-late") {
      await page.getByTestId("review-icon-setPoint").click();
      await expect(
        page.getByTestId("review-row-setPoint.leg_drive"),
      ).toHaveScreenshot("review-legs-at-set-point-row.png");
    }
    if (step.fixture === "generated/fault-shoulder-shrug") {
      await page.getByTestId("review-icon-load").click();
      await expect(
        page.locator('[data-testid^="review-row-"]').first(),
      ).toHaveScreenshot("review-form-load-fault-row.png");
    }
  }

  // 4. Change the focus (Release) and practice again: only the release items
  // are spoken.
  await page.goto("/practice?e2e=replay");
  await startLiveLoop(page);
  await page.getByTestId("practice-feedback").click();
  await page.getByTestId("feedback-preset-release").click();
  await page.getByTestId("feedback-done").click();
  await expect(page.getByTestId("practice-feedback")).toContainText(
    "Focus: Release",
  );
  const [focused] = await practiceShots(page, "generated/fault-lean-back", 1, {
    pause: false,
  });
  expect(focused).toEqual([
    "Shot captured",
    "Analyzing",
    "Hands, at finish, too high by 1. Elbow, at finish, too high by 1.",
  ]);
  await checkCard(page, {
    fixture: "generated/fault-lean-back",
    line: "Hands, at finish, too high by 1. Elbow, at finish, too high by 1.",
    areas: ["form", "form"],
    tags: ["Form", "Form"],
  });
  await screen(page, "phase7", "practice-focused");
  await expect(page.getByTestId("rep-feedback")).toHaveScreenshot(
    "practice-card-focused.png",
  );
  // The review link opens this shot, at Release.
  await page.getByTestId("rep-review").click();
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
  await expect(page.getByTestId("progress-styles")).toHaveCount(0);
  for (const id of ["progress-least", "progress-faults"])
    await expect(page.getByTestId(id)).toHaveScreenshot(`${id}.png`);
});
