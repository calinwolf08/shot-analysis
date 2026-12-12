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
- **Score:** 0 inside the band, +1 per ramp step outside (shown as In zone,
  Close, Far off).

## Form standards

Keyframe names are the player-facing ones since D33 (internal id in
brackets): Load (setup, the ball starts dropping), Rise (load, the ball starts
rising), Set point (arrival, the ball reaches set point), Release (setPoint,
the push starts), Finish (release, the arm is extended).

| Standard                               | Target                                   | Ramp                             | Reference values                          | Why                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | ---------------------------------------- | -------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Load · Knee bend                       | 125–170° (ideal 140–168°)                | 8°                               | pros 128–179° (20th–80th 140–168°)        | Too bent or too straight as the ball starts dropping. D34 added the 170° ceiling (legs not loaded): flags Ben Simmons (4), Redick #1/#2, Robinson #2, Klay #2.                                                                                                                                                                                                                    |
| Load · Back posture                    | −5 to 25° forward (ideal 8–20°)          | 3°                               | pros −8 to 23° (20th–80th 11–18°)         | Straight to slightly forward (D34; was style). Only Ben Simmons #2 and #4 lean back.                                                                                                                                                                                                                                                                                              |
| Rise · Knee bend                       | 90–165° (ideal 120–159°)                 | 8°                               | pros 83–174° (20th–80th 120–159°)         | Too deep a dip (below 90°: Robinson #1, Lillard #2, fault clip 5), or too straight as the ball starts rising (D34, above 165°: the ball going up before the legs load; Ben Simmons (4), Curry clip-2 #13).                                                                                                                                                                        |
| Rise · Hips over knees                 | −1.00 to −0.20 thigh                     | 0.08                             | −0.93 to −0.25                            | No reference shot shows the fault. The plan's −0.85 to −0.35 failed Robinson #1's fine deep sit (−0.93) and Klay (−0.30, −0.25). Edges set just outside the good range. D34: not measured while the knees are straighter than 150° (the hips sit over the knees whatever the posture).                                                                                            |
| Set point · Knee bend                  | ≥ 100°                                   | 8°                               | pros 106–174° (10th–90th 111–168°)        | Legs late to drive when the ball reaches set point. Flags clip 1 #2 (90°), clip 2 (98–99°), clip 7 #4 (98°).                                                                                                                                                                                                                                                                      |
| Set point · Legs driving               | −5 to 90 % up                            | 5                                | pros −2 to 57, youth 58–87                | Where the legs are (0 = the shot's dip bottom, 100 = straight) when the ball reaches set point (D21). Below −5: the hips are still going down (set at the bottom; fault clip 1 reads −29). Always shown since D33. D35: below −10 (hips still dropping) is red.                                                                                                                   |
| Set point · Hands at head              | −0.45 to +0.5 torso (wrist vs nose)      | 0.10                             | pros −0.41 to +0.30                       | Moved from the release start (D33). Buddy Hield's one-motion set is below the chin, Wembanyama's above the head; every fault rep −0.09 to 0.16.                                                                                                                                                                                                                                   |
| Set point · No wait                    | 0–38 % of Rise → Finish                  | 4 %                              | pros 0–37 (Edwards #2), Ben Simmons 42/44 | How long the ball waits at set point (reaches set point → release starts). D33: measured against Rise → Finish, not the dip bottom → arm extended span, which could be 12 frames and moved a shot's score by 20 between 20 and 30 fps. Release-late reps (clip 8) 39.5–45 %, clip 2 38–41 %.                                                                                      |
| Set point · Elbow bent                 | ≤ 100°                                   | 8°                               | pros 33–100° (Edwards #2 139°)            | Moved from the release start (D33). A straighter arm at set point is a push.                                                                                                                                                                                                                                                                                                      |
| Release · Release before legs straight | −5 to 97 % up                            | 0.5                              | pros up to 96 (Robinson 92–96)            | Where the legs are when the release starts: 97+ is legs already straight (a late release). Fault clips 2, 3, 8 and 9 read 95–100.                                                                                                                                                                                                                                                 |
| Finish · Knee bend                     | ≥ 140°                                   | 8°                               | pros 145–180°                             | Too bent with the arm extended: the shot finished before the legs. Passes every pro (Wembanyama #13: 145°).                                                                                                                                                                                                                                                                       |
| Finish · Arm extension                 | ≥ 140°                                   | 8°                               | 145–170°                                  | The shots at 145–150° (Lillard #3, Buddy #2 and #4, Klay #2) show a fully extended arm: an arm angled toward the camera reads short in 2D. 140° fails an arm that stops short (~120–130°).                                                                                                                                                                                        |
| Finish · Hands                         | ≥ 0.30 + 0.10 × set point hands          | 0.05                             | 0.33–0.67                                 | **Hidden** (D17): not scored, spoken or shown.                                                                                                                                                                                                                                                                                                                                    |
| Finish · No lean back                  | ≥ −5°                                    | 3°                               | −3° to +13°                               | Unchanged. Every reference shot is upright or leans slightly into the shot.                                                                                                                                                                                                                                                                                                       |
| D35 position standards                 | pros' range (no Ben Simmons) widened 10% | 8° / 0.1 torso / 0.08 thigh / 3° | see `coach-targets.json`                  | Load: hand height 0.04–1.29, ball close 0.21–1.27, elbow 15–180°, hips over knees −0.69–0.07. Rise: back 4–34°, hand height −0.11–1.37, ball close 0.51–1.06, elbow 78–180°. Set point: back −10–26°, hips over knees −0.85–0. Release: back −11–18°, hips over knees −0.63 to −0.02, hand height −0.63–0.4, elbow 23–140°. Ideal bands = pros' 20th–80th (app `score.ts` IDEAL). |

Removed as standards in D34: Release · Knee bend (the legs-driving check covers it; not measured there any more).

Removed as standards in D33: Load depth (style now; the knee floor at Rise
replaces it) and Ball path (hidden since D31; the chest keyframe is gone).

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
