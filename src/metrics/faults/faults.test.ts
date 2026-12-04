import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { keyframeSamples, resampleUniform } from "../keyframes/measure";
import { detectEvents } from "../v3/events";
import { computeSignals, type SignalFrame } from "../v3/signals";
import { FAULTS, faultMeasures, type FaultId } from "./measure";
import {
  checkFaultThresholds,
  faultFails,
  type FaultThresholds,
} from "./thresholds";

const read = <T>(p: string): T =>
  JSON.parse(fs.readFileSync(path.resolve(__dirname, p), "utf8")) as T;
const ROOT = "../../..";
const thresholds = read<{ faults: FaultThresholds }>(
  `${ROOT}/app/static/reference/live-targets-keyframes.json`,
).faults;
const GEN = `${ROOT}/app/src-tests/fixtures/poses/generated`;

const measure = (id: string) => {
  const p = read<{ width: number; height: number; frames: SignalFrame[] }>(
    `${GEN}/${id}.json`,
  );
  const sig = computeSignals(resampleUniform(p.frames), {
    aspect: p.width / p.height,
    shootingHand: "right",
  });
  const ev = detectEvents(sig);
  return faultMeasures(sig, ev, keyframeSamples(sig, ev));
};
const failing = (id: string) => {
  const m = measure(id);
  return FAULTS.filter((f) => faultFails(m[f], thresholds[f]) === true);
};

describe("fault thresholds", () => {
  it("cover every fault", () => {
    expect(() => checkFaultThresholds(thresholds)).not.toThrow();
  });

  it("the base shot shows no fault", () => {
    expect(failing("seq-base")).toEqual([]);
  });

  it("each fault fixture trips its fault and only that one", () => {
    const cases: [string, FaultId][] = [
      ["fault-shoulder-shrug", "shoulder_shrug"],
      ["fault-elbow-hitch", "elbow_hitch"],
      ["fault-head-drift", "head_drift"],
    ];
    for (const [id, f] of cases) expect(failing(id), id).toEqual([f]);
    // Lean back is the No lean back standard, not a fault.
    expect(failing("fault-lean-back")).toEqual([]);
  });

  it("no accepted reference shot fails a fault", () => {
    const ref = read<{
      shots: {
        id: string;
        view: { accepted: boolean };
        faults: Record<FaultId, { value: number | null }>;
      }[];
    }>(`${ROOT}/reference-data/coach-reference.json`);
    const accepted = ref.shots.filter((s) => s.view.accepted);
    expect(accepted.length).toBeGreaterThanOrEqual(30);
    for (const s of accepted) {
      for (const f of FAULTS) {
        const m = {
          id: f,
          unit: "torso" as const,
          from: 0,
          to: 0,
          value: s.faults[f].value,
        };
        expect(faultFails(m, thresholds[f]), `${s.id} ${f}`).not.toBe(true);
      }
    }
  });

  it("an unmeasured fault is not judged", () => {
    expect(
      faultFails(
        { id: "head_drift", value: null, unit: "torso", from: null, to: null },
        thresholds.head_drift,
      ),
    ).toBeNull();
  });
});
