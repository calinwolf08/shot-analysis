# Band experiment: load depth and ball path limits (no product change)

Offline simulation of the app's /100 score on every approved shot (65), recomputed from each shot's measured values with the app's formula (`score.ts`: ideal band 100, 80 at the zone edge, −10 per ramp outside, failing fault 40, ¾ mean + ¼ worst). The simulator reproduces the app's score exactly on all 65 shots (max difference 0.0) before any limit is changed. Only the zone's upper limit changes in each variant; ideal bands and ramps stay as they are.

Player average /100 (rank among 14):

| Player | Now | Load depth ≤ 0.92 | ≤ 0.95 | ≤ 0.98 | Ball path ≤ 0.76 | ≤ 0.80 | Load ≤ 0.95 + ball path ≤ 0.76 | same, flagged values dropped |
|---|---|---|---|---|---|---|---|---|
| Buddy Hield | 95.8 (1) | 95.8 (1) | 95.8 (1) | 95.8 (1) | 95.8 (1) | 95.8 (1) | 95.8 (1) | 95.8 (1) |
| Me (clip 7) | 95.8 (2) | 95.8 (2) | 95.8 (2) | 95.8 (2) | 95.8 (2) | 95.8 (2) | 95.8 (2) | 95.8 (2) |
| Youth | 95.6 (3) | 95.6 (3) | 95.6 (3) | 95.6 (3) | 95.6 (3) | 95.6 (3) | 95.6 (3) | 95.6 (3) |
| Duncan Robinson | 92.1 (4) | 92.1 (4) | 92.1 (4) | 92.1 (5) | 92.1 (4) | 92.1 (4) | 92.1 (4) | 92.1 (5) |
| Victor Wembanyama | 90.9 (5) | 90.9 (5) | 90.9 (5) | 90.9 (6) | 91.4 (5) | 91.6 (5) | 91.4 (5) | 92.2 (4) |
| JJ Redick | 89.4 (6) | 89.4 (6) | 89.4 (7) | 89.4 (7) | 91.0 (6) | 91.6 (6) | 91.0 (6) | 90.7 (8) |
| Damian Lillard | 88.1 (7) | 88.1 (7) | 88.1 (8) | 88.1 (8) | 90.9 (7) | 91.3 (7) | 90.9 (7) | 90.9 (6) |
| Russell Westbrook | 86.3 (8) | 86.3 (9) | 86.3 (9) | 86.3 (9) | 86.3 (8) | 86.3 (9) | 86.3 (9) | 86.3 (9) |
| Stephen Curry | 83.2 (9) | 87.6 (8) | 90.8 (6) | 92.8 (4) | 83.2 (10) | 83.2 (11) | 90.8 (8) | 90.8 (7) |
| Kevin Durant | 81.9 (10) | 81.9 (10) | 81.9 (10) | 81.9 (10) | 85.2 (9) | 88.5 (8) | 85.2 (10) | 85.2 (10) |
| Klay Thompson | 79.4 (11) | 80.6 (11) | 81.3 (11) | 81.8 (11) | 81.7 (11) | 83.4 (10) | 84.7 (11) | 84.0 (11) |
| Luka Doncic | 76.2 (12) | 76.2 (12) | 76.2 (12) | 76.2 (12) | 77.9 (12) | 79.6 (12) | 77.9 (12) | 77.9 (14) |
| Anthony Edwards | 72.3 (13) | 72.3 (13) | 72.3 (14) | 72.3 (14) | 73.1 (13) | 74.0 (13) | 73.1 (13) | 79.2 (13) |
| Ben Simmons | 71.0 (14) | 72.1 (14) | 72.8 (13) | 73.5 (13) | 71.0 (14) | 71.0 (14) | 72.8 (14) | 80.7 (12) |

Findings:

- **Load depth.** Loosening the upper limit is what moves Curry: 0.95 takes him from 83.2 (9th) to 90.8 (6th), 0.98 to 92.8 (4th). Nobody else moves much (Ben Simmons +2, Klay Thompson +2). No fault clip guards this side: there is no too-shallow fault clip, and every fault rep loads at 0.83 or deeper.
- **Ball path.** Can't be fixed by its limit. Durant, Klay, Dončić and Edwards carry the ball 0.83–0.86 out, as far as or farther than fault clip 4 (pull on rise: 0.774 and 0.844). Any limit at or above 0.78 stops catching clip 4 rep 1; 0.86 misses both. 0.76 is the loosest that still catches both reps, and it moves pros by only 1–3 points. Either ball path reads some shooters' style (ball held out in front) as the fault, or the measure needs another look.
- **Ben Simmons' low score is mostly unreliable data.** With the values flagged unreliable in review left out (his hips over knees, filmed from behind), he goes from 71.0 to 80.7, above Luka Dončić and Anthony Edwards. On reliable measures the bands don't see his form as bad: his hold (40 % of the shot) and shallow load are his only real misses.
- **The top doesn't separate.** Hield, the youth clip and my clean clip score 95–96 in every variant.

Simulator: `score(s)` in the session scratch `sim.py`, checked against the app before use. Data: every shot's measured values, as in `docs/player-band-evaluation.xlsx`.
