import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { EVENT_PAD_AFTER, EVENT_PAD_BEFORE } from "../v3/labeled";
import type { SignalFrame } from "../v3/signals";
import {
  SEQUENCING_CHECKS,
  SEQUENCING_DEFS,
  type SequencingOrder,
  type ShotSequencing,
} from "./core";
import {
  RED_SCORE,
  checkSequencingZones,
  scoreSequencingCheck,
  type SequencingZone,
} from "./zones";
import { computeShotSequencing } from "./measure";
import {
  computeShotKeyframes,
  KEYFRAME_SCHEMA_VERSION,
} from "../keyframes/measure";

type Pose = {
  width: number;
  height: number;
  frames: SignalFrame[];
};
const read = <T>(p: string) => JSON.parse(fs.readFileSync(p, "utf8")) as T;
const measure = (p: Pose, frames = p.frames) =>
  computeShotSequencing(frames, {
    aspect: p.width / p.height,
    shootingHand: "right",
  });

// ---- the generated sequencing fixtures (feedback v2 Phase 0) ----------------

const GEN = path.resolve(
  __dirname,
  "../../../app/src-tests/fixtures/poses/generated",
);
const gen = (id: string) => measure(read<Pose>(path.join(GEN, `${id}.json`)));
const base = gen("seq-base");
const off = (s: ShotSequencing, id: (typeof SEQUENCING_CHECKS)[number]) =>
  s.checks[id].offsetMs!;
const FRAME_MS = 1000 / 30;

describe("sequencing on the generated fixtures", () => {
  it("measures all four checks on the base shot, a one-motion shot", () => {
    for (const id of SEQUENCING_CHECKS) {
      expect(base.checks[id].offsetMs, id).not.toBeNull();
    }
    expect(base.style).toBe("one-motion");
    // The release starts before the legs are straight.
    expect(base.checks["seq.release"].order).toBe("before");
  });

  it("standards are Set point and Release; Dip and Rise are style", () => {
    expect(
      SEQUENCING_CHECKS.filter((c) => SEQUENCING_DEFS[c].kind === "standard"),
    ).toEqual(["seq.set_point", "seq.release"]);
  });

  it("each shifted hand event moves its offset by about the shift", () => {
    const cases: [string, (typeof SEQUENCING_CHECKS)[number], number][] = [
      ["seq-dip-early", "seq.dip", -10],
      ["seq-dip-late", "seq.dip", 20],
      ["seq-rise-early", "seq.rise", -6],
      ["seq-rise-late", "seq.rise", 6],
      ["seq-set-point-late", "seq.set_point", 4],
      ["seq-set-point-early", "seq.set_point", -6],
      ["seq-release-late", "seq.release", 3],
    ];
    for (const [id, check, frames] of cases) {
      const s = gen(id);
      const moved = off(s, check) - off(base, check);
      // Set point is read where the ball slows down (the arrival), which
      // moves with the set point but not by all of it: the same way, by at
      // least a third of the shift.
      if (check === "seq.set_point") {
        expect(Math.sign(moved), id).toBe(Math.sign(frames));
        expect(Math.abs(moved), id).toBeGreaterThanOrEqual(
          (Math.abs(frames) * FRAME_MS) / 3,
        );
        continue;
      }
      const tol = Math.max(1.5, Math.abs(frames) * 0.3) * FRAME_MS;
      expect(Math.abs(moved - frames * FRAME_MS), id).toBeLessThanOrEqual(tol);
    }
  });

  it("orders: hands start up before the legs drive (later when late), release late after the legs", () => {
    // Rise: hands start rising vs the knees start straightening. Every
    // reference shot but one starts the hands first.
    const rise = (id: string) => off(gen(id), "seq.rise");
    expect(gen("seq-rise-early").checks["seq.rise"].order).toBe("before");
    expect(rise("seq-rise-early")).toBeLessThan(rise("seq-base"));
    expect(rise("seq-rise-late")).toBeGreaterThan(rise("seq-base"));
    expect(gen("seq-release-late").checks["seq.release"].order).toBe("after");
  });

  it("classifies the styles", () => {
    expect(gen("style-two-motion-bottom").style).toBe(
      "two-motion-set-at-bottom",
    );
    expect(gen("style-set-and-hold").style).toBe("two-motion-set-and-hold");
    for (const id of [
      "seq-dip-early",
      "seq-dip-late",
      "seq-rise-late",
      "seq-set-point-late",
      "seq-release-late",
      "fault-head-drift",
      "fault-lean-back",
      "fault-shoulder-shrug",
    ]) {
      expect(gen(id).style, id).toBe("one-motion");
    }
    // An elbow hitch stalls the ball low on the way up: the same read.
    expect(gen("fault-elbow-hitch").style).toBe("two-motion-set-at-bottom");
    // Hands up 5 frames early: the ball reaches set point (slows there) at
    // the hips' bottom, so it reads as set at the bottom.
    expect(gen("seq-rise-early").style).toBe("two-motion-set-at-bottom");
    // Set point 6 frames early puts the set point at the knees' bottom with
    // the release as the legs drive: it looks exactly like set-at-bottom.
    // (The Set point check still flags it: every shot is graded as one-motion.)
    expect(gen("seq-set-point-early").style).toBe("two-motion-set-at-bottom");
  });
});

// ---- stability on real shots (Curry reference) ------------------------------

const CURRY = path.resolve(__dirname, "../../../test-data/stephen-curry-1");
const P = read<Pose>(path.join(CURRY, "poses.json"));
const L = read<{ shots: { startFrame: number; endFrame: number }[] }>(
  path.join(CURRY, "labels.json"),
);
const windowOf = (s: { startFrame: number; endFrame: number }) =>
  P.frames.slice(
    Math.max(0, s.startFrame - EVENT_PAD_BEFORE),
    s.endFrame + EVENT_PAD_AFTER + 1,
  );

describe("sequencing stability (same motion, sampled differently)", () => {
  it("is deterministic", () => {
    for (const s of L.shots) {
      const w = windowOf(s);
      expect(measure(P, w)).toEqual(
        measure(
          P,
          w.map((f) => ({ ...f })),
        ),
      );
    }
  });

  it("a dropped frame almost never moves an offset by more than a frame", () => {
    const shifts: number[] = [];
    let styleChanges = 0;
    let runs = 0;
    for (const s of L.shots) {
      const w = windowOf(s);
      const ref = measure(P, w);
      for (let d = 5; d < w.length - 5; d++) {
        const got = measure(
          P,
          w.filter((_, j) => j !== d),
        );
        runs++;
        if (got.style !== ref.style) styleChanges++;
        for (const id of SEQUENCING_CHECKS) {
          const a = got.checks[id].offsetMs;
          const b = ref.checks[id].offsetMs;
          expect(a === null, `${id} drop ${d}`).toBe(b === null);
          if (a !== null && b !== null) shifts.push(Math.abs(a - b));
        }
      }
    }
    const within = shifts.filter((x) => x <= FRAME_MS).length / shifts.length;
    expect(within).toBeGreaterThanOrEqual(0.95);
    // The style (information only) hangs on where the ball slows down, a
    // speed threshold: a dropped frame flips about 1 in 20 borderline shots.
    expect(styleChanges / runs).toBeLessThanOrEqual(0.06);
  });
});

describe("stored with the keyframes (schema 7)", () => {
  it("computeShotKeyframes carries the same sequencing, and the view check", () => {
    const p = read<Pose>(path.join(GEN, "seq-base.json"));
    const opts = { aspect: p.width / p.height, shootingHand: "right" as const };
    const k = computeShotKeyframes(p.frames, opts);
    expect(k.schemaVersion).toBe(KEYFRAME_SCHEMA_VERSION);
    expect(k.sequencing).toEqual(computeShotSequencing(p.frames, opts));
    expect(k.view?.accepted).toBe(true);
  });
});

// ---- coach-set zones (feedback v2 Phase 2) ------------------------------------

describe("sequencing zones", () => {
  const zones = read<{ sequencing: Record<string, SequencingZone> }>(
    path.resolve(
      __dirname,
      "../../../app/static/reference/live-targets-keyframes.json",
    ),
  ).sequencing;
  const score = (id: string, c: (typeof SEQUENCING_CHECKS)[number]) =>
    scoreSequencingCheck(gen(id).checks[c], zones[c]!);

  it("covers every check; only Set point and Release are scored", () => {
    expect(() => checkSequencingZones(zones)).not.toThrow();
    expect(SEQUENCING_CHECKS.filter((c) => zones[c]!.scored)).toEqual([
      "seq.set_point",
      "seq.release",
    ]);
  });

  it("scores 0 inside, +1 per ramp outside; reversed and outside = red", () => {
    const z: SequencingZone = {
      passMin: -100,
      passMax: 0,
      ramp: 50,
      unit: "ms",
      order: "before",
      scored: true,
    };
    const c = (offsetMs: number) => ({
      id: "seq.release" as const,
      handFrame: 0,
      legFrame: 0,
      offsetMs,
      offsetPct: offsetMs / 10,
      order: (Math.abs(offsetMs) <= 15
        ? "together"
        : offsetMs < 0
          ? "before"
          : "after") as SequencingOrder,
    });
    expect(scoreSequencingCheck(c(-50), z).score).toBe(0);
    expect(scoreSequencingCheck(c(-200), z)).toMatchObject({
      score: 2,
      outOfSequence: false,
    });
    // Just past the edge in the wrong order: out of sequence, red.
    expect(scoreSequencingCheck(c(20), z)).toMatchObject({
      outOfSequence: true,
      score: RED_SCORE,
    });
    // A zone that allows either order never reports out of sequence.
    expect(
      scoreSequencingCheck(c(500), { ...z, order: "either" }).outOfSequence,
    ).toBe(false);
    expect(
      scoreSequencingCheck(
        { ...c(0), offsetMs: null, offsetPct: null, order: null },
        z,
      ).score,
    ).toBeNull();
    // A % zone reads the % offset (here a tenth of the ms).
    const pz: SequencingZone = {
      ...z,
      passMin: -10,
      passMax: 0,
      ramp: 5,
      unit: "pct",
    };
    expect(scoreSequencingCheck(c(-50), pz).score).toBe(0);
    expect(scoreSequencingCheck(c(-200), pz).score).toBe(2);
  });

  it("the fixtures land where they were built to", () => {
    const sp = (id: string) => score(id, "seq.set_point");
    const rel = (id: string) => score(id, "seq.release");
    // A one-motion shot is in zone on both standards.
    expect(sp("seq-base").score).toBe(0);
    expect(rel("seq-base").score).toBe(0);
    // (The app scores the set point as positions now — the legs when the
    // ball arrives, and the hold: ../keyframes. These zones are reference
    // data.) Release after the legs are straight: out of sequence.
    for (const id of ["seq-release-late", "style-set-and-hold"]) {
      expect(rel(id).outOfSequence, id).toBe(true);
      expect(rel(id).score!, id).toBeGreaterThanOrEqual(RED_SCORE);
    }
  });
});
