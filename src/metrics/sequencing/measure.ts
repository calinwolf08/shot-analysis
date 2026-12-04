/**
 * Sequencing for a shot's frames (docs/feedback-v2-plan.md): the same even
 * time grid and events as the keyframes.
 */
import { computeSignals, type SignalFrame } from "../v3/signals";
import { detectEvents } from "../v3/events";
import { overrideEvents } from "../v3/metrics";
import {
  resampleUniform,
  setPointReached,
  type KeyframeOptions,
} from "../keyframes/measure";
import { sequencingFromSignals, type ShotSequencing } from "./core";

export function computeShotSequencing(
  frames: readonly SignalFrame[],
  opts: KeyframeOptions,
): ShotSequencing {
  const sig = computeSignals(resampleUniform(frames), opts);
  const detected = detectEvents(sig);
  const ev = opts.events
    ? overrideEvents(sig, detected, opts.events)
    : detected;
  return sequencingFromSignals(sig, ev, setPointReached(sig, ev));
}
