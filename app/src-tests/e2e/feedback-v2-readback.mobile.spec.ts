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

// D36: the zone is the pros' 10th–90th percentile (1–3 yellow, 4+ red).
// The generated fixtures' base shot sits deep, with the hips back, at set
// point; the real side-on clip is upright at Load.
// D38: hips over knees is measured with straight legs too.
// D39: the generated fixtures' base shot waits ~150 ms at set point (ball
// keeps moving); the late-release shots longest.
// D42: the wait is split by the legs (rising counts half, the first 35 ms
// free), so it drops; seq-rise-early sets the ball before the legs push.
const CASES: Case[] = [
  {
    fixture: "20190103_180930",
    line: "Leaning, at load, too far back by 3. Ball, at load, too close to body by 2. Knees, at load, too straight by 1.",
    bands: ["yellow", "yellow", "yellow"],
    screenshot: "practice-card-near-zone",
  },
  {
    fixture: "generated/seq-base",
    line: "Knees, at set point, too bent by 4. Hips, at rise, too far back by 3. Ball, at release, waits too long by 2.",
    bands: ["red", "yellow", "yellow"],
  },
  {
    fixture: "generated/seq-dip-late",
    line: "Knees, at set point, too bent by 4. Hips, at rise, too far back by 3. Ball, at release, waits too long by 2.",
    bands: ["red", "yellow", "yellow"],
  },
  {
    fixture: "generated/seq-release-late",
    line: "Ball, at release, waits too long by 7. Legs, at release, too far ahead by 6. Knees, at set point, too bent by 4.",
    bands: ["red", "red", "red"],
    screenshot: "practice-card-timing",
  },
  {
    fixture: "generated/seq-set-point-late",
    line: "Ball, at release, waits too long by 6. Legs, at release, too far ahead by 6. Hips, at rise, too far back by 3.",
    bands: ["red", "red", "yellow"],
  },
  {
    fixture: "generated/seq-set-point-early",
    line: "Head, at finish, drifted forward. Knees, at finish, too bent by 7. Hips, at release, too far back by 5.",
    bands: ["red", "red", "red"],
  },
  {
    fixture: "generated/fault-shoulder-shrug",
    line: "Shoulders, at rise, shrugged. Knees, at set point, too bent by 4. Ball, at release, waits too long by 3.",
    bands: ["red", "red", "yellow"],
    screenshot: "practice-card-fault",
  },
  {
    fixture: "generated/fault-elbow-hitch",
    line: "Elbow, at set point, hitched. Knees, at set point, too bent by 4. Ball, at release, waits too long by 4.",
    bands: ["red", "red", "red"],
  },
  {
    fixture: "generated/fault-head-drift",
    line: "Head, at finish, drifted forward. Knees, at set point, too bent by 4. Hips, at rise, too far back by 3.",
    bands: ["red", "red", "yellow"],
  },
  {
    fixture: "generated/fault-lean-back",
    line: "Knees, at set point, too bent by 4. Hips, at rise, too far back by 3. Ball, at release, waits too long by 2.",
    bands: ["red", "yellow", "yellow"],
    screenshot: "practice-card-form",
  },
  {
    fixture: "generated/seq-rise-early",
    line: "Ball, at set point, set too early by 4. Knees, at set point, too bent by 4. Leaning, at set point, too far forward by 3.",
    bands: ["red", "red", "yellow"],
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
    // Form and Timing out of 100, each colored by band.
    for (const k of ["form", "timing"]) {
      const s = page.getByTestId(`rep-score-${k}`);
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
  // The clip's second shot faces the camera. The flash shows for 2.5 s, while
  // the first shot's readback may still be speaking: catch it as it shows.
  const flash = page.getByTestId("practice-wrong-angle");
  const seen = flash.waitFor({ timeout: 110_000 }).then(async () => {
    const text = await flash.textContent();
    await screen(page, "phase3", "practice-move-camera");
    return text?.trim();
  });
  const shots = await practiceShots(page, "20190103_180930", 2, {
    pause: false,
  });
  expect(shots[1]).toEqual([
    "Shot captured",
    "Analyzing",
    "Move the camera to your shooting-arm side.",
  ]);
  expect(await seen).toBe("Move the camera to your shooting-arm side.");
});
