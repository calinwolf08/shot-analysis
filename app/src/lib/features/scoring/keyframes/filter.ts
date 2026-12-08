/**
 * The old feedback filter (`feedbackChecks` setting: the keyframe checks the
 * player wanted feedback on), kept only to read a saved selection into the
 * feedback focus (`../feedback/focus.ts`, `resolveFocus`), and for the form
 * presets the focus sheet builds from `FEEDBACK_PRESETS`.
 *
 * Pure.
 */
import {
  ALL_CHECK_KEYS,
  KEYFRAMES,
  checkKey,
  parseCheckKey,
  type CheckId,
  type Keyframe,
} from "basketball-shot-analysis";

/**
 * The old live focus areas (one per v3 phase, plus rhythm), kept only to read
 * a selection saved before the feedback filter; older ids map onto them.
 */
const LEGACY_AREAS = ["load", "rise", "set-point", "release", "rhythm"];
const LEGACY_AREA_IDS: Readonly<Record<string, string>> = {
  "base-balance": "load",
  "load-depth": "load",
  elbow: "set-point",
  head: "set-point",
  "follow-through": "release",
};
function normalizeAreas(ids: readonly string[]): string[] {
  const set = new Set(ids.map((id) => LEGACY_AREA_IDS[id] ?? id));
  return LEGACY_AREAS.filter((a) => set.has(a));
}

export interface FeedbackPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly checks: readonly string[];
}

function pick(
  checks: readonly CheckId[],
  keyframes: readonly Keyframe[],
): string[] {
  return ALL_CHECK_KEYS.filter((id) => {
    const k = parseCheckKey(id)!;
    return checks.includes(k.check) && keyframes.includes(k.keyframe);
  });
}

const LEGS: readonly Keyframe[] = [
  "load",
  "rise",
  "arrival",
  "setPoint",
  "release",
];

export const FEEDBACK_PRESETS: readonly FeedbackPreset[] = [
  {
    id: "all",
    name: "All feedback",
    description: "Every check at every phase.",
    checks: ALL_CHECK_KEYS,
  },
  {
    id: "legs",
    name: "Legs",
    description:
      "Knees, hips and leg drive from Load to Release: are your legs driving as the ball reaches set point?",
    checks: pick(
      ["knee_bend", "load_depth", "hips_over_knees", "leg_drive"],
      LEGS,
    ),
  },
  {
    id: "timing",
    name: "Timing",
    description:
      "Where your legs are when the ball arrives at set point and when the release starts, and how long the ball waits there.",
    checks: pick(["leg_drive", "hold"], ["arrival", "setPoint"]),
  },
  {
    id: "set-point",
    name: "Set point",
    description:
      "Hands and elbow as the ball arrives at set point, the ball's path on the way up, and how long you hold it.",
    checks: pick(
      ["hand_height", "ball_path", "elbow_bend", "hold"],
      ["rise", "arrival", "setPoint"],
    ),
  },
  {
    id: "dip",
    name: "Dip & load",
    description:
      "Where the ball goes and how you sit into the shot at Setup and Load.",
    checks: pick(
      ["hand_height", "ball_close", "knee_bend", "load_depth", "back"],
      ["setup", "load"],
    ),
  },
  {
    id: "release",
    name: "Release",
    description: "Hands and elbow at the release, plus staying tall.",
    checks: pick(["hand_height", "elbow_bend", "back"], ["release"]),
  },
  {
    id: "posture",
    name: "Posture",
    description: "Back and hips through the whole shot.",
    checks: pick(["back", "hips_over_knees"], KEYFRAMES),
  },
];

/** Known check ids only, in catalog order, duplicates merged. */
export function normalizeChecks(ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ALL_CHECK_KEYS.filter((id) => set.has(id));
}

/**
 * Legacy focus areas (one per v3 phase, plus rhythm) → the checks at those
 * keyframes. Rhythm (timing) becomes the hold at set point.
 */
const AREA_KEYFRAMES: Readonly<Record<string, readonly Keyframe[]>> = {
  load: ["setup", "load"],
  rise: ["rise"],
  "set-point": ["arrival", "setPoint"],
  release: ["release"],
};

export function checksForAreas(areaIds: readonly string[]): string[] {
  const out = new Set<string>();
  for (const a of normalizeAreas(areaIds)) {
    if (a === "rhythm") out.add(checkKey("setPoint", "hold"));
    for (const k of AREA_KEYFRAMES[a] ?? []) {
      for (const id of ALL_CHECK_KEYS)
        if (parseCheckKey(id)!.keyframe === k) out.add(id);
    }
  }
  return normalizeChecks([...out]);
}

/**
 * The enabled checks from the stored settings: the saved filter, else the
 * legacy focus areas mapped onto checks, else null (every check).
 */
export function resolveEnabled(
  feedbackChecks: readonly string[] | null,
  legacyAreas: readonly string[] = [],
): ReadonlySet<string> | null {
  if (feedbackChecks) return new Set(normalizeChecks(feedbackChecks));
  const mapped = checksForAreas(legacyAreas);
  return mapped.length > 0 ? new Set(mapped) : null;
}
