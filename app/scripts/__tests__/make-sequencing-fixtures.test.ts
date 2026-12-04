/**
 * The generated sequencing and fault fixtures (feedback v2 Phase 0):
 * committed files match the generator, each moves the events it was built to
 * move (and never the legs), and each replays into exactly one shot.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createReplayAnalysisService } from "$lib/features/analysis";
import { createNodeFixtureLoader } from "$lib/shared/testing/fixture-loader";
import {
  GENERATED_DIR,
  LEG_EVENTS,
  generate,
  loadBase,
  type EventFrames,
} from "../make-sequencing-fixtures";

const all = generate(loadBase());
const byId = new Map(all.map((g) => [g.id, g]));
const shift = (g: (typeof all)[number], e: keyof EventFrames) =>
  g.expected.detectedEvents[e]! - g.expected.baseEvents[e]!;

describe("generated sequencing and fault fixtures", () => {
  it("the committed files are exactly what the generator builds", () => {
    const manifest = JSON.parse(
      readFileSync(join(GENERATED_DIR, "manifest.json"), "utf8"),
    ) as { fixtures: { id: string }[] };
    expect(manifest.fixtures.map((f) => f.id)).toEqual(
      all.map((g) => `generated/${g.id}`),
    );
    for (const g of all) {
      const onDisk = readFileSync(join(GENERATED_DIR, `${g.id}.json`), "utf8");
      expect(onDisk, `${g.id}.json is stale: rerun the generator`).toBe(
        JSON.stringify(g.fixture),
      );
      const expected = JSON.parse(
        readFileSync(join(GENERATED_DIR, `${g.id}.expected.json`), "utf8"),
      );
      expect(expected).toEqual(g.expected);
    }
  });

  it("never moves the leg events", () => {
    for (const g of all) {
      for (const e of LEG_EVENTS) {
        expect(Math.abs(shift(g, e)), `${g.id} ${e}`).toBeLessThan(0.15);
      }
    }
  });

  it("moves each hand event by about the intended shift", () => {
    for (const g of all) {
      const intended = g.expected.intended as {
        kind: string;
        shiftFrames?: Partial<Record<keyof EventFrames, number>>;
      };
      if (intended.kind !== "sequencing") continue;
      for (const [e, d] of Object.entries(intended.shiftFrames ?? {})) {
        // Within 1.5 frames, or 30% of a large shift.
        const tol = Math.max(1.5, Math.abs(d) * 0.3);
        expect(
          Math.abs(shift(g, e as keyof EventFrames) - d),
          `${g.id} ${e}`,
        ).toBeLessThanOrEqual(tol);
      }
    }
  });

  it("the out-of-sequence and style fixtures show their order", () => {
    const ev = (id: string) => byId.get(id)!.expected.detectedEvents;
    // Base: release starts before the legs are straight (one-motion).
    expect(ev("seq-base").setPoint!).toBeLessThan(
      ev("seq-base").kneesStraight!,
    );
    // Release late: after the legs are straight.
    expect(ev("seq-release-late").setPoint!).toBeGreaterThan(
      ev("seq-release-late").kneesStraight!,
    );
    // Rise early / late: either side of the knees bottoming out.
    expect(ev("seq-rise-early").ballRiseStart!).toBeLessThan(
      ev("seq-rise-early").kneesDeepest! - 5,
    );
    expect(ev("seq-rise-late").ballRiseStart!).toBeGreaterThan(
      ev("seq-rise-late").kneesDeepest!,
    );
    // Set at the bottom: set point near the knees' deepest, release as the
    // legs start extending.
    const bottom = ev("style-two-motion-bottom");
    expect(
      Math.abs(bottom.setPointReached! - bottom.kneesDeepest!),
    ).toBeLessThanOrEqual(3);
    expect(
      Math.abs(bottom.setPoint! - bottom.kneesStartStraightening!),
    ).toBeLessThanOrEqual(1.5);
    // Set and hold: release well after the legs are straight.
    const hold = ev("style-set-and-hold");
    expect(hold.setPoint!).toBeGreaterThan(hold.kneesStraight! + 4);
  });

  it("each fixture replays into exactly one shot", async () => {
    const service = createReplayAnalysisService({
      loadFixture: createNodeFixtureLoader(),
    });
    for (const g of all) {
      const result = await service.analyzeVideoFile(
        { kind: "fixture", fixtureId: `generated/${g.id}` },
        { shootingHand: "right", profile: "pro-form" },
      );
      expect(result.shots.length, g.id).toBe(1);
    }
  }, 120_000);
});
