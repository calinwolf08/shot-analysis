import { expect, test } from "./fixtures";
import { onboard, practiceShots, screen } from "./helpers";

/**
 * Feedback v2, Phase 3 (docs/feedback-v2-plan.md): practice each generated
 * fixture through the replay practice loop and check the readback the player
 * hears, word for word, and the post-shot card: the items in the same words,
 * each item's color, and the score.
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
 * The real clip's side-on shot (20190103_180930) is in zone but for its
 * straight legs at Load. The
 * generated fixtures are built from one real recorded shot whose knees stay
 * a little bent at set point (under the 100° floor, D33), so most lines end
 * with that.
 */
const KNEES = "Knees, at set point, too bent by";
const CASES: Case[] = [
  {
    // Nearly in zone: straight legs at Load (D34's too-straight limit).
    fixture: "20190103_180930",
    line: "Knees, at load, too straight by 1.",
    bands: ["yellow"],
    screenshot: "practice-card-near-zone",
  },
  {
    fixture: "generated/seq-base",
    line: `${KNEES} 2.`,
    bands: ["yellow"],
  },
  {
    fixture: "generated/seq-dip-late",
    line: `${KNEES} 2.`,
    bands: ["yellow"],
  },
  {
    fixture: "generated/seq-release-late",
    line: `Legs, at release, too far ahead by 6. ${KNEES} 3. Hold, at set point, too long by 2.`,
    bands: ["red", "yellow", "yellow"],
    screenshot: "practice-card-timing",
  },
  {
    // Set point 4 frames late: the legs are straight as the release starts.
    fixture: "generated/seq-set-point-late",
    line: `Legs, at release, too far ahead by 6. ${KNEES} 1. Hold, at set point, too long by 1.`,
    bands: ["red", "yellow", "yellow"],
  },
  {
    // Set point early; the head drift is a fixture artifact (open question 18).
    fixture: "generated/seq-set-point-early",
    line: "Head, at finish, drifted forward. Knees, at finish, too bent by 5. Hips, at release, too far back by 2.",
    bands: ["red", "red", "yellow"],
  },
  {
    fixture: "generated/fault-shoulder-shrug",
    line: `Shoulders, at rise, shrugged. ${KNEES} 3.`,
    bands: ["red", "yellow"],
    screenshot: "practice-card-fault",
  },
  {
    fixture: "generated/fault-elbow-hitch",
    line: `Elbow, at set point, hitched. ${KNEES} 3. Hold, at set point, too long by 1.`,
    bands: ["red", "yellow", "yellow"],
  },
  {
    fixture: "generated/fault-head-drift",
    line: `Head, at finish, drifted forward. ${KNEES} 2.`,
    bands: ["red", "yellow"],
  },
  {
    fixture: "generated/fault-lean-back",
    line: `${KNEES} 2. Leaning, at finish, too far back by 1.`,
    bands: ["yellow", "yellow"],
    screenshot: "practice-card-form",
  },
  {
    fixture: "generated/seq-rise-early",
    line: `${KNEES} 3.`,
    bands: ["yellow"],
  },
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
    // The score out of 100, colored by band.
    const s = page.getByTestId("rep-score");
    await expect(s).toHaveText(/\d+\.\d$/);
    const score = Number((await s.textContent())!.match(/[\d.]+$/)![0]);
    const band = score >= 80 ? "green" : score >= 60 ? "yellow" : "red";
    await expect(s).toHaveAttribute("data-band", band);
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
