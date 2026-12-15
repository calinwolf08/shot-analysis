/**
 * Keyframe check catalog: body positions measured at six moments of the shot
 * (docs/keyframe-review-plan.md). Replaces the v3 phase/delta/timing metrics.
 *
 * A check id is `<keyframe>.<check>` (e.g. `rise.knee_bend`).
 *
 * Pure data.
 */

export const KEYFRAMES = [
  "setup",
  "load",
  "rise",
  "arrival",
  "setPoint",
  "release",
] as const;
export type Keyframe = (typeof KEYFRAMES)[number];

export const CHECKS = [
  "hand_height",
  "ball_close",
  "ball_path",
  "hold",
  "leg_drive",
  "elbow_bend",
  "knee_bend",
  "load_depth",
  "back",
  "hips_over_knees",
  "elbow_lift",
  "hand_forward",
  "hand_reach",
  "ball_wait",
  "ball_early",
] as const;
export type CheckId = (typeof CHECKS)[number];

/** `ratio`: a share of the same distance elsewhere in the shot (0–1). */
/** `pct`: % of the shot (hips lowest → arm extended), so shot speed doesn't matter. */
/** `drive`: where the hips are in the player's own dip (0 = lowest, 100 = highest, −100 = before the dip). */
/** `arm`: the player's own arm length (shoulder → elbow → wrist), D38. */
/** `ms`: milliseconds. */
export type CheckUnit =
  | "deg"
  | "torso"
  | "thigh"
  | "arm"
  | "pct"
  | "ratio"
  | "drive"
  | "ms";

export const BODY_PARTS = [
  "hands",
  "elbow",
  "knees",
  "legs",
  "back",
  "hips",
] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

export interface CheckDef {
  readonly id: CheckId;
  /** Player-facing name ("Knee bend"). */
  readonly name: string;
  readonly part: BodyPart;
  readonly unit: CheckUnit;
  /** Keyframes this check is measured at. */
  readonly keyframes: readonly Keyframe[];
  /** One-line explanation (the "i" in the feedback sheet). */
  readonly help: string;
  /**
   * Text for a value BELOW / ABOVE the target band, always "<part> too
   * <direction>" so the fix is obvious. Shown as "<phrase> by N".
   */
  readonly low: string;
  readonly high: string;
}

const ALL: readonly Keyframe[] = KEYFRAMES;

/**
 * Sign conventions (see ./measure): angles in degrees, joint angles smaller =
 * more bent; heights + = higher; horizontal offsets + = toward the direction
 * the player faces; back lean + = leaning forward.
 */
export const CHECK_DEFS: Readonly<Record<CheckId, CheckDef>> = {
  hand_height: {
    id: "hand_height",
    name: "Hand height",
    part: "hands",
    unit: "arm",
    keyframes: ALL,
    help: "Where your hands are: against your hips at Load and Rise, against your head from Set point on.",
    low: "Hands too low",
    high: "Hands too high",
  },
  ball_close: {
    id: "ball_close",
    name: "Ball close to body",
    part: "hands",
    unit: "arm",
    keyframes: ["setup", "load"],
    help: "How far the ball is in front of your hips while you start the shot.",
    low: "Ball too close to body",
    high: "Ball too far from body",
  },
  ball_path: {
    id: "ball_path",
    name: "Ball path",
    part: "hands",
    unit: "torso",
    keyframes: ["rise"],
    help: "How far in front of your body the ball is as it passes chest height on the way up. Push up through the ball; don't pull it out and back in.",
    low: "Ball too close to body",
    high: "Ball too far out from body (pulled)",
  },
  hold: {
    id: "hold",
    name: "Hold at set point",
    part: "hands",
    unit: "pct",
    keyframes: ["arrival"],
    help: "How long the ball waits at set point: from the ball reaching set point to the release starting, as a % of the shot (Rise to Finish). A one-motion shot doesn't wait.",
    low: "Hold too short",
    high: "Hold too long",
  },
  leg_drive: {
    id: "leg_drive",
    name: "Leg drive",
    part: "legs",
    unit: "drive",
    keyframes: ["setup", "load", "arrival", "setPoint"],
    help: "How far your legs have driven: where your hips are between the bottom of your dip (0) and their highest point (100). The ball should arrive at set point as the legs start driving, and the release should start before the legs are straight.",
    low: "Legs too slow (still at the bottom)",
    high: "Legs too far ahead (already straight)",
  },
  elbow_bend: {
    id: "elbow_bend",
    name: "Elbow bend",
    part: "elbow",
    unit: "deg",
    keyframes: ALL,
    help: "The angle at your shooting elbow.",
    low: "Elbow too bent",
    high: "Elbow too straight",
  },
  knee_bend: {
    id: "knee_bend",
    name: "Knee bend",
    part: "knees",
    unit: "deg",
    // Not at Set point (shown as "Release"): the leg drive there says it.
    keyframes: KEYFRAMES.filter((k) => k !== "setPoint"),
    help: "How bent your knees are (180° = straight). Each keyframe has its own limit for too bent (the dip too deep, or the legs late to drive); Load and Rise also have one for too straight (the legs not loaded).",
    low: "Knees too bent",
    high: "Knees too straight",
  },
  load_depth: {
    id: "load_depth",
    name: "Load depth",
    part: "hips",
    unit: "ratio",
    keyframes: ["load"],
    help: "How low your hips drop in the load: their height above your ankles, as a share of your leg length (1 = straight legs).",
    low: "Hips too low (dip too deep)",
    high: "Hips too high (dip too shallow)",
  },
  back: {
    id: "back",
    name: "Back posture",
    part: "back",
    unit: "deg",
    keyframes: ALL,
    help: "How far your torso leans forward or back.",
    low: "Leaning too far back",
    high: "Leaning too far forward",
  },
  hips_over_knees: {
    id: "hips_over_knees",
    name: "Hips over knees",
    part: "hips",
    unit: "thigh",
    keyframes: ALL,
    help: "Whether your hips sit over your knees or behind them.",
    low: "Hips too far back",
    high: "Hips too far forward",
  },
  // D37: the elbow and the hand as positions (a box where each should be).
  // D38: the elbow as the upper arm's angle, so arm length doesn't matter.
  elbow_lift: {
    id: "elbow_lift",
    name: "Elbow height",
    part: "elbow",
    unit: "deg",
    keyframes: ALL,
    help: "The angle of your upper arm from your shoulder: 0° hanging straight down, 90° pointing straight forward, 180° straight up.",
    low: "Elbow too low",
    high: "Elbow too high",
  },
  hand_forward: {
    id: "hand_forward",
    name: "Hand forward",
    part: "hands",
    unit: "arm",
    keyframes: ["arrival", "setPoint", "release"],
    help: "How far your shooting hand is in front of your head (Set point, Release) or your shoulder (Finish).",
    low: "Hands too far back",
    high: "Hands too far forward",
  },
  hand_reach: {
    id: "hand_reach",
    name: "Hand height",
    part: "hands",
    unit: "arm",
    keyframes: ["release"],
    help: "How high your shooting hand finishes above your shoulder.",
    low: "Hands too low",
    high: "Hands too high",
  },
  ball_wait: {
    id: "ball_wait",
    name: "Ball keeps moving",
    part: "hands",
    unit: "ms",
    keyframes: ["setPoint"],
    help: "How long the ball waits between reaching set point and the release starting (time it rises slower than 5 torso lengths a second), by what the legs were doing: while they rise it counts half, once they're straight it counts fully. The first 0.035 s is free (the ball turning over). A ball waiting on straight legs has lost the jump's upward speed.",
    low: "Ball waits too little",
    high: "Ball waits too long",
  },
  ball_early: {
    id: "ball_early",
    name: "Legs drive the ball",
    part: "hips",
    unit: "ms",
    keyframes: ["arrival"],
    help: "How long the ball sits at set point before the legs start up (hips under 15% of the way up). The arms arrive with nothing under them and lose their upward speed.",
    low: "Ball set too late",
    high: "Ball set too early",
  },
};

/**
 * Player-facing keyframe names (D33). The internal ids are older names, one
 * step behind: `setup` is when the ball starts dropping ("Load"), `load` when
 * it starts rising ("Rise"), `arrival` when it reaches set point ("Set
 * point"), `setPoint` when the push starts ("Release") and `release` when the
 * arm is extended ("Finish"). Internal `rise` (the ball passing the chest) is
 * not shown.
 */
export const KEYFRAME_NAME: Readonly<Record<Keyframe, string>> = {
  setup: "Load",
  load: "Rise",
  rise: "Chest",
  arrival: "Set point",
  setPoint: "Release",
  release: "Finish",
};

/** The keyframes the review shows, always all of them, in this order. */
export const SHOWN_KEYFRAMES: readonly Keyframe[] = [
  "setup",
  "load",
  "arrival",
  "setPoint",
  "release",
];

/** Spoken lead-in for a keyframe ("At release: hands too low by 1."). */
export const KEYFRAME_LEAD_IN: Readonly<Record<Keyframe, string>> = {
  setup: "As the ball drops",
  load: "As the ball starts up",
  rise: "As the ball passes your chest",
  arrival: "When the ball reaches set point",
  setPoint: "As the release starts",
  release: "At the finish",
};

export const BODY_PART_NAME: Readonly<Record<BodyPart, string>> = {
  hands: "Hands",
  elbow: "Elbow",
  knees: "Knees",
  legs: "Legs",
  back: "Back",
  hips: "Hips",
};

export const checkKey = (keyframe: Keyframe, check: CheckId): string =>
  `${keyframe}.${check}`;

export function parseCheckKey(
  key: string,
): { keyframe: Keyframe; check: CheckId } | null {
  const [k, c] = key.split(".");
  if (!(KEYFRAMES as readonly string[]).includes(k ?? "")) return null;
  if (!(CHECKS as readonly string[]).includes(c ?? "")) return null;
  const def = CHECK_DEFS[c as CheckId];
  if (!def.keyframes.includes(k as Keyframe)) return null;
  return { keyframe: k as Keyframe, check: c as CheckId };
}

/** Every check id, in keyframe order then catalog order. */
export const ALL_CHECK_KEYS: readonly string[] = KEYFRAMES.flatMap((k) =>
  CHECKS.filter((c) => CHECK_DEFS[c].keyframes.includes(k)).map((c) =>
    checkKey(k, c),
  ),
);

/**
 * Scored standards (docs/feedback-v2-plan.md, Form changes): only measures
 * that hold up from side-on to 35° off it. Every other check is style:
 * shown with its value, not scored. The legs at Set point and Release
 * (internal arrival, setPoint) and the hold are the sequencing checks, as
 * positions (docs/sequencing-redesign-confirmation.md). The knee bend has a
 * "too bent" limit at every shown keyframe (D33), in place of load depth.
 * D35: every meaningful check at each keyframe is scored (leg drive at
 * Load and Rise, load depth and hips over knees at Finish stay style).
 * D37: the elbow and the hand as positions (elbow height / forward against
 * the shoulder; hand forward, and hand height at Finish); the elbow angle is
 * style (the two positions set it). D39: the ball keeps moving from set
 * point into the release (time it waits, at Release). D42: the ball set
 * before the legs start up (at Set point).
 */
export const STANDARD_CHECK_KEYS: readonly string[] = [
  // Load (internal setup)
  "setup.knee_bend",
  "setup.back",
  "setup.ball_close",
  "setup.elbow_lift",
  "setup.hips_over_knees",
  // Rise (load)
  "load.knee_bend",
  "load.hips_over_knees",
  "load.back",
  "load.hand_height",
  "load.ball_close",
  "load.elbow_lift",
  // Set point (arrival)
  "arrival.knee_bend",
  "arrival.leg_drive",
  "arrival.hand_height",
  "arrival.hand_forward",
  "arrival.hold",
  "arrival.elbow_lift",
  "arrival.back",
  "arrival.hips_over_knees",
  "arrival.ball_early",
  // Release (setPoint)
  "setPoint.leg_drive",
  "setPoint.back",
  "setPoint.hips_over_knees",
  "setPoint.hand_height",
  "setPoint.hand_forward",
  "setPoint.elbow_lift",
  "setPoint.ball_wait",
  // Finish (release)
  "release.knee_bend",
  "release.hand_reach",
  "release.hand_forward",
  "release.elbow_lift",
  "release.hand_height",
  "release.back",
];

export type CheckKind = "standard" | "style";

export const checkKind = (key: string): CheckKind =>
  STANDARD_CHECK_KEYS.includes(key) ? "standard" : "style";
