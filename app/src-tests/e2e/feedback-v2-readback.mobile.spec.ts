import { expect, test } from "./fixtures";
import { onboard, practiceShots, screen } from "./helpers";

/**
 * Feedback v2, Phase 3 (docs/feedback-v2-plan.md): practice each generated
 * fixture through the replay practice loop and check the readback the player
 * hears, word for word, and the post-shot card: the items in the same words,
 * each item's color, and the Sequencing / Form scores.
 */

test.use({ viewport: { width: 390, height: 844 } });

interface Case {
  fixture: string;
  /** The readback after "Analyzing". */
  line: string;
  /** Each card item's color, in order. */
  bands: string[];
  screenshot?: string;
}

/*
 * The base fixture (a real recorded shot) sits on the Ball path edge: 0.713
 * torso over the whole clip, 0.742 over the live rep window (the torso length
 * is estimated from the frames in the window; open question 17). Through the
 * practice loop it reads just outside, so the fixtures built from it carry
 * "Ball, at rise, too far out from body by 1." after their own item. The in-zone shot is the side-on shot of a real
 * clip (20190103_180930).
 */
const BP = "Ball, at rise, too far out from body by 1.";
/** The base shot's load (0.640) is deeper than the 0.66 limit (open question 24). */
const HIPS = "Hips, at load, too low by 1.";
const CASES: Case[] = [
  {
    fixture: "20190103_180930",
    line: "All in zone.",
    bands: [],
    screenshot: "practice-card-in-zone",
  },
  { fixture: "generated/seq-base", line: `${HIPS} ${BP}`, bands: ["yellow", "yellow"] },
  { fixture: "generated/seq-dip-late", line: `${HIPS} ${BP}`, bands: ["yellow", "yellow"] },
  {
    fixture: "generated/seq-release-late",
    line: `Release out of sequence, starts after legs straight. ${HIPS} ${BP}`,
    bands: ["red", "yellow", "yellow"],
    screenshot: "practice-card-sequencing",
  },
  {
    // Set point +12% of the shot after leg drive: in zone (open question 25).
    fixture: "generated/seq-set-point-late",
    line: `Release out of sequence, starts after legs straight. ${HIPS}`,
    bands: ["red", "yellow"],
  },
  {
    // The early hands shorten the shot, so its release reads early too
    // (open question 26).
    fixture: "generated/seq-set-point-early",
    line: "Set point vs leg drive, early by 3. Release vs legs straight, early by 2. Head, at release, drifted forward.",
    bands: ["yellow", "yellow", "red"],
  },
  {
    fixture: "generated/fault-shoulder-shrug",
    line: `Shoulders, at load, shrugged. ${HIPS}`,
    bands: ["red", "yellow"],
    screenshot: "practice-card-fault",
  },
  {
    fixture: "generated/fault-elbow-hitch",
    line: `Elbow, at rise, hitched. ${HIPS} ${BP}`,
    bands: ["red", "yellow", "yellow"],
  },
  {
    fixture: "generated/fault-head-drift",
    line: `Head, at release, drifted forward. ${HIPS} ${BP}`,
    bands: ["red", "yellow", "yellow"],
  },
  {
    fixture: "generated/fault-lean-back",
    line: `${HIPS} Leaning, at release, too far back by 1. ${BP}`,
    bands: ["yellow", "yellow", "yellow"],
    screenshot: "practice-card-form",
  },
  { fixture: "generated/seq-rise-early", line: `${BP} ${HIPS}`, bands: ["yellow", "yellow"] },
];

for (const c of CASES) {
  test(`readback: ${c.fixture}`, async ({ page }) => {
    test.setTimeout(120_000);
    await onboard(page, "?e2e=replay", "Readback");
    const [lines] = await practiceShots(page, c.fixture, 1, { pause: false });
    expect(lines).toEqual(["Shot captured", "Analyzing", c.line]);

    const card = page.getByTestId("rep-feedback");
    await expect(card).toBeVisible();
    const items = page.getByTestId("feedback-item");
    if (c.bands.length === 0) {
      await expect(page.getByTestId("feedback-all-in-zone")).toHaveText(
        "All in zone.",
      );
      await expect(items).toHaveCount(0);
    } else {
      // The card shows the spoken items, in the spoken order and words.
      expect(
        (await items.allTextContents()).map((t) => t.trim()).join(" "),
      ).toBe(c.line);
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => e.getAttribute("data-band")),
        ),
      ).toEqual(c.bands);
    }
    // Both scores out of 100, colored by band.
    for (const id of ["rep-score-sequencing", "rep-score-form"]) {
      const s = page.getByTestId(id);
      await expect(s).toHaveText(/\d+\.\d$/);
      const score = Number((await s.textContent())!.match(/[\d.]+$/)![0]);
      const band = score >= 80 ? "green" : score >= 60 ? "yellow" : "red";
      await expect(s).toHaveAttribute("data-band", band);
    }
    if (c.screenshot) await screen(page, "phase3", c.screenshot);
  });
}

test("view check: a shot filmed from the front isn't scored", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await onboard(page, "?e2e=replay", "View");
  // The clip's second shot faces the camera.
  const shots = await practiceShots(page, "20190103_180930", 2, {
    pause: false,
  });
  expect(shots[1]).toEqual([
    "Shot captured",
    "Analyzing",
    "Move the camera to your shooting-arm side.",
  ]);
  await expect(page.getByTestId("practice-wrong-angle")).toHaveText(
    "Move the camera to your shooting-arm side.",
  );
  await screen(page, "phase3", "practice-move-camera");
});
