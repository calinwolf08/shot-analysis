# Shot feedback v2: implementation plan

Splits shot feedback into **Sequencing** (order and timing of movements) and
**Form** (positions at keyframes), each scored out of 100, and redesigns shot
review, the feedback focus sheet, the progress screen and the spoken readback
around them.

**Side-on camera only.** Shots are filmed from the shooting-arm side, at most
35° off side-on. Only measures that hold up across that range are scored, and
coaching targets are set by judgment (checked against screenshots), not copied
from pro data. There is no front or behind view.

Approved mockups (real clip, real pose; zones and scores are placeholders):
https://claude.ai/artifact/Wji3APkogeKcfcD8i1eVrV

## Decisions

### Sequencing checks

Each check measures the time from a **hand event** to its **leg event**. A zone
(coach-set, Phase 2) defines where the hand event should be relative to the
leg event, for a one-motion shot. All shots are graded
against one-motion; the detected style is shown for information only.

| Check (id)                  | Hand event                                                  | Leg event                                                    | Chip      |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ | --------- |
| Dip (`seq.dip`)             | hands start dropping (`ballDropStart`)                      | knees start bending (**new** `kneesStartBending`)            | Dip       |
| Rise (`seq.rise`)           | hands start rising (`ballRiseStart`)                        | knees bottom out (`kneesDeepest`)                            | Rise      |
| Set point (`seq.set_point`) | ball reaches set point (`setPointReached`, = Rise keyframe) | leg drive: knees start extending (`kneesStartStraightening`) | Set point |
| Release (`seq.release`)     | release starts (`setPoint`, elbow starts extending)         | legs straight (`kneesStraight`)                              | Release   |

- **Standard or style:** **Set point** (leg drive starts by the time the ball
  reaches set point) and **Release** (release starts before the legs are
  straight) are **standards**: scored. **Dip** and **Rise** are **style**: shown
  with their zone but not scored, because good shooters differ there.
- **Score per check:** 0 inside the zone, +1 per ramp step outside (the same rule
  and colors as form: **0 green**, **1–3 yellow**, **4+ red**).
- **In / out of sequence:** each check has an ideal order (from its zone: hand
  event before or after the leg event). If the actual order is reversed **and**
  the offset is outside the zone, the check is **out of sequence**: always red.
  A zone that allows either order never reports "out of sequence".
- **Style** (information only): one-motion, two-motion set at bottom (set point
  ≈ knees bottom, release starts as legs extend), two-motion set & hold (release
  starts after legs straight). Classified from the same events.
- **No new position metrics or keyframes** for sequencing.

### Camera view

- **Supported view:** side-on from the shooting-arm side, up to 35° toward the
  front or back. Every scored measure below was checked over that range (21 pro
  shots at 5–36°: `reference-data/camera-angle-experiments.md`; a youth player
  filmed from 9 views: `reference-data/view-tests/20231018_174116/`).
- **View check before scoring:** a shot is scored only if
  - the estimated camera angle is at most 35° (the check allows 37°: the
    estimate's ~2° noise, so the approved pro shots labeled 36° pass), **and**
  - the shooting arm is the near arm: its elbow and wrist are more visible than
    the guide arm's (by at least 0.15) over the 0.75 s before the set point.

  The angle estimate alone can't do this: it can't tell front from back or which
  side the camera is on, and it read straight-behind shots as 34–35°. In the
  multi-angle clip the near-arm rule rejects the behind and guide-side shots and
  the angle limit rejects the front shot.

- **Otherwise** the shot isn't scored, and the player hears and sees "Move the
  camera to your shooting-arm side." It's stored with the reason, so review can
  show it.
- **Out of scope:** the front-view faults (set point side of the face, elbow
  flare, guide elbow, ball across the body, guide hand timing, foot rotation).
  They need a front camera, which the app won't support.

### Form changes

- The five keyframes stay. Each check is a **standard** (scored against a
  coach-set target) or **style** (shown with its value, not scored, no color).
- **Scored standards** (only measures that hold up from 0 to 35° off side-on):

  | Keyframe  | Standard        | Measure                                                                          | Starting target (Phase 2 checks it)                             |
  | --------- | --------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
  | Load      | Load depth      | **new:** hip height above the ankles ÷ its max in the shot (replaces knee angle) | set in Phase 2 from screenshots                                 |
  | Load      | Hips over knees | `hips_over_knees`                                                                | −0.85 to −0.35 thigh                                            |
  | Rise      | Ball path       | `ball_path` (push vs pull)                                                       | ≤ 0.72 torso (already set; Lillard, Klay, Durant, Edwards fail) |
  | Set point | Hands at head   | `hand_height`                                                                    | ≥ −0.10 torso                                                   |
  | Set point | Elbow bent      | `elbow_bend` as a window ("acute enough"), not an exact angle                    | ≤ 100°                                                          |
  | Release   | Arm extension   | `elbow_bend`                                                                     | ≥ 150°                                                          |
  | Release   | Hands           | `hand_height`, window depends on set point height (below)                        | set in Phase 2                                                  |
  | Release   | No lean back    | `back`                                                                           | ≥ −5°                                                           |

- **Style** (shown, not scored): hand height at Setup, Load and Rise; ball close
  (Setup, Load); hold; elbow at Setup, Load and Rise; knee angle at every
  keyframe; back at Setup, Load, Rise and Set point; hips over knees except at
  Load.
- **Removed:** wrist hinge at every keyframe. The pose model doesn't see the
  hand well enough to measure it.
- **Release "Hands" window depends on set point height** (lower set point ⇒ lower
  target), set by judgment (Phase 2) to give a good arc. A grey hint under the row,
  on screen only: "For your set point, release a bit higher for a good arc."
  There is no separate arc or elbow-rise check.
- **Faults** (pass/fail): shoulder shrug (load), elbow hitch (rise → set point),
  head drift (load → release). Lean at release is the "No lean back" standard
  above instead of a fault. Faults are shown only when failing, as a
  row on the keyframe where they happen, with a red mark on that keyframe chip
  and on the scrubber. They count toward the Form score as red (4) when failing.

### Targets: coach-set

- Targets for standards are **set by judgment**, not taken from pro percentiles.
  Pros don't do everything right: for example Lillard and Durant pull the ball,
  and the Ball path target fails them.
- Pro data is used to calibrate measures (units, noise, camera-angle effects)
  and as examples to check targets against.
- Each target is checked against **screenshots** of real shots near its edges
  (Phase 2) and recorded with its reason in `docs/coach-targets.md`.

### Scores (out of 100)

- Per check: `10 − min(distance, 10)`; tab score = mean × 10, one decimal.
- **Sequencing** = mean over its scored standards (Set point, Release). **Form**
  = mean over the scored form standards (8) plus failing faults. Style checks
  never count.
- Tab color: green ≥ 80, yellow 60–80, red < 60.
- Known risk: averaging keeps scores high even with a red item. It's smaller
  now that only 8 form standards count, but revisit after Phase 3 with real
  shots (options: weight by distance; cap the color by the worst item).

### Spoken feedback

- Up to **3 items**. **Auto** fills them in priority order: sequencing, then
  faults, then form; one per check / body part. A chosen focus limits them to
  that area.
- Form: "Hands, at set point, too low by 3."
- Sequencing, in sequence: "Hands dip vs knee bend, early by 3."
- Sequencing, out of sequence (no number): "Hands dip out of sequence, starts after
  knee bend."
- Fault: "Shoulders, at load, shrugged."
- Nothing failing: "All in zone."

### Screens

- **Shot review:** no Overview. Tabs **Sequencing 90.0 | Form 94.4**, colored.
  Opens on the focus tab; with Auto focus, the tab with the worst item (Sequencing
  on ties). Both tabs: clip on top (play, scrub) and a style chip with (i).
  - **Sequencing tab:** a timeline under the clip with rows Legs, Hands and
    Target (green zone bars placed by each leg event). Below it, the chips Dip ·
    Rise · Set point · Release; tapping one moves the clip to its hand event and
    shows its sentence and explanation.
  - **Form tab:** keyframe chips (Setup · Load · Rise · Set point · Release)
    under the clip and scrubber; the selected keyframe's standards (and failing
    faults) with dots and target boxes on the frame, then its style checks as
    plain values (no color, no target).
- **Feedback focus sheet:**
  - **Lead with** Auto / Sequencing / Form.
  - Then tabs **Sequencing | Form**, each with **Focus areas** (presets) and
    **Pick checks** (toggles).
  - Sequencing has 2 scored checks (Dip and Rise are shown as style). Form
    keeps today's presets and per-keyframe toggles over its standards, plus a
    Faults switch.
  - Unchecked checks still count toward scores. No "style to learn".
- **Progress:**
  - Range **Today · 7 days · Last 20 · All time**; everything recalculates.
  - Averages for both scores with the change, and a trend chart (per shot for
    Today and Last 20, per day otherwise).
  - Least consistent, most improved, recurring faults, and style mix
    (information only).

## Validation approach (applies to every phase)

Every phase is validated through the UI, the way a player uses the app, not
only through function or API calls.

1. **Unit tests** for pure logic (library and app), as today.
2. **UI flows (Playwright, mobile project, 390×844):** drive the app with taps,
   drags and real navigation:
   - Onboard.
   - Practice with replayed reps (`?e2e=replay`, and `mobile-fakecam` for the
     camera paths).
   - Read what was **spoken** from the audio log (`__scAudioLog`).
   - Open the shot from the Shots tab.
   - Tap tabs, chips and keyframes, drag the scrubber, press play.
   - Open the focus sheet, toggle checks, then reload and practice again.
   - Assert what the player sees: text, colors (via test ids and computed
     styles), the selected frame (clip time), the opening tab.
   - No API shortcuts for the behavior under test: API or DB hooks are only
     used for setup that the UI can't do quickly (for example back-dating
     shots for Progress ranges).
3. **Real-pose runs (manual specs):** the user's clip via `?liveVideo=` with
   real MediaPipe (`shot-latency.spec.ts`, `full-rate.spec.ts`).
   - Check: readbacks in the new format, keyframes and events on the expected
     frames, latency not regressed (shot start → spoken).
4. **Screenshots of every screen and state:**
   - Saved to `test-results/screens/feedback-v2/<phase>/<screen>.png` at
     390×844 (device scale 1), and reviewed side by side with the approved
     mockup artboard by opening both images.
   - Each phase lists its screens; a phase isn't done until every listed
     screenshot matches the mock's layout, content and states (differences
     noted and either fixed or agreed).
   - After the final phase, the approved screenshots become Playwright visual
     baselines (`toHaveScreenshot`) to catch regressions.
5. **Accessibility:** the existing axe spec (`a11y.spec.ts`) extended to every
   new screen; touch targets ≥ 44 px; keyboard focus order on the sheet.
6. **Gates per phase:** library and app unit tests, svelte-check, eslint, the
   e2e suite and the phase's new UI specs all pass; the screenshots are reviewed;
   then commit and push.

### Test data

- **Sequencing fixtures:** a small generator (`scripts/make-sequencing-fixtures.ts`)
  builds replay pose fixtures from an existing side-on fixture by time-shifting
  the hand landmarks relative to the legs. It gives deterministic shots that are
  in zone, early, late, out of sequence (dip after knee bend; release after legs
  straight), and one of each style. Each fixture's expected checks are stored
  next to it.
- **Fault fixtures:** the same generator adds a shoulder rise during the load,
  an elbow re-bend before release, a head drift, and a lean back at release
  (the No lean back standard).
- **Multi-angle clip:** `reference-data/view-tests/20231018_174116/` (poses
  and labels committed, with each shot's view): accept and reject cases for the
  view check.
- **Real clip:** the user's side-on clip (not committed; `LIVE_VIDEO=`) for the
  real-pose runs.

## Phases

### Phase 0: validation harness

**Status: done.**

- Fixtures: `app/scripts/make-sequencing-fixtures.ts` writes 14 fixtures to
  `app/src-tests/fixtures/poses/generated/` (replay ids `generated/<id>`).
  The arms are re-timed while staying attached to the shoulders, so the hand
  events land where the shift asks and the leg events don't move.
- Helpers: in `app/src-tests/e2e/helpers.ts`.
- Back-dating route: `POST /api/e2e/backdate`, which requires `AUTH_E2E`.
- Smoke spec: `feedback-v2-harness.mobile.spec.ts`.
- Screenshot checklist: `docs/feedback-v2-screens.md`.

- **Helpers:**
  - Extend `src-tests/e2e/helpers.ts`:
    - `practiceShots(page, fixture, n)`: replay reps through the practice loop
      UI;
    - `heard(page)`: spoken lines, from the audio log;
    - `openShot(page, n)`: open a shot from the Shots tab;
    - `screen(page, phase, name)`: screenshot at 390×844.
  - A Progress back-dating hook (e2e build only) to place shots on past days.
- **Fixtures:** the sequencing and fault fixture generator, and the generated
  fixtures.
- **Screenshot review checklist:** `docs/feedback-v2-screens.md`, one row per
  screen and state, mock artboard ↔ screenshot path, status.
- **Validation:** the helpers drive the current app end to end (practice → hear →
  open shot) in a smoke spec; the fixtures replay and produce shots; baseline
  screenshots of today's screens for comparison.

### Phase 1: library: sequencing events, side-on measures and the view check

**Status: done.**

- `kneesStartBending` (`src/metrics/v3/events.ts`): searched back only to the
  knees' last straightest point, so a catch-and-shoot's steps aren't taken
  for it; null when the legs weren't seen before the bend. Knee events also
  treat a wobble at the bottom of the dip (a small recovery, then back to the
  same depth) as one dip: Klay Thompson #4's "legs straight" was 11 frames
  early before this fix.
- `computeShotSequencing` (`src/metrics/sequencing/`): offsets in ms (hand −
  leg), order (before / after / together within 15 ms) and style. Style
  rules: set and hold when the release starts > 100 ms after the legs are
  straight; set at the bottom when the ball reaches set point ≤ 100 ms after
  the knees bottom out and the release starts no earlier than 50 ms before
  the leg drive; otherwise one-motion.
- Catalog: `load.load_depth` (hip height above the ankle ÷ the leg's length,
  hip → knee → ankle, in the same frame; 1 = straight legs) at Load; wrist
  hinge removed (34 → 30 checks); `STANDARD_CHECK_KEYS` / `checkKind`. Load
  depth is unscored until Phase 2 sets its target. The set point elbow window
  (≤ 100°) is a target shape, set in Phase 2.
- `checkSideOnView` (`src/metrics/view/`).
- Schema 7: `computeShotKeyframes` returns `sequencing` and `view` too;
  stored shots are recomputed on read.
- Sheets (in `review-to-confirm/`, reviewed by eye): `knees-start-bending.png`,
  `sequencing-events.png`, `view-check.png`,
  `load-depth-set-point-elbow.png`.
- Results:
  - View check: the multi-angle clip's shots 1, 2 and 8 are accepted, and 3–7
    and 9 rejected (all as wrong side). 19 of 21 approved pro shots are
    accepted. The 2 rejected, Edwards #2 and Durant #4, were filmed from the
    guide side (confirmed on the sheet).
  - Load depth on accepted shots: 0.64 (Duncan Robinson, deep sit) to 0.98
    (Klay Thompson, nearly straight legs at Load).
  - Set point elbow on accepted shots: 33° (Buddy Hield) to 99° (Lillard). All
    pass ≤ 100°.
  - Styles: Buddy Hield's shots mostly read "set at bottom" (the ball is at set
    point as the knees bottom out, and the release starts with the leg drive).
    Information only.
- The keyframe targets file was edited (wrist hinge rows out, Load depth in
  unscored), not rebuilt. A rebuild now uses the 21 approved pro shots instead
  of the 34 it was built from and would change every target. Phase 2 replaces
  the targets anyway.

- **New event:** `kneesStartBending`, the onset of knee flexion (the same sustained
  onset rule as Load), on the even time grid.
- **`computeShotSequencing(frames, opts)`:** the four offsets (ms), each check's
  order, and the style. It's deterministic and stable to dropped frames (same
  tests as keyframes).
- **Side-on measures:**
  - Load depth (hip height ratio at Load).
  - Set point elbow as a window.
  - Remove wrist hinge from the catalog.
  - Each check's kind (standard or style) in the catalog.
- **View check:** `checkSideOnView(frames, shootingHand)` → accepted, or rejected
  with a reason (`angle` or `wrong-side`), from the existing angle estimate plus
  the near-arm visibility rule.
- Stored with the shot analysis (schema bump: keyframes 6 → 7 with sequencing,
  the new measures and the view result; 6 is the Ball path check); existing
  shots are recomputed from their stored pose track on read.
- **Validation:**
  - Unit tests: synthetic sequences for each order and style; dropped-frame and
    sampling-phase stability; determinism.
  - On the user's clip and the target-angle test shots: an event sheet
    (frames at each hand and leg event, as in the keyframe validation), reviewed
    by eye.
  - The sequencing fixtures from Phase 0 yield their expected orders and styles.
  - View check:
    - The multi-angle clip: shots 1, 2 and 8 accepted; 3, 4 and 5 (guide side),
      6 and 7 (behind) and 9 (front) rejected.
    - Every approved pro shot filmed from the shooting side is accepted.
    - A screenshot sheet of every accepted and rejected shot, reviewed by eye.
  - Load depth and the set point window on the pro shots and the side-on
    multi-angle shots, with screenshots of the extremes.

### Phase 2: coach-set targets

**Status: done.** Targets, reasons and validation: `docs/coach-targets.md`.

- Measure: `npm run targets:measure` writes `reference-data/coach-reference.json`.
  It covers 21 approved pro shots, 3 side-on youth shots and 34 test shots,
  measured as the app measures a user's shot, with the view check. 36 pass the
  view check. This replaces the planned `targets:build:sequencing`.
- Targets: `reference-data/coach-targets.json` (form standards, release hands
  window, sequencing zones, fault thresholds). `npm run
targets:build:pros:keyframes` applies them to the app's targets file (style
  checks unscored).
- Changed from the starting targets: set point hands ≥ −0.45 (not −0.10: a
  one-motion release starts below the forehead), release arm ≥ 140° (not 150°),
  hips over knees −1.00 to −0.20. Load depth is read at the deepest knee bend
  (schema 8). Head drift is measured against the shoulders.
- Sheets: `scripts/coach-sheets/` → `review-to-confirm/coach-*.png`.
- Open questions 13–16 are for the user (`docs/feedback-v2-open-questions.md`).

- **Measure first:** `npm run targets:build:sequencing` computes the four
  sequencing offsets on all approved pro shots (the 25° limit on gaps that
  involve set point or release, as today). The keyframe build gives the form
  standards' values. These are reference values, not targets.
- **Set each standard's target by judgment:** the form table's starting
  targets, a zone for the Set point and Release sequencing checks, the release
  hands window as a function of set point height (a slope and intercept), and
  the fault thresholds. Stored as overrides (pass range and ramp), which survive
  rebuilds. Style checks keep their computed bands for display only.
- **Check every target with screenshots:**
  - For each standard, a sheet of every approved pro shot, the side-on test
    shots and the side-on multi-angle shots, sorted by value, with the target's
    edges marked. The frames nearest each edge are shown large, with the
    measure drawn on the frame (as the review overlay does).
  - Pass if, by eye, shots inside the target look right for the coaching point
    and shots outside show the fault. Otherwise move the edge and re-check.
  - Known answers the targets must give: Lillard and Durant fail Ball path. Klay
    and Lillard sit just outside it.
  - Each target, its reason and its sheet are recorded in
    `docs/coach-targets.md`. Sheets go in `review-to-confirm/` for the user to
    spot-check.
- **Validation:**
  - Unit tests on the build: overrides survive, and style checks have no score.
  - The user's clip and the fixtures land in the expected bands.

### Phase 3: app scoring, faults and the readback

**Status: done** (decisions D7–D9, open questions 17–20).

- Scoring: `app/src/lib/features/scoring/feedback/` (`score.ts`: Sequencing
  and Form /100, release hands window and arc hint, faults; `readback.ts`;
  `focus.ts`: the `feedbackFocus` setting, read from `feedbackChecks` until
  the Phase 5 sheet). Faults are stored with the keyframes (schema 9).
- Practice loop: the view check rejects a shot before it's scored or stored;
  the readback and the post-shot card use the new items, colors and scores.
- Validation: unit tests (scores, out of sequence, faults, wording, focus,
  migration); `feedback-v2-readback.mobile.spec.ts` practices every fixture and
  checks the spoken line word for word, the card's items and colors, and the
  scores; screenshots in `test-results/screens/feedback-v2/phase3/`. Through
  the practice loop the base fixture reads just outside Ball path (open
  question 17). The user's clip: side-on shots 1 and 8 "All in zone.", the other
  views "Move the camera to your shooting-arm side.". Latency (real MediaPipe, a side-on shot of the
  user's clip, 5 shots, same machine): "shot captured" to the readback, median
  2070 ms vs 2050 ms at the end of Phase 2 (noise; the full-rate re-check is
  about 2 s of it); analysis and scoring 25–55 ms per shot in both. Every
  readback: "All in zone."

- **Scoring module:**
  - Sequencing scorecard (per check distance, in or out of sequence).
  - Release hands with the set-point-based window and hint.
  - Scores /100 with color bands.
- **Fault detectors** (library, pass/fail): shoulder shrug, elbow hitch and head
  drift, each with its coach-set threshold from Phase 2.
- **View check in the loop:** a rejected shot isn't scored; the readback is
  "Move the camera to your shooting-arm side." and the live card says the same.
- **Readback composer:** worst 3 by focus priority; the phrases above.
- **Feedback setting:** `lead` (auto / sequencing / form) plus per-area enabled
  checks; migration from today's `feedbackChecks` setting.
- **Validation:**
  - Unit tests for scores, out-of-sequence rules, fault detectors (fixtures),
    readback order and wording, and the migration.
  - **UI:** practice each fixture through the replay practice loop and assert
    the spoken lines exactly (for example the dip-after-knee-bend fixture says
    "Hands dip out of sequence, starts after knee bend."), the color of each item
    on the live card, and that a shot with nothing failing says "All in zone."
  - **Real pose:** the user's clip readbacks in the new format; the latency
    benchmark shows no regression.
  - **Screenshots:** the practice screen's post-shot card, for an in-zone shot,
    a sequencing issue, and a fault.

### Phase 4: shot review screens

**Status: done** (decision D10, open questions 12 and 21).

- Review model: `app/src/lib/features/scoring/feedback/review.ts` (pure: the
  opening tab, keyframe and chip; sequencing chips and their sentences; the
  timeline; Form rows with faults first and the arc hint; keyframe marks).
- Screen: `ShotReviewScreen.svelte` rebuilt as Sequencing and Form tabs with
  their /100 scores. The callout, chooser, speaker and overall score are gone;
  the Focus pill opens today's feedback sheet until Phase 5. `KeyframeScoreCard` is
  no longer on the review; practice's "Full breakdown" sheet still uses it
  (Phase 7).
- New fixture `generated/form-release-low` (both arms rotated 20° down about
  the shoulders from set point to release): the arc hint's case.
- Validation: `feedback-v2-review.mobile.spec.ts` (opening tab by focus; chips
  move the scrubber in event order and the sentence is the spoken item; fault
  row, red chip mark and scrubber tick; arc hint; play; keyboard; axe);
  `review.spec.ts` rewritten for the Form tab (keyframes, dots, rows, the
  focus remembered and opening on Form). Screenshots in
  `test-results/screens/feedback-v2/phase4/` (`docs/feedback-v2-screens.md`).

- **Rebuild `ShotReviewScreen`** as two tabs with their scores:
  - Shared header, clip, scrubber and style chip.
  - Sequencing tab: timeline rows, chips, detail card.
  - Form tab: keyframe chips, checks, fault rows, arc hint.
  - Opening tab by focus.
  - `KeyframeScoreCard` and any Overview pieces removed.
- **Validation (UI flows):**
  - From the Shots tab, open a shot that is worst in sequencing: it opens on
    Sequencing; with Form focus it opens on Form.
  - Tap each sequencing chip: the clip's time moves to that hand event (the
    video's `currentTime` and the highlighted markers); the sentence matches the
    readback.
  - Drag the scrubber and press play: the frame and playhead move; keyframe
    chips follow.
  - Form: tap each keyframe; the dots and checks change. On a fault fixture, the
    fault row appears on its keyframe, with the red chip mark and scrubber tick.
  - Tab scores match the scores spoken and stored; the colors follow the bands.
  - Axe passes; everything is keyboard reachable.
- **Screenshots** (compare to the mock):
  - Sequencing tab with each chip selected;
  - an out-of-sequence shot;
  - Form tab at each keyframe;
  - Load with a fault;
  - Release with the arc hint;
  - the style (i) info open.

### Phase 5: feedback focus sheet

**Status: done** (decision D11).

- Sheet: `app/src/lib/features/scoring/feedback/FocusSheet.svelte` (the old
  `FeedbackSheet` is gone), opened from review's Focus pill and practice's.
  Presets and toggles: `focus.ts` (`SEQUENCING_PRESETS`, `FORM_PRESETS` =
  today's presets over the 8 standards, `activeFocusPreset`, `toggleCheck`).
- The focus drives the readback, the post-shot card, the review's opening tab,
  keyframe and chip, and dims out-of-focus chips and rows in review. Scores
  ignore it.
- Validation: unit tests (`focus-sheet.test.ts`: presets, Custom, Form →
  Release readback and opening keyframe, an unchecked check, faults off, back
  to Auto); `feedback-v2-focus.mobile.spec.ts` (every flow below, from
  practice and review, with reloads); `feedback.spec.ts`,
  `user-settings.spec.ts` and `review.spec.ts` updated. Screenshots in
  `test-results/screens/feedback-v2/phase5/`.

- **Rebuild `FeedbackSheet`:**
  - Lead with; Sequencing | Form tabs; Focus areas and Pick checks in each;
    Faults switch.
  - Opened from review and from practice.
- **Validation (UI flows):**
  - Choose Form → Release: the next practiced shot speaks only release items,
    and review opens on Form at Release.
  - Uncheck a sequencing check: it's no longer spoken or highlighted, but the
    Sequencing score is unchanged.
  - Pick checks toggles survive a reload and are the same in practice and
    review.
  - Switching presets shows "Custom" when edited.
  - Back to Auto restores the priority order.
- **Screenshots:** the sheet in every tab, sub-tab and state shown in the mock,
  and the practice screen with the sheet open.

### Phase 6: progress screen

**Status: done** (decision D12; open question 19 half done).

- Aggregations: `app/src/lib/features/scoring/feedback/progress.ts` (pure:
  ranges, averages and change, trend per shot or per day with its text
  description, least consistent, most improved, recurring faults, style mix).
- Data: each shot's v2 score is computed from its stored keyframes (schema 9:
  checks, sequencing, faults, style), backfilled for older shots on read and
  saved; nothing new is stored.
- Screen: the Progress tab (route `/insights`, renamed from Insights) rebuilt
  to the mock; the old Insights aggregation (`features/insights`) is gone.
- Validation: unit tests (`progress.test.ts`); `feedback-v2-progress.mobile.spec.ts`
  seeds shots across days with the back-dating hook and checks every range's
  count, averages (against each shot's review scores), trend points, chart
  description, lists and style mix, the empty state, and axe. Screenshots in
  `test-results/screens/feedback-v2/phase6/`.

- **Data:** per-shot Sequencing and Form scores, check results, faults and style
  stored with the shot (and backfilled for old shots on read). Aggregations by
  range: averages and change, trend (per shot or per day), consistency (share in
  zone), most improved, fault rates, style mix.
- **UI:** range filter, average cards, trend chart, lists, style mix.
- **Validation (UI flows):**
  - Seed shots across days with the back-dating hook, then tap each range: the
    numbers, list contents and trend points recalculate. Asserted against the
    seeded data.
  - An empty range shows the empty state.
  - The chart has an accessible description.
- **Screenshots:** each range, the empty state, and a player with one style only.

### Phase 7: live practice and cleanup

**Status: done** (decisions D13, D14; open questions 12 and 19 closed).

- Live practice: the post-shot card tags each item with its area; the footer
  shows today's Sequencing / Form averages; today's drawer rows show both
  scores and the first readback line and open the shot's review; "Review
  shot" replaces "Full breakdown". The store keeps each shot's scores and
  readback items (`ShotEntry`), with no old overall.
- Shots list: Sequencing and Form badges and the first readback line in the
  focus (`shotNote`).
- Removed: the old 0–10 overall scorecard (`scoreShotKeyframes`, display,
  severity, headline and spoken-readback helpers), `KeyframeScoreCard`, the
  feedback-filter loaders and presets' labels (`filter.ts` keeps only what
  the focus migration and the Form presets need), the store's filter. The
  live pipeline (device and server) returns the v2 score; the debug replay
  page shows it. Read path: `scoreStoredShot(s)` returns the v2 score.
- Review: tapping Load depth or Ball path shows the frame they were measured
  on (D13).
- Validation: `feedback-v2-journey.mobile.spec.ts`, the user journey (onboard;
  in zone, `seq-release-late`, `fault-shoulder-shrug`,
  `style-two-motion-bottom`, each readback heard word for word; card tags,
  today's drawer and averages; the Shots list; each shot reviewed: opening
  tab, every keyframe, the scrubber, every chip; focus Form → Release and
  `fault-lean-back` heard as only its release item; "Review shot"; Progress,
  every range). Its approved screens are `toHaveScreenshot` baselines
  (`docs/feedback-v2-screens.md`). The two-motion fixture reads "All in
  zone." (style is information only).
- Real pose (the user's side-on clip, real MediaPipe, same machine): 5 shots,
  every readback "All in zone."; "shot captured" to the readback median
  2067 ms (Phase 3: 2070 ms); analysis and scoring 34–41 ms per shot. Review
  screens from the real shot in `test-results/screens/feedback-v2/phase7-real/`
  (`manual/real-pose-review.spec.ts`).

- **Live practice:** the post-shot card uses the new items, colors and
  sequencing or form badges; the Focus button opens the new sheet.
- **Remove:** the old filter presets and wording, the Overview remnants, unused
  scoring code. Update help text.
- **Final validation:** one long **user journey spec**:
  1. Onboard.
  2. Practice 4 fixture shots (in zone, sequencing issue, fault, two-motion),
     hearing each readback.
  3. Open the Shots tab, review each shot (default tab, chips, keyframes,
     scrubber).
  4. Change focus and practice again, hearing the focused readback.
  5. Open Progress and step through the ranges.

  Then:
  - The full screenshot set is reviewed against the mock, and the
    approved screenshots become `toHaveScreenshot` baselines.
  - Real-pose runs on the user's clip: readbacks, review screens screenshotted
    from the real shot, latency.

## Open risks

Tracked in `docs/feedback-v2-open-questions.md` (open questions, who decides,
and the decisions made).
