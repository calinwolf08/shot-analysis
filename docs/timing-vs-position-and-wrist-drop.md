# Timing vs position scores, faults, and a late wrist drop (analysis, no product change)

## Do the scores count faults?

Yes: in the app's /100 score a failing fault is an item worth 40 points (`score.ts`), and the band experiments reproduce that. But across all 65 approved pro and comparison shots only **one** fault fails (Russell Westbrook #3, elbow hitch 44.8°), and the frames show that one is a tracking error (the elbow and wrist points slide down his arm while the ball keeps rising). Faults fail on 13 excluded shots (bad views or tracking), which is part of why they were excluded. So faults currently change almost nothing in the rankings.

## Timing vs position

The same formula (¾ mean + ¼ worst item) on two groups of items, approved shots only:

- **Timing**: legs when the ball arrives, hold at set point, legs when the release starts.
- **Position**: load depth, hips over knees, ball path, set point hands, set point elbow, release elbow, lean, plus failing faults.

| Player | /100 (rank) | Timing (rank) | Position (rank) |
|---|---|---|---|
| Buddy Hield | 95.8 (2) | 94.1 (10) | 97.1 (4) |
| Youth clip | 95.6 (4) | 100.0 (3) | 95.3 (6) |
| Duncan Robinson | 92.1 (5) | 92.6 (12) | 93.5 (7) |
| Victor Wembanyama | 90.9 (6) | 95.7 (9) | 90.7 (8) |
| JJ Redick | 89.4 (7) | 99.7 (6) | 88.7 (9) |
| Damian Lillard | 88.1 (8) | 95.9 (8) | 87.4 (11) |
| Russell Westbrook | 86.3 (9) | 90.2 (13) | 88.0 (10) |
| Stephen Curry | 83.2 (12) | 97.2 (7) | 82.1 (15) |
| Kevin Durant | 81.9 (13) | 100.0 (1) | 80.6 (17) |
| Klay Thompson | 79.4 (14) | 100.0 (2) | 77.1 (18) |
| Luka Dončić | 76.2 (16) | 70.1 (17) | 80.9 (16) |
| Anthony Edwards | 72.3 (18) | 88.1 (14) | 70.6 (20) |
| Ben Simmons | 71.0 (19) | 80.3 (16) | 72.2 (19) |
| Me, clip 7 (clean) | 95.8 (3) | 93.8 (11) | 98.5 (1) |
| Me, fault clip 1 (set point early) | 67.8 (20) | 52.6 (20) | 82.4 (14) |
| Me, fault clip 2 (release late) | 74.0 (17) | 56.5 (19) | 96.1 (5) |
| Me, fault clip 3 (hands flip) | 76.4 (15) | 58.8 (18) | 97.3 (3) |
| Me, fault clip 4 (pull on rise) | 84.0 (11) | 88.0 (15) | 84.7 (12) |
| Me, fault clip 5 (too deep) | 85.5 (10) | 100.0 (4) | 84.0 (13) |

Ranks are among 20 rows (my fault clips 1–7 included; clip 6, high arc, not shown: 98.4).

- **Timing separates my timing fault clips (1–3: 53–59) from every pro (70–100)**; Luka Dončić (70, long hold) and Ben Simmons (80) are the lowest pros. Curry, Durant and Klay time it almost perfectly (97–100).
- **Position is where good pros lose points**: Curry 82 (load depth), Durant 81 and Klay 77 (ball path), Edwards 71 (set point elbow, one shot). My timing fault clips score 96–97 on position, as they should.
- So the two halves behave differently: timing finds the faults it's meant to and agrees with the eye on the pros; position marks good shooters down for style (shallow dip, ball out in front).

## Can we detect a late wrist drop into set point?

Prototype: the shooting wrist's height above the shoulder (torso lengths, 3-frame smoothing) from Rise to Release; the drop is the largest fall below its highest point so far. Only-upward shots read 0.

![Shooting-wrist height, every approved shot](images/wrist-height-curves.png)

- Most shots rise steadily through set point: drop 0.00–0.05 torso lengths (Hield, Curry, the youth clip and my clips all ≤ 0.05).
- Two shots show a clear dip right at set point: Damian Lillard #3 (0.38) and Russell Westbrook #3 (0.21). **Both are tracking errors**: in the frames the ball and hands keep rising while the wrist point slides down the forearm (Lillard f318–320; Westbrook f273–279, where the elbow point slides too).
- Other drops of 0.05–0.19 happen 7–13 frames after set point, at release or in the follow-through, not into set point (Edwards #2, Dončić, Redick, Wembanyama).

So the measure separates "only up" from "up, then down" in shape, but on today's footage every dip it finds is the wrist point losing the hand when the ball covers it near the face. Before it can be a check it needs:

1. **A real example**: a fault clip with a deliberate late wrist drop (two side-on reps, shooting arm toward the camera, like fault clips 1–7). None of the clips has one.
2. **A tracking guard**: ignore a drop while the wrist's visibility falls or the wrist–elbow length changes (the point sliding along the arm); possibly confirm with the elbow re-bending (the elbow-hitch measure).
3. **A window**: Rise to Set point (plus a few frames), so release and follow-through movement doesn't count.

## Can we measure how smoothly the wrist travels?

Prototype: the shooting wrist's speed relative to the shoulder (so the jump doesn't count), in torso lengths per second, from Load to Release, light smoothing. Tried three standard smoothness measures: SPARC (spectral arc length), log dimensionless jerk, and the number of speed surges.

![Wrist speed, Load to Release](images/wrist-speed-profiles.png)

Every shot has two speed humps: the **lift** (Load → Set point) and the **push** (Set point → Release). A whole-shot smoothness number mixes two things:

1. **The pause between the humps**: Hield and Curry slow down but never stop; Ben Simmons and my clips 1 and 2 nearly stop for a long stretch. That's set point timing, already scored by the hold.
2. **Wobble inside the lift**: one clean surge, or stop-start.

So score the lift on its own. Speed surges in the lift (a surge = a local top above 30 % of the shot's top speed, with a dip of 20 %+ before the next):

| Lift surges | Who |
|---|---|
| 1 (one smooth lift) | Hield (0.9 avg), Curry, Robinson, Durant, Klay, Dončić, Wembanyama, youth clip |
| 1.3–1.7 | Lillard, Redick |
| 2 | Ben Simmons, Edwards, Westbrook |
| 2–3 | every one of my clips, clean clip 7 included |

- On the pro footage it reads sensibly: the shooters with clean lifts are one surge, and Ben Simmons' lift has a clear double spike on all 4 shots. Westbrook's two surges include the tracking slips found above.
- My clips can't be trusted on this yet: the hands are heavily motion-blurred through the lift (clip 7 rep 3, frames 673–688), so the wrist point jitters inside the blur and adds surges. My wrist also moves at about half the pros' speed, so the same jitter weighs more.
- Whole-shot SPARC and jerk ranked my clean clip below Ben Simmons, because they count the set point pause and the blur jitter; they aren't usable as-is.

To make it a check: count lift surges only (Load → Set point), require wrist visibility and a steady wrist–elbow length, and validate on sharper footage (a faster shutter or 60 fps) plus a deliberate stop-start-lift fault clip. 60 fps would also halve the gap between samples during the fastest part of the lift.
