# Camera-angle experiments: vertical measures and 3D landmarks

The question: can measures that ignore camera angle replace the 2D joint angles and events that shift as the camera moves off side-on?

- **Data:** the 21 approved pro shots (7 pros, 5–36° off side-on).
- **Method:** the same within-pro slope study as the targets build. Each pro's values and angles are taken relative to that pro's own means, so differences between pros can't pose as an angle effect.

## Variants

| Variant          | What it is                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **2D**           | The app as-is: image landmarks. "2D cos" is the same with the 1/cos camera correction.                                                                                                                        |
| **Vertical**     | Heights only, which turning the body doesn't change: hip height above the ankles ÷ its max in the shot (in place of knee angle), and arm extension = the wrist reaching 95% of its height above the shoulder. |
| **3D raw**       | Joint angles from MediaPipe's world landmarks (its estimated 3D pose, in metres).                                                                                                                             |
| **3D side view** | The world landmarks rotated so the hips face sideways, projected to a virtual side-on view, then run through the app's full pipeline (event detection, keyframes, checks).                                    |

## Columns

- **shift/20°:** how much the value moves over 20° of camera angle.
- **t:** that slope ÷ its standard error. |t| ≥ 2.5 counts as real; with 21 shots, |t| < 2 can't rule a moderate effect out.
- **noise:** the spread of one pro's shots (within-pro SD).
- **signal:** the spread between pros (between-pro SD).

A useful measure has a small shift, low noise and a high signal.

## Sequencing (gap = share of the shot)

| Gap                     | Variant                | shift/20° | t    | noise | signal |
| ----------------------- | ---------------------- | --------- | ---- | ----- | ------ |
| Set point → Legs extend | 2D                     | −0.21     | −2.9 | 0.11  | 0.05   |
|                         | 3D side view           | −0.24     | −2.0 | 0.17  | 0.11   |
| Legs extend → Release   | 2D                     | +0.23     | +3.3 | 0.11  | 0.04   |
|                         | 3D side view           | +0.25     | +2.1 | 0.16  | 0.10   |
| Release → Arm extension | 2D                     | −0.11     | −1.6 | 0.08  | 0.05   |
|                         | Vertical arm extension | −0.11     | −1.9 | 0.08  | 0.07   |
|                         | 3D side view           | −0.06     | −1.4 | 0.05  | 0.06   |

Event times on their own (2D) show which detector moves:

| Event         | shift/20° |
| ------------- | --------- |
| Set point     | +0.13     |
| Release       | +0.15     |
| Legs extend   | −0.08     |
| Arm extension | +0.05     |
| Leg low       | +0.03     |

**Set point and release are detected later the further the camera is off side-on.** Both are found from 2D arm angles: set point from elbow flex, release from the wrist snap. Leg events are already found from hip height. Changing how arm extension is found doesn't help, because release is what drifts.

## Knee and elbow (degrees, or a ratio for hip height)

| Measure               | Variant      | Load          | Rise          | Set point    | Release      |
| --------------------- | ------------ | ------------- | ------------- | ------------ | ------------ |
| Knee                  | 2D           | +3.4 (t 0.4)  | −4.9 (−0.7)   | +4.5 (0.6)   | −3.1 (−0.7)  |
|                       | 2D cos       | −1.9 (−0.2)   | −11.9 (−1.8)  | −0.9 (−0.1)  | −5.8 (−1.2)  |
|                       | 3D raw       | +5.1 (0.6)    | 0.0 (0.0)     | +9.1 (0.9)   | −2.9 (−0.8)  |
|                       | 3D side view | +7.2 (1.0)    | −2.6 (−0.3)   | −5.1 (−0.5)  | −9.4 (−1.0)  |
| Hip height (vertical) |              | −0.007 (−0.1) | −0.047 (−1.0) | +0.041 (0.9) | 0.000 (0.0)  |
| Elbow                 | 2D           | +12.2 (1.8)   | +2.1 (0.2)    | −0.6 (−0.1)  | −13.0 (−0.9) |
|                       | 3D raw       | +11.4 (2.0)   | −6.8 (−0.4)   | −14.2 (−1.7) | −18.5 (−2.0) |
|                       | 3D side view | +9.3 (3.0)    | −0.6 (−0.1)   | −2.4 (−0.2)  | −6.0 (−0.7)  |

Noise vs signal at Load, the key knee-bend keyframe:

| Measure           | noise | signal |
| ----------------- | ----- | ------ |
| Knee 2D           | 9.8°  | 21.9°  |
| Knee 3D raw       | 10.2° | 23.7°  |
| Knee 3D side view | 8.2°  | 22.9°  |
| Hip height        | 0.073 | 0.174  |

All four separate pros about equally well.

## Does MediaPipe's 3D see the camera angle?

The body's turn from the 3D landmarks was compared with the camera angle the app estimates from body width:

- **Across all shots:** r = 0.59. The 3D turn runs about 7° lower on average.
- **Within a pro, shot to shot:** r = −0.16, so no agreement.

The rotated side view does come out side-on: the app reads 2–13° on it. But the 3D model's depth doesn't follow the small turns between one pro's shots, so it can't correct for them.

## Conclusions

1. **3D landmarks don't fix the angle problem.**
   - The 3D side view leaves the sequencing drift as large as before and adds noise (within-pro SD 0.16 vs 0.11).
   - 3D joint angles are no steadier than 2D ones.
   - MediaPipe's depth doesn't track shot-to-shot body turn.
2. **Leg measures are already angle-robust.**
   - Leg events come from hip height.
   - Hip height shows no angle effect at Load (t −0.1) and separates pros as well as knee angle does. It can replace knee angle where the knee angle drifts.
   - In this 21-shot set the 2D knee angle doesn't drift clearly either; the strongest is −12°/20°, t −1.8, at Rise with the cos correction.
3. **The drifting part of sequencing is the arm events (set point, release).** No vertical definition of these held up:
   - Release as "the wrist's fastest upward movement" landed on the same frame as arm extension, because the wrist keeps rising through the follow-through.
   - Defining set point as "the wrist above the shoulder at its slowest rise" put set point after legs extend in most shots, the reverse of the app's order.

   They stay 2D. The gaps around them keep their 25° limit, or need an angle correction fitted from data.

4. **Power is limited.** 21 shots, with each pro's angle varying by only a few degrees, can detect only large effects. The camera-angle estimate itself is noisy shot to shot (Robinson: 5–23° in one clip), which also hides effects.

Not committed: the scripts. The 3D landmarks were re-extracted with the app's MediaPipe settings (the 2D output matched poses.json exactly), and the analysis was a one-off script.
