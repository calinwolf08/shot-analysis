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

| Standard                                 | Target                              | Ramp | Reference values                                | Why                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ----------------------------------- | ---- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Load · Load depth                        | ≥ 0.66 (hip height ÷ leg); was 0.66–0.88 | 0.03 | pros 0.64–0.97, youth 0.74–0.81, test 0.64–0.86 | Read at the deepest knee bend. **No upper limit since D31**: a shallow, quick dip (Curry 0.93–0.97, Klay 0.92–0.96) is a style, not a fault (docs/movement-analysis.md, Step 4). Below 0.66 is too deep (coach call, D16): the too-deep fault clip reads 0.630 and 0.582, and Lillard #2 (0.635) and Robinson #1 (0.642) are flagged too — pros have flaws as well.                                                                                             |
| Load · Hips over knees                   | −1.00 to −0.20 thigh                | 0.08 | −0.93 to −0.25                                  | No reference shot shows the fault. The plan's −0.85 to −0.35 failed Robinson #1's fine deep sit (−0.93) and Klay (−0.30, −0.25), whose straight legs Load depth already flags. Edges set just outside the good range.                                                                                                                                    |
| Rise · Ball path                         | ≤ 0.72 torso — **hidden since D31** | 0.04 | youth 0.04–0.36, pros 0.53–0.86                 | **Hidden (not scored, spoken or shown) since D31**: the pull-on-rise fault reps (0.77, 0.84) fall inside good pros (Klay 0.83–0.84, Durant 0.86, Luka 0.83–0.86), so the measure can't tell them apart. Before: Lillard (0.73–0.75), JJ #2 (0.74) and Klay (0.83–0.84) visibly push the ball away from the body. In the pro build Durant (7.4) and Lillard (1.6) fail.                                                                                                                                                                                        |
| Set point · Hands                        | −0.45 to +0.5 torso (wrist vs nose) | 0.10 | −0.41 to +0.26                                  | The set point keyframe is where the elbow starts to extend. In a one-motion shot that's while the ball still rises past the chin (Buddy, the youth player), so the plan's ≥ −0.10 would fail the shot everyone is graded against. −0.45 fails a release that starts from the chest (about −0.8). Upper limit +0.5 (user): above the highest pro (+0.26). |
| Set point · Elbow bent                   | ≤ 100°                              | 8°   | 33–99°                                          | Unchanged. A straighter arm at set point is a push.                                                                                                                                                                                                                                                                                                      |
| Release · Arm extension                  | ≥ 140°                              | 8°   | 145–170°                                        | The shots at 145–150° (Lillard #3, Buddy #2 and #4, Klay #2) show a fully extended arm: an arm angled toward the camera reads short in 2D. 140° fails an arm that stops short (~120–130°).                                                                                                                                                               |
| Release · Hands                          | ≥ 0.30 + 0.10 × set point hands     | 0.05 | 0.33–0.67                                       | Every reference release looks good. Release height barely follows set point height (r = 0.15 over 32 shots), so the slope is small. Set point hands clamped to −0.45…0.30, so the minimum is 0.255–0.33. Stored as `releaseHands`; Phase 3 scores with it (until then the band uses 0.30). **Hidden for now** (D17): not scored, spoken or shown.        |
| Release · No lean back                   | ≥ −5°                               | 3°   | −3° to +13°                                     | Unchanged. Every reference shot is upright or leans slightly into the shot.                                                                                                                                                                                                                                                                              |
| Arrival · Legs driving                   | −5 to 90 % up                       | 5    | pros −2 to 57, youth 58–87                      | Where the legs are (0 = the shot's dip bottom, 100 = straight) when the ball arrives at set point (D21). Below −5: the hips are still going down (set at the bottom; fault clip 1 reads −29). The Arrival keyframe and this check show only when they or the hold fail (D23). Youth: open #28.                                                           |
| Set point · No wait                      | 0–47 % of the shot                  | 4 %  | pros 0–47 (Edwards 47, Lillard 38/43)           | How long the ball waits at set point (arrival → release starts), as a % of the shot (the hips' lowest → arm extended). Fault clip 1 holds 98/58 %, clips 2–3 52–55 %, clip 4 45–48 % (open #30).                                                                                                                                                         |
| Set point · Release before legs straight | −5 to 97 % up                       | 0.5  | pros up to 96 (Robinson 92–96)                  | Where the legs are when the release starts: 97+ is legs already straight (a late release). Fault clips 2 and 3 read 99–100.                                                                                                                                                                                                                              |

One-sided targets are stored with a bound no real value reaches (for
example Ball path −3 to 0.72).

## Checked by eye

- **Poses checked against the video** (Buddy #5, re-run in MediaPipe's IMAGE
  mode, landmarks drawn on the exact frames): the wrist sits on the hand
  through the rise. Low set point readings for Buddy and the youth player are
  real: the elbow starts extending before the ball reaches the forehead.
- **Pose failures left out** (open questions 13, 14): JJ Redick #1's release
  and Damian Lillard #3's set point arm.

## Sequencing zones (information only)

The hand vs leg offsets (`seq.*`, % of the shot) are still measured and
stored, but nothing is scored, spoken or shown from them since the redesign
(D21, D22): sequencing is read as the three positions above (legs at arrival,
legs at set point, the hold). The zones stay in `coach-targets.json`
(`sequencing`) for reports.

## Fault thresholds

A fault fails outside its pass range (`faultFails`); failing faults count as
red in the Form score (Phase 3). Stored in `coach-targets.json` (`faults`).

| Fault          | Fails when               | Reference values | Fixture | Why                                                                                                                                                                                                                                                                                                                        |
| -------------- | ------------------------ | ---------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shoulder shrug | > 0.11 torso             | −0.05 to +0.08   | 0.15    | The head-to-shoulders gap shrinking from Setup to Load. Lillard #4 shrugs the most of the reference shots (0.08).                                                                                                                                                                                                          |
| Elbow hitch    | > 25°                    | 0–21°            | 40°     | The largest re-bend of the elbow on the way to set point. Most reference shots read under 12°; Klay #4's 21° is a blurry, low-resolution clip.                                                                                                                                                                             |
| Head drift     | < −0.32 or > +0.08 torso | −0.20 to 0.00    | +0.16   | Head vs shoulders, Load → Release. Measured against the shoulders, not the hips or the ground: against the hips every shot reads the head moving back 0.1–0.56 (the hips come forward as the body un-hinges), and against the ground a panning camera moves it (Robinson). A whole-body lean is the No lean back standard. |

Sheets: `review-to-confirm/coach-fault-*.png`.

## Validation

Every accepted reference shot scored against the shipped targets (the release
hands minimum from its set point height):

- **In zone on everything:** all 8 Buddy Hield shots, the 3 Duncan Robinson
  shots, JJ Redick #1 and #4, the 3 side-on youth shots (the multi-angle clip)
  and 10 of the 14 side-on test shots.
- **Lillard** fails Ball path on all three shots (0.73–0.75, 1 point). **Klay** fails Ball path (0.83–0.84,
  3 points) and Load depth (0.92–0.96, 2–3 points). **JJ #2** fails Ball path
  (0.74, 1 point).
- **Test shots:** 20181219_173607 #4 pushes the ball out (Ball path 0.88, 5
  points); chris-5 #1 is just over (0.75); 20200606_111929 #2 and #3 lean back at
  release (−9.6°, −9.9°, 2 points). These have no video, so they weren't checked
  by eye (open question 16).
- **Fixtures** land where they were built to (tests): the base shot is in zone
  with no fault (besides its deep load, open #24); release late, set point
  late and set and hold have the legs straight at set point; set at the
  bottom has the hips still going down at arrival and a long hold; set point
  early is now in zone (a short hold, legs low); each fault fixture trips its
  fault and only that one.
- **Timing checks** (D21): every pro and youth shot passes all three; the
  per-player values are in `docs/player-metrics-report.md`.
