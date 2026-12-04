/**
 * The supported camera view (docs/feedback-v2-plan.md, Camera view):
 * side-on from the shooting-arm side, up to 35° toward the front or back
 * (`MAX_VIEW_ANGLE` adds the estimate's ~2° noise: approved pro shots
 * labeled 36° pass). Every scored measure was checked over that range; outside it a
 * shot isn't scored and the player is asked to move the camera.
 *
 * Two tests:
 * - angle: the body-width estimate (`estimateCameraAngle`). It can't tell
 *   front from back, so on its own it passes a camera behind the player.
 * - side: the shooting arm must be the near arm, i.e. its elbow and wrist
 *   more visible than the guide arm's by `NEAR_ARM_MARGIN`. This rejects
 *   the guide side and, since the body hides the shooting wrist there,
 *   views from behind.
 */
import { estimateCameraAngle } from "../v3/camera-angle";
import { frameTimesSeconds, type SignalFrame } from "../v3/signals";

export const MAX_VIEW_ANGLE = 37;
/**
 * Seconds before the set point that the view is judged over: the dip and
 * rise, when the shooter is squared up (earlier they're often still turning
 * into the shot). Matches the windows the pro camera angles were labeled on.
 */
export const VIEW_WINDOW_S = 0.75;
/** Shooting-arm minus guide-arm visibility (mean of elbow and wrist). */
export const NEAR_ARM_MARGIN = 0.15;

const ARM = {
  left: { elbow: 13, wrist: 15 },
  right: { elbow: 14, wrist: 16 },
} as const;

export type ViewRejection = "angle" | "wrong-side";

export interface SideOnView {
  readonly accepted: boolean;
  /** Why not (null when accepted). `wrong-side` wins when both fail. */
  readonly reason: ViewRejection | null;
  /** Degrees off side-on (null: no frame had shoulders and hips). */
  readonly angle: number | null;
  /** Mean elbow + wrist visibility of each arm over the frames. */
  readonly shootingArm: number;
  readonly guideArm: number;
}

export interface SideOnViewOptions {
  readonly aspect: number;
  readonly shootingHand: "left" | "right";
}

/**
 * The frames from `VIEW_WINDOW_S` before the set point to the set point
 * (source frame, fractional), by timestamp; all frames if it's unknown.
 */
export function viewWindow(
  frames: readonly SignalFrame[],
  setPointFrame: number | null,
): SignalFrame[] {
  if (setPointFrame === null || frames.length === 0) return [...frames];
  const t = frameTimesSeconds(frames);
  let k = 0;
  for (let i = 1; i < frames.length; i++) {
    if (
      Math.abs(frames[i]!.frameIndex - setPointFrame) <
      Math.abs(frames[k]!.frameIndex - setPointFrame)
    )
      k = i;
  }
  const end = t[k]!;
  const out = frames.filter(
    (_, i) => t[i]! <= end && t[i]! >= end - VIEW_WINDOW_S,
  );
  return out.length > 0 ? out : [...frames];
}

/**
 * Pass the shot's frames, best `viewWindow` (the shooter is squared up
 * then). With no measurable frame the shot is accepted: the view
 * can't be judged, and the shot's own checks report what they couldn't
 * measure.
 */
export function checkSideOnView(
  frames: readonly SignalFrame[],
  opts: SideOnViewOptions,
): SideOnView {
  const shoot = ARM[opts.shootingHand];
  const guide = ARM[opts.shootingHand === "right" ? "left" : "right"];
  let s = 0;
  let g = 0;
  let n = 0;
  for (const f of frames) {
    const L = f.landmarks;
    if (!L || L.length < 17) continue;
    s +=
      ((L[shoot.elbow]?.visibility ?? 0) + (L[shoot.wrist]?.visibility ?? 0)) /
      2;
    g +=
      ((L[guide.elbow]?.visibility ?? 0) + (L[guide.wrist]?.visibility ?? 0)) /
      2;
    n++;
  }
  const shootingArm = n ? s / n : 0;
  const guideArm = n ? g / n : 0;
  const angle =
    estimateCameraAngle(frames, { aspect: opts.aspect })?.angle ?? null;
  const reason: ViewRejection | null =
    n > 0 && shootingArm - guideArm < NEAR_ARM_MARGIN
      ? "wrong-side"
      : angle !== null && angle > MAX_VIEW_ANGLE
        ? "angle"
        : null;
  return { accepted: reason === null, reason, angle, shootingArm, guideArm };
}
