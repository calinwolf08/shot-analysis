# Coach-set targets

The scored standards of feedback v2 (`docs/feedback-v2-plan.md`, Phase 2).
Each target is set by judgment and checked against a screenshot sheet of the
reference shots. Pro values calibrate the measures; pros aren't assumed to be
right (Lillard and Durant pull the ball and fail Ball path).

- **Source of truth:** `reference-data/coach-targets.json` (band, ramp, reason,
  sheet). `npm run targets:build:pros:keyframes` applies it as overrides to
  `app/static/reference/live-targets-keyframes.json`. Every other check is
  style: shown with the pro band, never scored.
- **Reference shots:** `npm run targets:measure` writes
  `reference-data/coach-reference.json`. It holds the approved pro shots, the
  side-on youth shots (1, 2, 8 of the multi-angle clip) and the side-on test
  shots, each measured as the app measures a user's shot, with the view check.
  Only shots that pass the view check are used. Values a reviewer flagged, or
  that the pose gets wrong (screenshots, open questions 13–14), are left out.
- **Sheets:** `python3 scripts/coach-sheets/sheet.py scripts/coach-sheets/specs/<name>.json review-to-confirm/coach-<name>.png`
  (the youth video comes from `VIDEO_YOUTH`). Shots with video, sorted by
  value, at the frame the check is read at. Green = inside the target, red =
  outside, blue bar = a target edge.
- **Score:** 0 inside the band, +1 per ramp step outside (0 green, 1–3 yellow,
  4+ red).

## Form standards

| Standard                | Target                          | Ramp | Reference values                                | Why                                                                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------- | ---- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Load · Load depth       | 0.62–0.88 (hip height ÷ leg)    | 0.03 | pros 0.64–0.96, youth 0.74–0.81, test 0.64–0.86 | Read at the deepest knee bend. Klay's 0.92–0.96 is a visibly shallow dip; everyone else bends to 0.64–0.87. Below 0.62 is deeper than any reference shot.                                                                                                                                        |
| Load · Hips over knees  | −1.00 to −0.20 thigh            | 0.08 | −0.93 to −0.25                                  | No reference shot shows the fault. The plan's −0.85 to −0.35 failed Robinson #1's fine deep sit (−0.93) and Klay (−0.30, −0.25), whose straight legs Load depth already flags. Edges set just outside the good range.                                                                            |
| Rise · Ball path        | ≤ 0.72 torso                    | 0.04 | youth 0.04–0.36, pros 0.53–0.84                 | Unchanged. Lillard (0.73–0.75), JJ #2 (0.74) and Klay (0.83–0.84) visibly push the ball away from the body. In the pro build Durant (7.4) and Lillard (1.6) fail.                                                                                                                                |
| Set point · Hands       | ≥ −0.45 torso (wrist vs nose)   | 0.10 | −0.41 to +0.26                                  | The set point keyframe is where the elbow starts to extend. In a one-motion shot that's while the ball still rises past the chin (Buddy, the youth player), so the plan's ≥ −0.10 would fail the shot everyone is graded against. −0.45 fails a release that starts from the chest (about −0.8). |
| Set point · Elbow bent  | ≤ 100°                          | 8°   | 33–99°                                          | Unchanged. A straighter arm at set point is a push.                                                                                                                                                                                                                                              |
| Release · Arm extension | ≥ 140°                          | 8°   | 145–170°                                        | The shots at 145–150° (Lillard #3, Buddy #2 and #4, Klay #2) show a fully extended arm: an arm angled toward the camera reads short in 2D. 140° fails an arm that stops short (~120–130°).                                                                                                       |
| Release · Hands         | ≥ 0.30 + 0.10 × set point hands | 0.05 | 0.33–0.67                                       | Every reference release looks good. Release height barely follows set point height (r = 0.15 over 32 shots), so the slope is small. Set point hands clamped to −0.45…0.30, so the minimum is 0.255–0.33. Stored as `releaseHands`; Phase 3 scores with it (until then the band uses 0.30).       |
| Release · No lean back  | ≥ −5°                           | 3°   | −3° to +13°                                     | Unchanged. Every reference shot is upright or leans slightly into the shot.                                                                                                                                                                                                                      |

One-sided targets are stored with a bound no real value reaches (for
example Ball path −3 to 0.72).

## Checked by eye

- **Poses checked against the video** (Buddy #5, re-run in MediaPipe's IMAGE
  mode, landmarks drawn on the exact frames): the wrist sits on the hand
  through the rise. Low set point readings for Buddy and the youth player are
  real: the elbow starts extending before the ball reaches the forehead.
- **Pose failures left out** (open questions 13, 14): JJ Redick #1's release
  and Damian Lillard #3's set point arm.

## Sequencing zones and fault thresholds

See the sections added below as they're set (Phase 2, tasks 19–20).
