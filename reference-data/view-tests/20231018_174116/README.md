# Multi-angle test clip (20231018_174116)

One youth player, right-handed, shooting from several camera views. Used to check which measures agree across views. This is not a pro reference: it isn't read by the targets builds.

- `poses.json`: MediaPipe PoseLandmarker extracted with the app's settings (full model, VIDEO mode, 1 person, 30 fps). Tracked 1883 of 2298 frames.
- `labels.json`: 9 attempts.
  - 7 were found by the app's shot detector.
  - Shots 6 and 7 were added by hand. Both were filmed from behind, and the detector missed them.
  - `view` is each shot's camera view as judged by eye from screenshots: `facing` is where the camera is relative to the player; `nearSide` is which arm is nearer the camera.
- The video is local only, like the other reference videos.

| Shot | View     | Near side | App angle estimate |
| ---- | -------- | --------- | ------------------ |
| 1    | side     | shooting  | 11°                |
| 2    | ¾ front  | shooting  | 32°                |
| 3    | ¾ front  | guide     | 35°                |
| 4    | ¾ front  | guide     | 46°                |
| 5    | ¾ front  | guide     | 20°                |
| 6    | ¾ behind | —         | 34°                |
| 7    | behind   | —         | 35°                |
| 8    | side     | shooting  | 9°                 |
| 9    | front    | —         | 50°                |

## What agreed across views

| Measure                                                                      | Agrees across                                           | Fails                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------- |
| Hip height at load (vertical)                                                | every view (0.64–0.73)                                  | —                                                          |
| Release elbow (arm straight)                                                 | every view where the shooting arm is visible (158–171°) | behind                                                     |
| Set point elbow                                                              | side and ¾ front on the shooting side (52–58°)          | guide side reads ~20° tighter; front collapses (9°)        |
| Knee angle, hips over knees                                                  | side to ~35°                                            | front views                                                |
| Back lean                                                                    | side to ~45°                                            | front (reads sideways tilt)                                |
| Ball path                                                                    | — (0.04–0.55 even among near-side views)                | front                                                      |
| Frontal faults (set point side, elbow flare, guide elbow, guide hand timing) | front view only                                         | ¾ views mix in depth; behind views lose the shooting wrist |

One shot per view, so these differences also include normal shot-to-shot variation.
