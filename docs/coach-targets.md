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

**D36:** the zone drawn on the body is exactly where a check scores 0: for
the body positions and angles, the pros' 10th–90th percentile (Ben Simmons
left out). Each ramp outside adds 1 (just outside = 1, up to 10); 1–3 is
yellow, 4+ red, and the number shows in the joint's circle. An item's points:
100 in the zone, −10 per point (no ideal bands). The timing checks (legs
driving at Set point and Release, no wait at set point) keep their tuned
limits; release hands stay hidden.

**D37:** every zone is a box of where the joint should be. The elbow angle
is style; the elbow's position (height and how far in front of the
shoulder) is scored at every position instead. The hands add how far in
front of the head (Set point, Release) or shoulder (Finish), and at Finish
their height vs the shoulder. Release hand height uses the pros' middle half
(25th–75th) so its box is smaller.

**D38:** the elbow is the upper arm's angle (0° hanging down, 90° pointing
forward, 180° straight up), so a long or short upper arm doesn't move its
zone; the box is drawn at the player's own upper arm length. The hand checks
are in the player's own arm lengths (shoulder → elbow → wrist). Hand height
at Load is style (it depends on where the ball starts: a catch at the chest
or a hold at the hips). Hips over knees is measured whatever the knee bend:
straight legs can still lean at the ankles.

**D39:** the ball keeps moving. The legs should carry the ball through set
point into the push; a ball that stops (or crawls) there has to be restarted
by the arms. Measured as the time the wrist (the ball's stand-in) rises
slower than 5 torso lengths a second between the ball reaching set point
and the release starting. Shown at Release as a wait bar beside the hand:
its length is the Set point → Release time, red where the ball is slow,
green where it moves. "No wait at set point" (D33) only catches a long
stop as a share of the rise, and rarely fires (Ben Simmons only); this one
catches a short or crawling stop.

**D42:** the wait is judged by where the legs are. A still ball while the
legs are down (set too early, Luka Doncic) is "Legs drive the ball" at Set
point, drawn as a red down arrow beside the hip ("legs still down"). A
still ball once the legs rise counts half and once they are straight in
full (Westbrook's and Ben Simmons's push from the top), with the first 35 ms
free; drawn at Release as one bar from Set point to Release, titled "Ball
still for X s", yellow for legs rising and red for legs straight. Both are
Timing items.

**D43:** the range pros are chosen, and each gets one vote. The ranges come
from nine pros (Stephen Curry, Klay Thompson, Kevin Durant, Sam Hauser,
Devin Booker, Luke Kennard, Buddy Hield, Duncan Robinson, Steve Nash: every
player.json without `"bands": false`); the rest are comparison players.
Each shot weighs 1 / that pro's shot count, so Curry's 17 clips count the
same as Durant's one. Same percentiles as before (10th–90th; 25th–75th for
Release hand height). `python3 scripts/pro-ranges.py` recomputes them from
the metric cache, then `npm run targets:build:pros:keyframes`. Deeper legs
are allowed (Rise knee bend from 88°, Set point from 100°); the trunk at Set
point and Release, and the elbow at Rise and Release, are tighter.

| Standard                                   | 0 zone               | 1 point per | Why                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | -------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Load · Back posture                        | 8 to 18° forward     | 3           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 3 outside adds 1. D43: was 11 to 20.                                                                                                                                                                                                                                                                  |
| Load · Ball close to body                  | 0.49 to 1.12 arm     | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.6 to 1.11.                                                                                                                                                                                                 |
| Load · Elbow height (upper-arm angle)      | 1 to 66°             | 8           | D38: the upper arm's angle (0° down, 90° forward, 180° up), so arm length doesn't matter. The 0 zone = the range pros' 10th–90th percentile, one vote per pro (8 pros, 48 shots); each 8 outside adds 1. D43: was -2 to 50.                                                                                                                                                                             |
| Load · Hips over knees                     | -0.49 to -0.05 thigh | 0.08        | D38: measured whatever the knee bend (straight legs can still lean at the ankles). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.08 outside adds 1. D43: was -0.49 to 0.02.                                                                                                                                                                            |
| Load · Knee bend                           | 128 to 175°          | 8           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 136 to 169.                                                                                                                                                                                                                                                                |
| Rise · Back posture                        | 11 to 26° forward    | 3           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 3 outside adds 1. D43: was 13 to 28.                                                                                                                                                                                                                                                                  |
| Rise · Ball close to body                  | 0.67 to 0.88 arm     | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.68 to 1.0.                                                                                                                                                                                                 |
| Rise · Elbow height (upper-arm angle)      | -12 to -1°           | 8           | D38: the upper arm's angle (0° down, 90° forward, 180° up), so arm length doesn't matter. The 0 zone = the range pros' 10th–90th percentile, one vote per pro (8 pros, 48 shots); each 8 outside adds 1. D43: was -12 to 13.                                                                                                                                                                            |
| Rise · Hand height                         | 0.04 to 0.39 arm     | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.14 to 0.41.                                                                                                                                                                                                |
| Rise · Hips over knees                     | -0.85 to -0.27 thigh | 0.08        | D38: measured whatever the knee bend (straight legs can still lean at the ankles). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.08 outside adds 1. D43: was -0.62 to -0.26.                                                                                                                                                                           |
| Rise · Knee bend                           | 88 to 158°           | 8           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 105 to 160.                                                                                                                                                                                                                                                                |
| Set point · Back posture                   | -2 to 11° forward    | 3           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 3 outside adds 1. D43: was -2 to 16.                                                                                                                                                                                                                                                                  |
| Set point · Elbow height (upper-arm angle) | 60 to 93°            | 8           | D38: the upper arm's angle (0° down, 90° forward, 180° up), so arm length doesn't matter. The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 55 to 105.                                                                                                                                                                            |
| Set point · Hand forward                   | 0.33 to 0.67 arm     | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.3 to 0.53.                                                                                                                                                                                                 |
| Set point · Hand height                    | -0.18 to 0.16 arm    | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was -0.24 to 0.21.                                                                                                                                                                                               |
| Set point · Hips over knees                | -0.64 to -0.21 thigh | 0.08        | D38: measured whatever the knee bend (straight legs can still lean at the ankles). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.08 outside adds 1. D43: was -0.59 to -0.1.                                                                                                                                                                            |
| Set point · Knee bend                      | 100 to 158°          | 8           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 111 to 168.                                                                                                                                                                                                                                                                |
| Set point · Legs driving                   | -5 to 90 % up        | 1.5         | Where the legs are (0 = the dip bottom, 100 = straight) when the ball reaches set point. Below −5 the hips are still going down; each 1.5 below adds 1 (D36), so −10 reads 4 (red) and Luka Doncic's −5 to −6 reads 1. Above 90 the legs are already straight. Pros −2 to 57, youth 58–87.                                                                                                              |
| Set point · Legs drive the ball            | 0 to 50 ms           | 15 ms       | D42: the still time before set point is left while the legs are still down (under 15 % up): the arms arrive with nothing under them. Luka Doncic 108–183 ms (red), Booker 17–58, Lillard 58–67, Klay and Curry 0.                                                                                                                                                                                       |
| Set point · No wait at set point           | 0 to 38 %            | 4           | How long the ball waits at set point (D33): from the ball reaching set point to the release starting, as a % of Rise → Finish (internal load → release; the old dip-bottom ruler was as short as 12 frames and moved shot scores by 20 points between 20 and 30 fps). Pros 0–37% (Anthony Edwards #2) except Ben Simmons (42%, 44%); the release-late fault reps (clip-8) read 39.5–45%, clip-2 38–41%. |
| Release · Back posture                     | -2 to 4° forward     | 3           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 3 outside adds 1. D43: was -3 to 11.                                                                                                                                                                                                                                                                  |
| Release · Elbow height (upper-arm angle)   | 69 to 107°           | 8           | D38: the upper arm's angle (0° down, 90° forward, 180° up), so arm length doesn't matter. The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 55 to 119.                                                                                                                                                                            |
| Release · Hand forward                     | 0.25 to 0.48 arm     | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.17 to 0.46.                                                                                                                                                                                                |
| Release · Hand height                      | -0.04 to 0.21 arm    | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 25th–75th percentile, one vote per pro (9 pros, 49 shots), the middle half, so the Release hand box is smaller; each 0.1 outside adds 1. D43: was -0.06 to 0.23.                                                                                                                                          |
| Release · Hips over knees                  | -0.39 to -0.12 thigh | 0.08        | D38: measured whatever the knee bend (straight legs can still lean at the ankles). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.08 outside adds 1. D43: was -0.41 to -0.07.                                                                                                                                                                           |
| Release · Legs driving                     | -5 to 97 % up        | 0.5         | Where the legs are when the release starts (0 = hips at their lowest, 100 = highest). Pros -2 to 96 (Robinson 92-96: release as the legs finish). Every release-late fault rep (reference-data/fault-clips/clip-2, clip-3) reads 99-100: the legs are already straight. A thin margin, so the ramp is steep (0.5): 99 is a 4 (red).                                                                     |
| Release · Ball keeps moving                | 0 to 10 ms           | 20 ms       | D42: the still time between set point and the release starting, split by the legs: while they rise (15–90 % up) it counts half, once straight (90 %+) in full; the first 35 ms are free (a turnaround). Pros: Curry, Hield, Redick, Durant, Edwards 0; Klay ~10 (score 1); Robinson, Westbrook 3–4; Ben Simmons 58–171 ms straight. Was 0 to 25 ms of any wait (D39).                                   |
| Finish · Back posture                      | -7 to 4° forward     | 3           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 3 outside adds 1. D43: was -6 to 5.                                                                                                                                                                                                                                                                   |
| Finish · Elbow height (upper-arm angle)    | 125 to 143°          | 8           | D38: the upper arm's angle (0° down, 90° forward, 180° up), so arm length doesn't matter. The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 8 outside adds 1. D43: was 125 to 144.                                                                                                                                                                           |
| Finish · Hand forward                      | 0.48 to 0.7 arm      | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.43 to 0.69.                                                                                                                                                                                                |
| Finish · Hand height (vs shoulder)         | 0.76 to 0.9 arm      | 0.1         | D38: in the player's own arm lengths (shoulder → elbow → wrist). The 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots); each 0.1 outside adds 1. D43: was 0.73 to 0.96.                                                                                                                                                                                                |
| Finish · Knee bend                         | 153 to 180°          | 8           | D36: the 0 zone = the range pros' 10th–90th percentile, one vote per pro (9 pros, 49 shots), no upper limit (straighter is fine); each 8 outside adds 1. D43: was 150 to 180.                                                                                                                                                                                                                           |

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
