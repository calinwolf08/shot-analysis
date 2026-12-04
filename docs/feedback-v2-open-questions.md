# Feedback v2: open questions

Every open question about feedback v2 (`docs/feedback-v2-plan.md`), in one
place. Add a row when a question comes up; when it's settled, fill in the
decision and move it to **Decided**. The plan's "Open risks" section points
here.

- **Who:** `user` = needs your call; `claude` = decided by judgment and
  checked with screenshots (you can still overrule it).
- **When:** the phase that has to settle it.

## Open

| #   | Question                                                                                                                                                                         | Who    | When           | Notes                                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Score dilution:** an average of the standards reads high even with one red item. Weight by distance, or cap the tab color by the worst item?                                   | user   | after Phase 3  | Needs real shots scored with the new targets.                                                                                        |
| 2   | **Targets come from few shots:** recheck every coach-set target once more side-on player footage exists.                                                                         | claude | ongoing        | Today: 21 approved pro shots and 3 side-on youth shots.                                                                              |
| 3   | **View check on new clips:** the near-arm rule was checked on one multi-angle clip and 21 pro shots. Check it on every new clip.                                                 | claude | ongoing        | Sheet: `review-to-confirm/view-check.png`.                                                                                           |
| 4   | **Set point and release drift later as the camera turns** (about +0.13 and +0.15 of the shot per 20°). Sequencing at 30–37° may look late.                                       | claude | Phase 2, 3     | Targets are built from shots under 25°; watch in-app results at large angles.                                                        |
| 5   | **Ball path across views:** it varied across views in the multi-angle clip; it's verified side-on only.                                                                          | claude | Phase 2        | The view check limits shots to the side-on range.                                                                                    |
| 6   | **Set-and-hold shots can be missed by the shot detector** (a release ≥ 0.27 s after the legs are straight isn't detected as a shot in the fixtures).                             | claude | before Phase 7 | Needs real set-and-hold footage.                                                                                                     |
| 7   | **Fault false positives:** fault thresholds come from a few shots.                                                                                                               | claude | Phase 2, 3     | Check fault rates on all test shots before turning faults on by default.                                                             |
| 8   | **`kneesStartBending` has no human labels to test against** (every `legs_start_bending` label is the clip start).                                                                | user   | any time       | Checked by eye only (`review-to-confirm/knees-start-bending.png`). Labeling the knee-bend start on a few shots would let us test it. |
| 9   | **Buddy Hield's shots read "set at the bottom"** (the ball is at set point as his knees bottom out, the release starts with the leg drive). Is that how you'd describe his shot? | user   | any time       | Style is information only; nothing is scored. Sheet: `review-to-confirm/sequencing-events.png`.                                      |
| 10  | **Dip on catch-and-shoot and pick-up shots:** "hands drop" is the catch or the pick-up, up to 1.3 s before the knees bend. How should Dip be shown?                              | claude | Phase 2        | Style only, nothing scored.                                                                                                          |
| 11  | **Where to read Load depth:** at Load (the ball starts rising) or at the deepest knee bend? Klay starts the ball up before he bends, so he reads nearly straight legs at Load.   | claude | Phase 2        | Sheet: `review-to-confirm/load-depth-set-point-elbow.png`.                                                                           |

## Decided

| #   | Question                                                                     | Decision                                                                                                                                 | Who    | Where                        |
| --- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------- |
| D1  | View angle limit: the plan said 35°, but approved pro shots are labeled 36°. | 37°: the plan's 35° plus the estimate's ~2° noise.                                                                                       | claude | Phase 1, `src/metrics/view/` |
| D2  | Rebuild the keyframe targets file in Phase 1?                                | No: edited by hand (wrist hinge out, Load depth unscored). A rebuild from the 21 approved shots changes every target; Phase 2 sets them. | claude | Phase 1                      |
| D3  | Front-view faults (elbow flare, guide hand, set point side of the face …)?   | Out of scope: the app supports the side-on view only.                                                                                    | user   | Plan, Camera view            |
| D4  | Targets from pro percentiles or by judgment?                                 | By judgment, checked against screenshots: pros don't do everything right (Lillard and Durant pull the ball).                             | user   | Plan, Targets: coach-set     |
