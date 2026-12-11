# Metric tuning page (`/tune`)

A page in the local validator for trying metric windows before they go in the
app. It scores every validation shot with the app's own scoring code, so the
numbers match the app exactly until you change something.

## Run it

```bash
npm run validate
```

Then open <http://localhost:3000/tune>. `npm run validate` builds the bundles
(`npm run build:browser`) and starts `server.ts`.

## What's on it

**Shots.** Every shot in `reference-data/metric-cache.json`: the band pros,
the comparison pros, the youth clip and your fault clips (approved shots
only).

- Each shot shows its pose. The clip's video shows too when the clip folder
  has one (videos are local only, so they're not in git); **Attach video**
  adds one for this tab.
- Pick a keyframe, or click a metric row, to see the app's overlay: each
  check's dot coloured by its 0–10, and where the joint should be with the
  tuned windows (boxes, bands, wedges, the ghost leg).
- The table lists each scored item: value, zone, 0–10 (tuned and app) and
  points, and the faults. The cards show Overall, Sequencing and Form, tuned
  and app.

**Windows.** Every scored standard, grouped into Sequencing and Form:

- _scored_ on or off;
- the zone (min, max): 0 on the 0–10 scale inside it;
- the ramp: one 0–10 point per ramp outside the zone;
- the ideal band: 100 points inside it, 80 at the zone edge.

Type a value or drag a zone edge on the strip. The strip shows every shot's
value, coloured by its tuned 0–10: dots are pros (faint dots are comparison
pros), squares are your clips. The app's zone is dashed when you've moved it.

The section also has the fault thresholds (on/off, the passing range) and the
score weights (edge points, points per ramp, failing-fault points, worst-item
weight). The live rankings beside it show each player's rank change from the
app's windows.

**Rankings.** Players by Overall, Sequencing and Form: tuned score, change
from the app, rank and rank change. Each standard has a column with the mean
0–10, and there's a failing-faults count. Click a header to sort.

- The checkboxes choose which groups are ranked (band pros, comparison pros,
  youth, my clips, loaded).
- _Sequencing_ = legs at arrival, the hold, legs at set point.
- _Form_ = every other scored standard plus the failing faults.
- Each is scored like the shot (¾ mean + ¼ worst item by default).
- _Overall_ is the app's shot score.

**Load poses…** Measures any `poses.json` in the page.

- With a `labels.json`, it uses the labeled shots: the approved ones, or all of
  them when none are approved, measured the way the cache measures them.
- Without one, the app's live-practice core finds the shots, the same way it
  does for the fault clips. Shots the app's view check would reject are left
  out.
- A video is optional. Loaded shots are ranked under _Loaded_.

Your edits are kept in the browser (localStorage). **Reset to app** goes back
to the app's windows.

## Exporting

**Export…** shows what changed from the app. You can download the JSON, or
**Save to repo**, which writes `reference-data/tuning/<name>.json`.
**Saved tunings…** loads one back, from the repo or from a file. The export
holds:

- `checks`: per standard `passMin`, `passMax`, `rampSd`, `scored` (the
  `reference-data/coach-targets.json` shape) and `ideal`;
- `faults` and `disabledFaults`;
- `scoring`: `edgePoints`, `perRamp`, `faultPoints`, `worstWeight`;
- `changes`: field by field, app → tuned;
- `rankings`: the tuned rankings when it was exported.

To put an export in the app:

1. Copy `checks` and `faults` into `reference-data/coach-targets.json`. Then
   run `npm run targets:build:pros:keyframes`, which writes
   `app/static/reference/live-targets-keyframes.json`.
2. Copy `ideal` into `IDEAL`, and `scoring` into the constants (`EDGE_POINTS`,
   `PER_RAMP`, `FAULT_POINTS`, `WORST_WEIGHT`), in
   `app/src/lib/features/scoring/feedback/score.ts`.
3. Re-run the reports and tests, and log the decision in
   `docs/feedback-v2-open-questions.md`.

## Keeping it current

The page reads the metric cache. When poses, labels or the measuring code
change, refresh the cache:

```bash
cd app && npx vitest run scoring-sim
```

## Code and tests

| What                                                                             | Where                                                                |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Model (windows → targets → scores → rankings → export)                           | `tools/tune/model.ts`                                                |
| Model tests (the app's settings reproduce every app score; the Klay experiments) | `app/src/lib/features/scoring/feedback/__tests__/tune-model.test.ts` |
| Page                                                                             | `tools/tune/tune.html`, `tools/tune/main.ts`                         |
| Routes                                                                           | `tools/tune/server-routes.ts`                                        |
| Browser smoke test                                                               | `npm run test:tune`                                                  |

To run the smoke test with the preinstalled browser, set `CHROMIUM_PATH`.

`score.ts` takes optional `ScoringParams` for the page. The app always uses
`DEFAULT_SCORING`, so app behaviour is unchanged.
