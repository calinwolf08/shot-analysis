# Movement feature screen: are there better metrics in the pose data?

Offline analysis. Nothing here changes the app.

- Data: every cached validation shot, 77 in all: 58 approved pro shots from 12
  pros, 3 youth shots, and 16 reps from my 7 fault clips.
- Workbook: `docs/movement-features.xlsx`.
- Scripts: `scripts/analysis/movement_*.py`.

## Short answer

- **No new metric clearly beats what the app already measures.**
  - Most of the speed, timing and coordination features turn out to be
    other views of checks we already score. Many correlate 0.6–0.9 with
    load depth, set point leg drive, the hold or hand height.
  - None of the 92 features follows the ratings more than chance would
    produce.
- **One candidate is worth keeping: the legs-to-arm delay.** This is the
  time from the knee's peak straightening speed to the elbow's.
  - It separates the two "arm late" fault clips from every pro but one.
  - It is measured from speeds, not keyframes, so it is an independent
    check on the set point leg-drive check.
- **A few features carry information the app doesn't use**, and are
  reliable enough to look at again with more data:
  - hip opening speed;
  - trunk range of motion;
  - wrist snap speed;
  - how far behind the shoulder the wrist goes;
  - the arm-raise timing pattern (PCA component 3).
- **The pose data mostly tells players apart, not good form from bad.**
  - Each pro has a tight, repeatable signature: their shots cluster
    together on every plot.
  - Positions are very player-specific (ICC 0.7–0.9).
  - Peak timings at 30 fps are mostly noise (ICC ~0.2).

## Step 1: feature table and reliability

**Features.** 92 per shot, in these families:

- `pos`: joint angles and wrist position at Load, Rise, Set point and
  Release.
- `speed` and `time`: the peak speed of 9 movements (knee, hip, ankle, hip
  rise, shoulder, elbow, wrist up, wrist forward, wrist snap) and when it
  happens.
- `lag` and `lagms`: the gaps between those peaks.
- `chain.order_tau`: whether the peaks run hip → knee → shoulder → elbow →
  wrist.
- `ratio`: leg vs arm speed and range.
- `rom`: ranges of motion.
- `coord`: knee–elbow coordination.
- `path`: wrist path shape relative to the shoulder.
- `smooth`: smoothness.
- `dip`: hip drop into Load.

The Screen sheet defines every feature.

**Measurement conventions.**

- Time is a % of the shot: 0 % is the app's Load keyframe, 100 % its
  Release.
- Lengths are in torso lengths.
- x points the way the player faces.
- Signals are smoothed with a Savitzky–Golay filter (5 frames, order 2).

**Reliability.** I scored each feature with ICC: the share of its spread that
is between players rather than shot to shot. I computed it over the pros and
youth with 2+ shots.

| Family | Features | Median ICC | ICC ≥ 0.7 |
|---|---|---|---|
| Positions at keyframes | 28 | 0.72 | 17 |
| Ranges of motion | 6 | 0.79 | 5 |
| Coordination | 6 | 0.71 | 3 |
| Ratios | 3 | 0.68 | 1 |
| Wrist path | 8 | 0.61 | 2 |
| Peak speeds | 9 | 0.60 | 2 |
| Peak gaps in ms | 9 | 0.54 | 2 |
| Peak gaps in % of shot | 9 | 0.41 | 0 |
| Peak timing in % of shot | 9 | 0.20 | 0 |

At 30 fps a pro's Load → Release is only 9–22 frames (300–720 ms). The
moment a speed peaks lands within ±1 frame (±33 ms), so single peak times are
mostly noise. Gaps between peaks are somewhat better. Shapes are better
still: coordination, ranges, and the whole-curve components below.

**Camera angle.** 17 features change with camera angle within a player
(|t| ≥ 2). Most are hip-angle and wrist-forward features, plus the trunk lean
at set point. These need the same angle limits the app's checks use.

**Overlap with the app.** I compared each new feature with the app's 10
scored checks over all 77 shots.

| New feature | Already measured by | ρ |
|---|---|---|
| Knee range of motion | Load depth | −0.92 |
| Knee/elbow range ratio | Load depth | −0.91 |
| Wrist path straightness | Hold | −0.74 |
| Knee/elbow speed ratio | Load depth | −0.71 |
| Legs-to-arm delay | Set point leg drive | +0.61 |
| Shot duration | Hold | +0.67 |

So Ben Simmons' "barely any legs" (knee speed 62–98°/s) is mostly his shallow
load, which Load depth already catches.

**Reliable features that don't overlap** (ICC ≥ 0.6, |ρ| < 0.5 with every
app check):

| Feature | ICC | Max overlap with an app check |
|---|---|---|
| Hip opening speed | 0.76 | 0.37 |
| Trunk range of motion | 0.88 | 0.46 |
| Ankle range of motion | 0.69 | 0.43 |
| Wrist snap speed | 0.60 | 0.30 |
| Wrist least in front of the shoulder | 0.78 | 0.49 |

Trunk lean at set point also overlaps almost nothing (0.04 with hips over
knees), with ICC 0.70.

## Step 2: coordination and the main ways shots differ

### When each joint does its work

![Speed profiles](images/movement-speed-profiles.png)

Each joint's speed is plotted against % of shot.

- **Band pros:** the knee peaks at about 55 %, the hips at 45–50 %, and the
  elbow at about 85–90 %. The legs finish their work as the arm starts its
  own.
- **The elbow folds first.** Every group shows a negative elbow speed early,
  as the elbow bends while the ball comes up. The fold is deepest for Ben
  Simmons, and nearly absent in my clips, which were shot without a ball.
- **Youth:** the hips open early (peak at about 15 %) and the arm rises late
  (peak at about 80 %).
- **"Release starts late" fault clip:** the legs peak early (about 40 %) and
  the arm still waits until about 90 %, leaving a long gap.

### Knee vs elbow

![Knee vs elbow angle](images/movement-knee-elbow.png)

Plotting knee angle against elbow angle from Load to Release shows two
styles:

- **"L" shape**: the legs straighten while the elbow holds, then the elbow
  straightens with the legs already straight. Curry, Lillard, Robinson,
  Klay, Westbrook and Ben shoot this way.
- **Diagonal**: legs and arm move together. Wembanyama, Hield and Redick
  shoot this way.

Both are pro styles. The "legs done before the arm" feature (how far the
knee has straightened when the elbow is half way) is 0.96–0.98 for Curry and
Westbrook. That is the same as the "release late" clip (0.99), so the shape
alone isn't a fault. **What separates the fault is the time gap, not the
order.**

### PCA: the main ways shots differ

![PCA modes](images/movement-pca-modes.png)

I resampled seven signals over −10 % to 110 % of the shot: knee, hip, lean,
shoulder, elbow, and wrist forward and up. The PCA was fitted on the pros and
youth.

| Component | Share of variation | What it is | ICC | ρ with rating |
|---|---|---|---|---|
| PC1 | 34 % | Deep, forward-leaning dip with the ball out front, vs upright and shallow with the ball tucked | 0.88 | −0.28 |
| PC2 | 20 % | Overall lean (forward vs back), with how far the elbow folds | 0.89 | 0.04 |
| PC3 | 13 % | Arm timing: the ball raised early and held, vs raised late in one motion | 0.94 | −0.55 (p 0.06; −0.39 without Ben) |
| PC4 | 11 % | Mixed | 0.62 | 0.00 |
| PC5 | 5.5 % | Mixed | 0.75 | 0.43 |

![PCA scatter](images/movement-pca-scatter.png)

**Every player forms a tight cluster.** Clustering the pro shots finds
players, not styles: every player's shots land in one cluster. My clips sit
in the middle of the pros. Only the "too deep load" clip stands apart, at the
deep end of PC1, which load depth already catches.

**PC3 is the most interesting component.** It is the most player-specific
(ICC 0.94), it leans toward the ratings, and the app has nothing like it.

- At one end are "raise early, hold" shooters: Ben 9.6, Redick and Lillard
  4.9, Luka 4.6.
- At the other end are "one smooth lift" shooters: Youth −11.4, Hield −3.7,
  Klay −3.1, Curry −2.6.
- My pull-on-rise clip scores 4.0–4.8.

The set point hold check measures part of this, but not the shape of the
lift.

## Step 3: candidates against the fault clips and the ratings

### Fault clips

For each fault clip I looked for features where both reps sit far from my
other clips (robust z), and from the pros. My other clips are the right
baseline: all my reps were shot without a ball and are slower than any pro.
Load → Release takes 620–1180 ms for my reps against 300–720 ms for the pros,
so most features differ from the pros for every clip.

**Legs-to-arm delay** (knee peak → elbow peak, ms):

| Shots | Delay |
|---|---|
| Pros + youth | median 108 ms; all ≤ 237 ms except Ben Simmons #1 at 322 ms |
| Clip 2, "Release starts late after legs extend" | 376, 455 ms |
| Clip 3, "Hands flip on rise" | 303, 565 ms |
| My other clips | 125–223 ms (one rep −105) |

A limit near 280 ms would flag both reps of clips 2 and 3 and nothing else
except Ben #1. The app already fails all four through set point leg drive,
and Ben #1 too, so the two agree.

Measured as a % of the shot instead of ms, the delay overlaps the pros: clip
2 is at 48 %, Curry reaches 42 % and Ben 55 %. The ms version may separate
partly because my reps are slow, so it needs testing on reps shot with a
ball.

Its ICC is only 0.38, so it is a noisy pass/fail check, not a fine-grained
score. It would also catch "arm late" if keyframe detection misses the set
point.

**Other clips:**

- **Set point reached early (clip 1):**
  - Trunk lean at set point is 12–14°, against a pro median of 3°. But pros
    reach 19° (Redick), so it doesn't separate.
  - Elbow at set point is 93°, inside the pro range and the current window.
  - The hold check already catches this clip.
- **Pull on rise (clip 4):**
  - Knee and elbow barely move together (correlation 0.37–0.42, against a
    pro median of 0.69).
  - The pros run down to −0.04, so this overlaps; ball path already catches
    the clip.
- **Too deep load (clip 5):**
  - Hip angle at Rise is 83–85° and trunk lean at Rise 29–31°, both beyond
    almost every pro.
  - This is the same thing load depth and hips over knees measure.
- **High and low arc (clips 6, 7):**
  - Only small shifts in wrist height at set point and at release.
  - Nothing reliable. Arc needs the ball, or the release direction at 60+
    fps.

### Ratings

I took player means for the 12 rated pros: good = 2 (band pros and Curry),
OK = 1 (Luka, Wembanyama, Westbrook), bad = 0 (Ben).

| Feature | ρ | Permutation p |
|---|---|---|
| Wrist least in front of the shoulder (`path.min_forward`) | +0.69 | 0.017 |
| Load → Release duration | −0.66 (faster = better) | 0.018 |
| Hip drop into Load | +0.60 | 0.04 |

These don't survive the multiple-comparison check:

- 92 features were tested, and 3 reach p < 0.05. Chance alone gives 4.6.
- After a false-discovery correction (Benjamini–Hochberg), the best q is
  0.85.
- With one "bad" player, much of any correlation is Ben vs everyone.

The ratings can't tell us which movement makes a better shooter. They only
show which players differ from Ben.

## Step 4: energy-transfer checks (offline experiment)

A question from review: would checks aimed at energy transfer (legs → arm →
ball, without stops) rank players better, and are shallow-dip shooters
(Curry, Klay, Hield) penalized for a small dip? `movement_features.py`
now adds four `eff.*` features, and `efficiency_rank.ts` scores them with
the app's own point rules (`itemPoints`, ¾ mean + ¼ worst). Nothing here
changes the app.

### The candidate checks

| Check | Measure | Zone | Ramp | Ideal | Reliability (ICC, pros) |
|---|---|---|---|---|---|
| Legs-to-arm delay | Knee's fastest straightening → elbow's fastest (ms) | −40 to 250 | 30 | 30–180 | 0.38 |
| Body still rising at release | Hip upward speed at Release ÷ its peak | −0.3 to 1.5 | 0.1 | 0–1.5 | 0.51 |
| Continuous lift | Slowest upward wrist speed in the lift ÷ its peak | −0.35 to 1 | 0.1 | 0–1 | 0.47 |
| Forearm at release (extra) | Forearm angle from vertical at Release (°) | 5–45 | 5 | 15–32 | 0.50 |

**Forearm under the ball at peak elbow speed** was also measured, but its
reliability is 0.28, so it was not scored. The fastest elbow frame moves by
a frame or two at 30 fps, and the forearm turns fast there. At Release the
forearm angle is steadier, but it mostly tracks the arc: 10° on the high-arc
clip, 40° on the low-arc clip.

### Variants

| Variant | What changes |
|---|---|
| App now | The app's windows. |
| No load-depth cap | Load depth zone and ideal extended to 1.00, so a shallow dip is not penalized. |
| No cap + efficiency | Adds the three efficiency checks above as items. |
| + energy ideals | Plus the energy-transfer ideal bands (arrival 15–45, set point legs 50–75, hold 0–8 %), with the zones unchanged. |
| + energy zones | Plus the energy-transfer windows as hard zones (arrival 0–60, set point legs 35–85, hold 0–15 %). |
| + forearm | No cap + efficiency, plus forearm at release. |

### Rankings (player mean score, rank among the 13 rated players and the youth clip)

| Player | Shots | App now | No cap | No cap + eff | + energy ideals | + energy zones | Efficiency only |
|---|---|---|---|---|---|---|---|
| Buddy Hield | 8 | 95.8 (1) | 95.8 (1) | 95.9 (1) | 95.4 (2) | 75.6 (5) | 99.1 (4) |
| Youth | 3 | 95.6 (2) | 95.6 (3) | 95.9 (1) | 95.7 (1) | 83.4 (2) | 100 (1) |
| Stephen Curry | 17 | 83.2 (8) | 95.7 (2) | 93.3 (3) | 92.9 (3) | 76.9 (4) | 93.1 (7) |
| Duncan Robinson | 3 | 92.1 (3) | 92.1 (4) | 92.9 (4) | 91.5 (4) | 64.2 (9) | 99.6 (3) |
| Victor Wembanyama | 11 | 90.9 (4) | 90.9 (5) | 90.7 (5) | 90.4 (5) | 72.6 (6) | 96.7 (5) |
| Damian Lillard | 3 | 88.1 (6) | 88.1 (7) | 87.4 (6) | 86.5 (6) | 65.7 (8) | 89.6 (10) |
| JJ Redick | 3 | 89.4 (5) | 89.4 (6) | 86.9 (7) | 86.3 (7) | 84.6 (1) | 87.8 (11) |
| Russell Westbrook | 2 | 86.3 (7) | 86.3 (8) | 85.1 (8) | 83.9 (8) | 61.1 (10) | 83.5 (12) |
| Klay Thompson | 2 | 79.4 (10) | 82.8 (9) | 83.5 (9) | 82.3 (9) | 70.7 (7) | 96.3 (6) |
| Kevin Durant | 1 | 81.9 (9) | 81.9 (10) | 83.0 (10) | 82.3 (9) | 79.5 (3) | 100 (1) |
| Luka Dončić | 3 | 76.2 (11) | 76.2 (11) | 77.3 (11) | 77.2 (11) | 60.8 (11) | 91.3 (9) |
| Anthony Edwards | 1 | 72.3 (12) | 72.3 (13) | 74.5 (12) | 74.0 (12) | 59.5 (12) | 91.4 (8) |
| Ben Simmons | 4 | 71.0 (13) | 75.0 (12) | 68.9 (13) | 68.4 (13) | 57.5 (13) | 62.6 (13) |

Adding forearm at release changes no rank (within 0.6 points).

| Fault clip | App now | No cap + eff | Efficiency only | What fires |
|---|---|---|---|---|
| clip-1 set point early | 67.8 | 70.8 | 97.8 | — |
| clip-2 release late | 74.0 | 69.7 | 62.3 | Legs-to-arm delay (≈415 ms) |
| clip-3 hands flip | 76.4 | 70.0 | 63.0 | Legs-to-arm delay (≈434 ms) |
| clip-4 pull on rise | 84.0 | 84.9 | 97.1 | — |
| clip-5 too deep | 85.5 | 86.3 | 97.8 | — |
| clip-6 high arc | 98.4 | 90.8 | 84.6 | Legs-to-arm delay on one rep, release at the top of the jump |
| clip-7 low arc | 95.8 | 94.7 | 95.3 | — |

Spearman ρ of player score with the ratings (12 rated pros; p in brackets):
app 0.32 (0.31), no cap 0.35, no cap + efficiency 0.42 (0.18), energy zones
0.55 (0.06), efficiency only 0.51 (0.09). Without Ben: 0.06, 0.19, 0.19,
0.39, 0.32. None is significant with 12 players.

### What it shows

1. **The shallow-dip penalty is the load depth cap.** Removing it moves
   Curry from 8th to 2nd and Klay from 10th to 9th. Leg-drive windows don't
   penalize a shallow dip, and the efficiency checks don't either: Klay
   scores 96 and Curry 93 on efficiency.
2. **The efficiency checks reward the one-motion shooters** (youth, Hield,
   Robinson, Durant ≈ 99–100) and mark Westbrook (lift stalls), Redick and
   Lillard (lift dips, Redick releases on the way down), and Ben (hips
   falling at release, 32 points on that item).
3. **They separate two sequencing fault clips the app scores well:**
   release-late and hands-flip drop by 4–6 points, through legs-to-arm
   delay. Clip-6 (high arc) also drops, from 98 to 91.
4. **Added to the app's ten items they move rankings little.** Three items
   near 100 for most pros barely change a mean of twelve.
5. **The energy windows work as ideals, not zones.** As ideal bands they
   cost 0.5–1.5 points. As hard zones they put most pros, including
   Robinson (64), Lillard and Westbrook, in the red. That is the
   theory-vs-pros gap seen before: most pros hold the ball longer and
   finish the legs earlier than the theory window allows.
6. **Reliability is moderate** (ICC 0.38–0.51), below the 0.7 used for
   "reliable" in Step 1. Players with 1–3 shots (Durant, Edwards, Klay,
   Westbrook) are uncertain. Fault clips were shot without a ball.

### Second takes of the two late-arm clips (D32)

Fault clips 8 (release late) and 9 (hands flip) were filmed for this check.
Legs-to-arm delay as a share of the shot (Load → Release):

| Shots | Delay (% of shot) |
|---|---|
| Clip 8, release late (4 reps) | 47, 50, 54, 56 |
| Clip 9, hands flip (3 reps) | 56, 56, 57 |
| Clip 2 / clip 3 (first takes) | 48, 48 / 36, 70 |
| Other fault clips | 7–31 (one high-arc rep −17) |
| Youth | 25–31 |
| Pros | median 23, 90th percentile 38; highest Ben Simmons #1 55, then Curry 42 |

A fault above 45 % catches every new rep, both clip-2 reps and one clip-3
rep, and among the pros only Ben #1. The new reps are still slow (835–975
ms against the pros' 456 ms median) and shot without a ball.

## What this means

1. **The current checks already cover most of what 2D pose at 30 fps
   measures reliably.** The speed and timing features mostly restate depth,
   leg drive at set point, hold and hand height.
2. **Worth a fault clip and a look later:**
   - Legs-to-arm delay, as a second "arm late" check.
   - PC3 arm-raise timing, as a style descriptor. It is reliable and not
     measured today, but it is not yet shown to be a fault.
   - Hip opening speed, trunk range and wrist snap speed: reliable and new,
     with no fault or outcome to test them against yet.
3. **Pros differ more from each other than from good form.** This supports
   scoring a user against their own consistency, as well as against pro
   bands. Each pro's shot-to-shot spread is small compared with the
   differences between pros.
4. **To find better metrics, the data needs to change more than the
   analysis does:**
   - makes and misses on your own shots, so features can be tested against
     accuracy;
   - 60 fps or faster, so timing and speed features get past the 33 ms
     steps;
   - fault reps shot with a ball, so they compare with the pros directly.

## Re-running

```bash
python3 scripts/analysis/movement_features.py   # features + time-normalized curves → reference-data/out/movement/
python3 scripts/analysis/movement_stats.py      # reliability, overlap with app checks, fault and rating screens
python3 scripts/analysis/movement_plots.py      # plots + PCA
python3 scripts/analysis/movement_workbook.py   # docs/movement-features.xlsx
npx tsx --tsconfig tools/tune/tsconfig.json scripts/analysis/efficiency_rank.ts   # Step 4 rankings → out/movement/efficiency.json
```
