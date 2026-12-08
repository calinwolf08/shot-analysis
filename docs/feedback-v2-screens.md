# Feedback v2: screenshot review checklist

One row per screen and state, from `docs/feedback-v2-plan.md`. Each row pairs
an artboard of the approved mockups (https://claude.ai/artifact/Wji3APkogeKcfcD8i1eVrV)
with the screenshot that the phase's UI spec saves. Screenshots go to
`app/test-results/screens/feedback-v2/<phase>/<name>.png`, at 390×844 CSS
pixels and device scale 1 (the `screen()` helper in
`app/src-tests/e2e/helpers.ts`).

A phase is done when every row for it is **match** or **agreed** (a difference
noted below the table and accepted).

The mockups predate two plan changes. Where they differ from the mock, the
plan wins:

- Only Set point and Release are scored in Sequencing (Dip and Rise are
  shown as style).
- Form shows scored standards with colors, and style checks as plain values.
- **Since the sequencing redesign (open questions D21–D25) the review is one
  Form page with one score:** no Sequencing tab, timeline, chips or style
  chip; sequencing is read as where the legs are at Arrival and Set point and
  the hold, drawn on the body; the Arrival keyframe shows only when it fails.
  The focus sheet has no lead and no Sequencing tab. The Phase 4 and 5 rows
  for those screens are retired; the new rows are marked "new".

Statuses: **todo**, **match**, **agreed** (difference accepted), **fix**
(difference to fix).

## Baseline (Phase 0): today's screens

Taken by `feedback-v2-harness.mobile.spec.ts` for before/after comparison. No
mock: these are the current app.

| Screen                          | Screenshot                         | Status |
| ------------------------------- | ---------------------------------- | ------ |
| Practice, post-shot card        | `baseline/practice-post-shot-card` | taken  |
| Shots list                      | `baseline/shots-list`              | taken  |
| Shot review, default            | `baseline/review-default`          | taken  |
| Shot review at each keyframe    | `baseline/review-<keyframe>` (5)   | taken  |
| Feedback sheet, Focus areas tab | `baseline/feedback-sheet-focus`    | taken  |
| Feedback sheet, Pick checks tab | `baseline/feedback-sheet-pick`     | taken  |
| Insights, 7 days                | `baseline/insights-7-days`         | taken  |
| Insights, today                 | `baseline/insights-today`          | taken  |

## Phase 3: practice post-shot card

| Screen and state              | Mock artboard            | Screenshot                        | Status                                  |
| ----------------------------- | ------------------------ | --------------------------------- | --------------------------------------- |
| Post-shot card, in-zone shot  | Spoken feedback examples | `phase3/practice-card-in-zone`    | taken                                   |
| Post-shot card, timing issue  | Spoken feedback examples | `phase3/practice-card-sequencing` | taken (late release, legs at set point) |
| Post-shot card, fault         | Spoken feedback examples | `phase3/practice-card-fault`      | taken                                   |
| Post-shot card, form issue    | Spoken feedback examples | `phase3/practice-card-form`       | taken                                   |
| Post-shot card, view rejected | none (plan: camera view) | `phase3/practice-move-camera`     | taken                                   |

## Phase 4: shot review

| Screen and state                       | Mock artboard                    | Screenshot                        | Status                    |
| -------------------------------------- | -------------------------------- | --------------------------------- | ------------------------- |
| Sequencing tab, Dip chip               | Shot review · Sequencing tab     | `phase4/seq-dip`                  | retired: one page (D22)   |
| Sequencing tab, Rise chip              | Shot review · Sequencing tab     | `phase4/seq-rise`                 | retired: one page (D22)   |
| Sequencing tab, Set point chip         | Shot review · Sequencing tab     | `phase4/seq-set-point`            | retired: one page (D22)   |
| Sequencing tab, Release chip           | Shot review · Sequencing tab     | `phase4/seq-release`              | retired: one page (D22)   |
| Sequencing tab, out-of-sequence shot   | Shot review · Sequencing tab     | `phase4/seq-out-of-sequence`      | retired: one page (D22)   |
| Form tab at Setup                      | Shot review · Form tab (Release) | `phase4/form-setup`               | taken                     |
| Form tab at Load                       | Shot review · Form tab (Release) | `phase4/form-load`                | taken                     |
| Form tab at Rise                       | Shot review · Form tab (Release) | `phase4/form-rise`                | taken                     |
| Form tab at Set point                  | Shot review · Form tab (Release) | `phase4/form-set-point`           | taken                     |
| Form tab at Release, with the arc hint | Shot review · Form tab (Release) | `phase4/form-release-arc-hint`    | retired: arc hidden (D17) |
| Form tab, Load with a fault            | Form tab · Load with a fault     | `phase4/form-load-fault`          | taken                     |
| Legs at set point (late release), band | none (redesign)                  | `phase4/timing-legs-at-set-point` | new                       |
| Arrival keyframe (hold fails)          | none (redesign)                  | `phase4/timing-arrival`           | new                       |
| Hips still going down at Arrival       | none (redesign)                  | `phase4/timing-still-going-down`  | new                       |
| Style (i) info open                    | Shot review · Sequencing tab     | `phase4/style-info`               | retired: one page (D22)   |

Taken by `app/src-tests/e2e/feedback-v2-review.mobile.spec.ts` (fixtures:
`seq-release-late` for the Sequencing tab, `fault-shoulder-shrug` for Load with
a fault and the other keyframes, `form-release-low` for the arc hint, the real
clip `20190103_180930` with the fake camera for Form at Load and Release and
the style info). Each panel screenshot is scrolled to the panel; the stage and
tabs are above it. Checked against the mock's Sequencing, Form (Release) and
Form · Load with a fault artboards: same order (header, tabs with scores,
stage with badge and play, scrubber with keyframe ticks, style chip, panel,
legend).

## Phase 5: feedback focus sheet

| Screen and state                            | Mock artboard             | Screenshot                   | Status                         |
| ------------------------------------------- | ------------------------- | ---------------------------- | ------------------------------ |
| Lead with Auto                              | Focus · Sequencing checks | `phase5/lead-auto`           | retired: no lead or tabs (D22) |
| Sequencing tab, Focus areas                 | Focus · Sequencing checks | `phase5/seq-focus-areas`     | retired: no lead or tabs (D22) |
| Sequencing tab, Pick checks                 | Focus · Sequencing checks | `phase5/seq-pick-checks`     | retired: no lead or tabs (D22) |
| Form tab, Focus areas                       | Focus · Form areas        | `phase5/form-focus-areas`    | retired: no lead or tabs (D22) |
| Form tab, Pick checks (with Faults switch)  | Focus · Form areas        | `phase5/form-pick-checks`    | retired: no lead or tabs (D22) |
| Focus areas (with Timing and Faults switch) | Focus · Form areas        | `phase5/focus-areas`         | new                            |
| Pick checks                                 | Focus · Form areas        | `phase5/pick-checks`         | new                            |
| Edited preset shows Custom                  | Focus · Form areas        | `phase5/custom`              | taken                          |
| Practice screen with the sheet open         | Focus · Sequencing checks | `phase5/practice-sheet-open` | taken                          |

Taken by `app/src-tests/e2e/feedback-v2-focus.mobile.spec.ts`, from the
practice screen (the sheet is the same component in review). Checked against
the mock's Focus · Sequencing checks and Focus · Form areas artboards: Lead
with, the Sequencing | Form tabs, Focus areas | Pick checks, the Faults
switch, the note on scores. Differences: Dip and Rise are listed as Style
rows without a toggle (plan: 2 scored checks); "Custom" sits above the
presets so it's visible without scrolling.

## Phase 6: progress

| Screen and state | Mock artboard | Screenshot               | Status                      |
| ---------------- | ------------- | ------------------------ | --------------------------- |
| Today            | Progress      | `phase6/range-today`     | taken                       |
| 7 days           | Progress      | `phase6/range-7d`        | taken                       |
| Last 20          | Progress      | `phase6/range-last-20`   | taken                       |
| All time         | Progress      | `phase6/range-all`       | taken                       |
| Empty range      | Progress      | `phase6/empty`           | taken                       |
| One style only   | Progress      | `phase6/one-style`       | retired: style hidden (D22) |
| All time, lists  | Progress      | `phase6/range-all-lists` | taken                       |

Taken by `app/src-tests/e2e/feedback-v2-progress.mobile.spec.ts` (6 shots:
2 `seq-release-late` and 1 `style-two-motion-bottom` 8 days ago, 1
`fault-shoulder-shrug` 2 days ago, 2 `seq-base` today). Checked against the
mock's Progress artboard: title, range chips, shot count line, the two
average cards with change, trend chart with legend, Least consistent,
Most improved, Recurring faults, Style mix. Differences: the change note
says what it compares ("since Nov 26", "second half vs first"); the
fault rows have no "mostly late in sessions" line (no session data).

## Phase 7: final

| Screen and state                    | Mock artboard | Screenshot                            | Status   |
| ----------------------------------- | ------------- | ------------------------------------- | -------- |
| Card with area tags                 | Main          | `phase7/practice-card-tags`           | baseline |
| Card, fault                         | Main          | (baseline only)                       | baseline |
| Card, focus Form → Release          | Main          | `phase7/practice-focused`             | baseline |
| Today's shots drawer                | Main          | `phase7/practice-today-drawer`        | baseline |
| Shots list (scores + first line)    | —             | `phase7/shots-list`                   | baseline |
| Review of each journey shot         | Focus, Form   | `phase7/review-1` … `review-4`        | taken    |
| Review: out of sequence detail      | Focus         | (baseline only)                       | baseline |
| Review: Load fault row              | FormLoad      | (baseline only)                       | baseline |
| Review: Load depth on its own frame | FormLoad      | `phase4/form-load-depth-own-frame`    | taken    |
| Progress, each range                | Progress      | `phase7/progress-<range>`             | baseline |
| Real shot: card, drawer, list       | Main          | `phase7-real/practice-card`, …        | taken    |
| Real shot: review, every chip / kf  | Focus, Form   | `phase7-real/review-seq-*`, `-form-*` | taken    |

Taken by `app/src-tests/e2e/feedback-v2-journey.mobile.spec.ts` (the user
journey: in zone, `seq-release-late`, `fault-shoulder-shrug`,
`style-two-motion-bottom`, then `fault-lean-back` with focus Form → Release)
and `app/src-tests/e2e/manual/real-pose-review.spec.ts` (the user's side-on
clip through real MediaPipe; `LIVE_VIDEO=`). Checked by eye against the mock.

**Baselines** (`toHaveScreenshot`, in
`app/src-tests/e2e/__screenshots__/feedback-v2-journey.mobile.spec.ts/`):
element shots, so the skeleton and the clock stay out of them: the post-shot
card (sequencing, fault, focused), today's drawer, the Shots list (times
masked), the out-of-sequence detail card, the Load fault row, each range's
average cards, and the Least consistent, Recurring faults and Style mix
cards (the trend is left out: its labels are clock times). Stable over three
runs. Update after a reviewed UI change:
`npx playwright test feedback-v2-journey --project=mobile-fakecam --update-snapshots`.

## Differences

- Phase 7: the post-shot card tags each item with its area (Sequencing, Fault,
  Form) as a small CSS label after the text, so the item's text stays the
  spoken sentence. "Full breakdown" is replaced by "Review shot" (the shot's
  review); today's drawer rows open the review too.
