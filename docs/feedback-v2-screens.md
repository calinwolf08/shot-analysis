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

| Screen and state                 | Mock artboard            | Screenshot                  | Status |
| -------------------------------- | ------------------------ | --------------------------- | ------ |
| Post-shot card, in-zone shot     | Spoken feedback examples | `phase3/card-in-zone`       | todo   |
| Post-shot card, sequencing issue | Spoken feedback examples | `phase3/card-sequencing`    | todo   |
| Post-shot card, fault            | Spoken feedback examples | `phase3/card-fault`         | todo   |
| Post-shot card, view rejected    | none (plan: camera view) | `phase3/card-view-rejected` | todo   |

## Phase 4: shot review

| Screen and state                       | Mock artboard                    | Screenshot                     | Status |
| -------------------------------------- | -------------------------------- | ------------------------------ | ------ |
| Sequencing tab, Dip chip               | Shot review · Sequencing tab     | `phase4/seq-dip`               | todo   |
| Sequencing tab, Rise chip              | Shot review · Sequencing tab     | `phase4/seq-rise`              | todo   |
| Sequencing tab, Set point chip         | Shot review · Sequencing tab     | `phase4/seq-set-point`         | todo   |
| Sequencing tab, Release chip           | Shot review · Sequencing tab     | `phase4/seq-release`           | todo   |
| Sequencing tab, out-of-sequence shot   | Shot review · Sequencing tab     | `phase4/seq-out-of-sequence`   | todo   |
| Form tab at Setup                      | Shot review · Form tab (Release) | `phase4/form-setup`            | todo   |
| Form tab at Load                       | Shot review · Form tab (Release) | `phase4/form-load`             | todo   |
| Form tab at Rise                       | Shot review · Form tab (Release) | `phase4/form-rise`             | todo   |
| Form tab at Set point                  | Shot review · Form tab (Release) | `phase4/form-set-point`        | todo   |
| Form tab at Release, with the arc hint | Shot review · Form tab (Release) | `phase4/form-release-arc-hint` | todo   |
| Form tab, Load with a fault            | Form tab · Load with a fault     | `phase4/form-load-fault`       | todo   |
| Style (i) info open                    | Shot review · Sequencing tab     | `phase4/style-info`            | todo   |

## Phase 5: feedback focus sheet

| Screen and state                           | Mock artboard             | Screenshot                   | Status |
| ------------------------------------------ | ------------------------- | ---------------------------- | ------ |
| Lead with Auto                             | Focus · Sequencing checks | `phase5/lead-auto`           | todo   |
| Sequencing tab, Focus areas                | Focus · Sequencing checks | `phase5/seq-focus-areas`     | todo   |
| Sequencing tab, Pick checks                | Focus · Sequencing checks | `phase5/seq-pick-checks`     | todo   |
| Form tab, Focus areas                      | Focus · Form areas        | `phase5/form-focus-areas`    | todo   |
| Form tab, Pick checks (with Faults switch) | Focus · Form areas        | `phase5/form-pick-checks`    | todo   |
| Edited preset shows Custom                 | Focus · Form areas        | `phase5/custom`              | todo   |
| Practice screen with the sheet open        | Focus · Sequencing checks | `phase5/practice-sheet-open` | todo   |

## Phase 6: progress

| Screen and state | Mock artboard | Screenshot             | Status |
| ---------------- | ------------- | ---------------------- | ------ |
| Today            | Progress      | `phase6/range-today`   | todo   |
| 7 days           | Progress      | `phase6/range-7d`      | todo   |
| Last 20          | Progress      | `phase6/range-last-20` | todo   |
| All time         | Progress      | `phase6/range-all`     | todo   |
| Empty range      | Progress      | `phase6/empty`         | todo   |
| One style only   | Progress      | `phase6/one-style`     | todo   |

## Phase 7: final

All rows above re-taken from the user journey spec and the real-pose run, then
turned into `toHaveScreenshot` baselines.

## Differences

None recorded yet.
