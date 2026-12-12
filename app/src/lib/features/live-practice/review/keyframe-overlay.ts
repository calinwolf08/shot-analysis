/**
 * Shot review overlay for the keyframe checks (docs/keyframe-review-plan.md):
 * where each check's dot sits (on a joint), where that joint SHOULD be for
 * the check to score 0 (a box, band or wedge), dots sharing a joint drawn as
 * a stack, and free space for the callout.
 *
 * Geometry is worked out in the space the checks were measured in (x times
 * `xScale`, y in frame heights; body lengths from the stored checks) and
 * returned as landmark coordinates (0..1 of the frame), so the caller projects
 * it with the same transform as the video / skeleton.
 *
 * Zones show the IDEAL band (full points) when the caller gives one, else
 * the pass limits (D34). Targets per check:
 *  - hand height, ball close, elbow bend: one box where the hand should be
 *    when two or more are checked at the keyframe (D35): the height band,
 *    the distance-in-front band, and the hand positions the elbow band
 *    allows; alone, each its own box at the wrist;
 *  - wrist hinge: a box where the fingertip should point (forearm held);
 *  - knee bend: a box where the knee would be at the target angle (ankle
 *    planted, hip on the ankle→hip line);
 *  - elbow bend: a box where the hand would be (upper arm held, the forearm
 *    turning about the elbow);
 *    A one-sided band (the knee floors, 180° = straight; the elbow at set
 *    point, 0°) draws DEG_SPAN next to the limit when off, or around the
 *    joint's own angle when in zone, not out to the far end;
 *  - back: a narrow wedge from the hip centre (at most BACK_SPAN wide);
 *  - hips over knees: a band at hip height, behind / over the knee;
 *  - load depth: a band of hip heights;
 *  - leg drive (D33): legs too straight → a box of knee positions just inside
 *    the band (the knee bent a little more); hips still going down → one
 *    arrow down at the hip, "hips still dropping".
 *
 * Pure.
 */
import {
  legHeightAt,
  type CheckId,
  type Keyframe,
  type ShotKeyframes,
} from "basketball-shot-analysis";

export interface Pt {
  readonly x: number;
  readonly y: number;
}
export interface OverlayLandmark extends Pt {
  readonly visibility: number;
}

export type Zone =
  | {
      readonly kind: "box";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | {
      readonly kind: "band";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly kind: "wedge"; readonly pts: readonly [Pt, Pt, Pt] }
  /** A ghost limb (hip → knee → ankle) at the target angle. */
  | { readonly kind: "ghost"; readonly pts: readonly [Pt, Pt, Pt] }
  /**
   * Leg drive, hips still going down: arrows at the hip (`at`), `size`
   * long (frame heights): down = what the hips do, up = what they should.
   */
  | { readonly kind: "arrows"; readonly at: Pt; readonly size: number };

export type JointName = "wrist" | "elbow" | "knee" | "shoulders" | "hip";

export interface CheckGeometry {
  readonly id: string;
  readonly joint: JointName | null;
  /** The dot (null: nothing to place it on, e.g. the hold). */
  readonly dot: Pt | null;
  /** Where the joint should be (null: not drawable). */
  readonly zone: Zone | null;
  /** What the check measures, drawn in white when selected. */
  readonly limbs: readonly Pt[];
  /**
   * A short label by the joint saying which way it's off (leg drive:
   * "knees too straight" / "knees still bending"). Absent: none.
   */
  readonly label?: string;
}

/** What the overlay needs from a check result. */
export interface OverlayCheck {
  readonly id: string;
  readonly keyframe: Keyframe;
  readonly check: CheckId;
  readonly passMin: number;
  readonly passMax: number;
  readonly score: number | null;
  /** Measured value (leg drive: below 0 = the hips still going down). */
  readonly value?: number | null;
  /** The full-points band, drawn instead of the pass limits (D34). */
  readonly ideal?: readonly [number, number];
}

/** Smallest half-size of a box, frame heights (so it's always visible). */
export const MIN_HALF = 0.012;
/** Degrees drawn next to a one-sided angle limit (not out to 0° / 180°). */
export const DEG_SPAN = 30;
/** Degrees of back lean drawn from the back limit (the wedge stays narrow). */
export const BACK_SPAN = 30;
/** Leg drive (0–100) drawn next to the "too straight" limit. */
export const DRIVE_SPAN = 25;

/**
 * The part of an angle band to draw: a one-sided band draws DEG_SPAN next to
 * the limit when the joint is outside it, or DEG_SPAN around the joint's
 * own reading when inside (so an in-zone joint sits in a small box, D34).
 */
export function drawnDegrees(
  lo: number,
  hi: number,
  value: number | null = null,
): [number, number] {
  const oneSided = (hi >= 179 && lo > 1) || (lo <= 1 && hi < 179);
  if (!oneSided) return [lo, hi];
  const v = value !== null && value >= lo && value <= hi ? value : null;
  if (v !== null) {
    const a = Math.max(lo, Math.min(hi - DEG_SPAN, v - DEG_SPAN / 2));
    return [a, Math.min(hi, a + DEG_SPAN)];
  }
  return hi >= 179 ? [lo, lo + DEG_SPAN] : [hi - DEG_SPAN, hi];
}
const VIS = 0.3;

const LM = {
  nose: 0,
  ear: { left: 7, right: 8 },
  shoulder: { left: 11, right: 12 },
  elbow: { left: 13, right: 14 },
  wrist: { left: 15, right: 16 },
  index: { left: 19, right: 20 },
  hip: { left: 23, right: 24 },
  knee: { left: 25, right: 26 },
  ankle: { left: 27, right: 28 },
} as const;

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Pt) => Math.hypot(v.x, v.y);
const unit = (v: Pt): Pt => {
  const n = len(v) || 1;
  return { x: v.x / n, y: v.y / n };
};
const rot = (v: Pt, deg: number): Pt => {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
};
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const clampDeg = (d: number) => Math.max(1, Math.min(179.5, d));

/** Bounding box of points as a zone (padded to `MIN_HALF`). */
/**
 * Widens [lo, hi] to at least 2 × MIN_HALF. The extra goes on the side away
 * from `v` (the joint), so padding never swallows a joint that is outside
 * the band; a joint inside it is padded around evenly.
 */
function pad(lo: number, hi: number, v: number | null): [number, number] {
  const need = 2 * MIN_HALF - (hi - lo);
  if (need <= 0) return [lo, hi];
  if (v !== null && v < lo) return [lo, hi + need];
  if (v !== null && v > hi) return [lo - need, hi];
  return [lo - need / 2, hi + need / 2];
}

/** Bounding box of points as a zone, padded (away from `avoid`) to be visible. */
function boxOf(
  pts: readonly Pt[],
  kind: "box" | "band" = "box",
  avoid: Pt | null = null,
): Zone {
  const [x0, x1] = pad(
    Math.min(...pts.map((p) => p.x)),
    Math.max(...pts.map((p) => p.x)),
    avoid?.x ?? null,
  );
  const [y0, y1] = pad(
    Math.min(...pts.map((p) => p.y)),
    Math.max(...pts.map((p) => p.y)),
    avoid?.y ?? null,
  );
  return { kind, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Samples a band [lo, hi] (9 steps). */
const steps = (lo: number, hi: number) =>
  Array.from({ length: 9 }, (_, k) => lo + ((hi - lo) * k) / 8);

/**
 * Where joint J goes when its angle is `deg`, A fixed, B kept on the A→B
 * line (limb lengths la = |AJ|, lb = |JB|), on J's current side.
 */
export function jointAt(A: Pt, B: Pt, J: Pt, deg: number): Pt {
  const la = len(sub(J, A));
  const lb = len(sub(B, J));
  const u = unit(sub(B, A));
  const side = cross(u, sub(J, A)) >= 0 ? 1 : -1;
  const t = (clampDeg(deg) * Math.PI) / 180;
  const D = Math.sqrt(
    Math.max(0, la * la + lb * lb - 2 * la * lb * Math.cos(t)),
  );
  const a = D > 0 ? (la * la - lb * lb + D * D) / (2 * D) : 0;
  const h = Math.sqrt(Math.max(0, la * la - a * a));
  const n = { x: -u.y * side, y: u.x * side };
  return { x: A.x + u.x * a + n.x * h, y: A.y + u.y * a + n.y * h };
}

/** Where the end of a limb from J points when the angle at J is `deg` (ref direction J→R held). */
export function endAt(J: Pt, R: Pt, E: Pt, deg: number): Pt {
  const u = unit(sub(R, J));
  const s = cross(u, sub(E, J)) >= 0 ? 1 : -1;
  const L = len(sub(E, J));
  const d = rot(u, s * clampDeg(deg));
  return { x: J.x + d.x * L, y: J.y + d.y * L };
}

/**
 * Every check's dot, zone and limbs at one keyframe. `lm` = the landmarks
 * on the keyframe's frame; `shot` = the stored keyframe checks (sides,
 * facing, body lengths); `checks` = the enabled results at that keyframe.
 */
export function checkGeometry(
  lm: readonly OverlayLandmark[],
  shot: Pick<
    ShotKeyframes,
    "facing" | "nearSide" | "shootingSide" | "xScale" | "lengths" | "centreLine"
  > &
    Partial<Pick<ShotKeyframes, "points" | "legDrive">>,
  checks: readonly OverlayCheck[],
): Record<string, CheckGeometry> {
  const xs = shot.xScale;
  const toBody = (l: Pt): Pt => ({ x: l.x * xs, y: l.y });
  const toLm = (p: Pt): Pt => ({ x: p.x / xs, y: p.y });
  const raw = (i: number) => lm[i];
  const at = (i: number, minVis = 0.05): Pt | null => {
    const l = raw(i);
    return l && l.visibility >= minVis ? toBody(l) : null;
  };
  const shoot = shot.shootingSide;
  const near = shot.nearSide;
  const far = near === "left" ? "right" : "left";
  const rWr = at(LM.wrist[shoot]);
  const rEl = at(LM.elbow[shoot]);
  const rSh = at(LM.shoulder[shoot]);
  const rIx = at(LM.index[shoot]);
  const rHip = at(LM.hip[near]);
  const rKn = at(LM.knee[near]);
  const rAn = at(LM.ankle[near]);
  const hipFar = at(LM.hip[far]);
  const shNear = at(LM.shoulder[near]);
  const shFar = at(LM.shoulder[far]);
  const rHc = shot.centreLine && rHip && hipFar ? mid(rHip, hipFar) : rHip;
  const rSc = shot.centreLine && shNear && shFar ? mid(shNear, shFar) : shNear;
  const rHead = at(LM.ear[near], VIS) ?? at(LM.nose, VIS);
  // The joints the checks were measured from (smoothed, at the exact
  // keyframe), when stored: dots and zones then match the scores exactly.
  const kp = checks[0] ? shot.points?.[checks[0].keyframe] : null;
  const J = {
    wr: kp ? kp.wrist : rWr,
    el: kp ? kp.elbow : rEl,
    sh: kp ? kp.shoulder : rSh,
    ix: kp ? kp.index : rIx,
    hip: kp ? kp.hip : rHip,
    kn: kp ? kp.knee : rKn,
    an: kp ? kp.ankle : rAn,
    hc: kp ? kp.hipCentre : rHc,
    sc: kp ? kp.shoulderCentre : rSc,
    head: kp ? kp.head : rHead,
  };
  const torso = shot.lengths.torso;
  const thigh = shot.lengths.thigh;
  const f = shot.facing;
  const out: Record<string, CheckGeometry> = {};
  const put = (
    c: OverlayCheck,
    joint: JointName | null,
    dot: Pt | null,
    zone: Zone | null,
    limbs: (Pt | null)[],
    label?: string,
  ) => {
    const conv = (z: Zone | null): Zone | null => {
      if (!z) return null;
      if (z.kind === "arrows") return { ...z, at: toLm(z.at) };
      if (z.kind === "wedge" || z.kind === "ghost")
        return {
          kind: z.kind,
          pts: z.pts.map(toLm) as unknown as [Pt, Pt, Pt],
        };
      return { ...z, x: z.x / xs, w: z.w / xs };
    };
    out[c.id] = {
      id: c.id,
      joint,
      dot: dot ? toLm(dot) : null,
      zone: conv(zone),
      limbs: limbs.every((p) => p !== null) ? (limbs as Pt[]).map(toLm) : [],
      ...(label ? { label } : {}),
    };
  };

  const early = (k: Keyframe) => k === "setup" || k === "load";
  const { wr, el, sh, kn, an, hc, sc } = J;
  const band = (c: OverlayCheck) => c.ideal ?? [c.passMin, c.passMax];

  // One box for where the hand should be (D35): hand height gives its
  // height, ball close how far in front of the hips, the elbow bend the arc
  // the hand can reach (the forearm turned about the elbow). Shared by every
  // one of those checks at this keyframe.
  const hh = checks.find((c) => c.check === "hand_height");
  const bc = checks.find((c) => c.check === "ball_close");
  const eb = checks.find((c) => c.check === "elbow_bend");
  let wristZone: Zone | null = null;
  if (wr && [hh, bc, eb].filter(Boolean).length >= 2) {
    const k = (hh ?? bc ?? eb)!.keyframe;
    const ref = early(k) ? hc : J.head;
    const arc =
      eb && sh && el
        ? (() => {
            const [lo, hi] = drawnDegrees(...band(eb), eb.value ?? null);
            return steps(lo, hi).map((d) => endAt(el, sh, wr, d));
          })()
        : null;
    let y: [number, number] | null = null;
    if (hh && ref && torso) {
      const [a, b] = band(hh);
      y = [ref.y - b * torso, ref.y - a * torso];
    }
    let x: [number, number] | null = null;
    if (bc && hc && torso) {
      const [a, b] = band(bc).map((v) => hc.x + f * v * torso) as [
        number,
        number,
      ];
      x = [Math.min(a, b), Math.max(a, b)];
    }
    const inside = (arc ?? []).filter(
      (p) =>
        (!y || (p.y >= y[0] && p.y <= y[1])) &&
        (!x || (p.x >= x[0] && p.x <= x[1])),
    );
    if (inside.length > 0) wristZone = boxOf(inside, "box", wr);
    else {
      const xs =
        x ??
        (arc
          ? [Math.min(...arc.map((p) => p.x)), Math.max(...arc.map((p) => p.x))]
          : [wr.x, wr.x]);
      const ys =
        y ??
        (arc
          ? [Math.min(...arc.map((p) => p.y)), Math.max(...arc.map((p) => p.y))]
          : [wr.y, wr.y]);
      wristZone = boxOf(
        [
          { x: xs[0], y: ys[0] },
          { x: xs[1], y: ys[1] },
        ],
        "box",
        wr,
      );
    }
  }

  for (const c of checks) {
    /** The band drawn: the ideal one when given, else the pass limits. */
    const [zMin, zMax] = c.ideal ?? [c.passMin, c.passMax];
    switch (c.check) {
      case "hand_height": {
        // Where the hands should be vertically (vs hips early, head later).
        const ref = early(c.keyframe) ? hc : J.head;
        const zone =
          wr && ref && torso
            ? boxOf(
                [
                  { x: wr.x, y: ref.y - zMax * torso },
                  { x: wr.x, y: ref.y - zMin * torso },
                ],
                "box",
                wr,
              )
            : null;
        // No line to the head / hips: just the box (D35).
        put(c, "wrist", wr, wristZone ?? zone, []);
        break;
      }
      case "ball_close": {
        // How far in front of the hips the hands should be.
        const zone =
          wr && hc && torso
            ? boxOf(
                [
                  { x: hc.x + f * zMin * torso, y: wr.y },
                  { x: hc.x + f * zMax * torso, y: wr.y },
                ],
                "box",
                wr,
              )
            : null;
        put(c, "wrist", wr, wristZone ?? zone, []);
        break;
      }
      case "ball_path": {
        // How far in front of the body the ball may travel on the way up:
        // a strip in front of the torso line, from the hips to the shoulders.
        let zone: Zone | null = null;
        if (hc && sc && torso) {
          const mid = (hc.x + sc.x) / 2;
          const a = mid + f * zMin * torso;
          const b = mid + f * zMax * torso;
          const [x0, x1] = pad(Math.min(a, b), Math.max(a, b), wr?.x ?? null);
          zone = { kind: "band", x: x0, y: sc.y, w: x1 - x0, h: hc.y - sc.y };
        }
        put(c, "wrist", wr, zone, [hc, sc]);
        break;
      }
      case "elbow_bend": {
        // Where the hand would be: the forearm turned about the elbow.
        const [lo, hi] = drawnDegrees(zMin, zMax, c.value ?? null);
        const zone =
          sh && wr && el
            ? boxOf(
                steps(lo, hi).map((d) => endAt(el, sh, wr, d)),
                "box",
                wr,
              )
            : null;
        put(c, "elbow", el, wristZone ?? zone, [sh, el, wr]);
        break;
      }
      case "knee_bend": {
        // Where the knee would be in the band.
        const [lo, hi] = drawnDegrees(zMin, zMax, c.value ?? null);
        const zone =
          an && J.hip && kn
            ? boxOf(
                steps(lo, hi).map((d) => jointAt(an, J.hip!, kn, d)),
                "box",
                kn,
              )
            : null;
        const label =
          (c.score ?? 0) > 0
            ? c.value !== undefined && c.value !== null && c.value < c.passMin
              ? "knees too bent"
              : "knees too straight"
            : undefined;
        put(c, "knee", kn, zone, [J.hip, kn, an], label);
        break;
      }
      case "back": {
        let zone: Zone | null = null;
        if (hc && torso) {
          const R = torso * 1.15;
          const ray = (deg: number): Pt => ({
            x: hc.x + f * R * Math.sin((deg * Math.PI) / 180),
            y: hc.y - R * Math.cos((deg * Math.PI) / 180),
          });
          const lo = Math.max(zMin, -90);
          const hi = Math.min(zMax, lo + BACK_SPAN, 90);
          zone = { kind: "wedge", pts: [hc, ray(lo), ray(hi)] };
        }
        put(c, "shoulders", sc, zone, [hc, sc]);
        break;
      }
      case "load_depth": {
        // How low the hips may sit: a band of hip heights above the ankle,
        // as shares of the leg length at Load.
        let zone: Zone | null = null;
        const hp = J.hip;
        const leg = shot.lengths.leg ?? null;
        if (hp && an && leg && thigh) {
          const y0 = an.y - c.passMax * leg;
          const y1 = an.y - c.passMin * leg;
          const half = 0.6 * thigh;
          zone = {
            kind: "band",
            x: hp.x - half,
            y: y0,
            w: 2 * half,
            h: y1 - y0,
          };
        }
        put(c, "hip", hp, zone, [hp, an]);
        break;
      }
      case "hips_over_knees": {
        let zone: Zone | null = null;
        const hp = J.hip;
        if (kn && hp && thigh) {
          // Where the hip may be, at hip height (not down to the floor).
          const a = kn.x + f * zMin * thigh;
          const b = kn.x + f * zMax * thigh;
          const [x0, x1] = pad(Math.min(a, b), Math.max(a, b), hp.x);
          const half = 0.2 * thigh;
          zone = {
            kind: "band",
            x: x0,
            y: hp.y - half,
            w: x1 - x0,
            h: 2 * half,
          };
        }
        put(c, "hip", hp, zone, [hp, kn]);
        break;
      }
      case "leg_drive": {
        // Hips still going down (below the dip bottom limit): arrows at the
        // hip, down = what they do, up = what they should. Legs too
        // straight: where the knee would be just inside the limit (bent a
        // little more), from this frame's ankle and leg lengths. In zone:
        // the knee positions around its own reading.
        let zone: Zone | null = null;
        let label: string | undefined = undefined;
        const hp = J.hip;
        const sc = shot.legDrive ?? null;
        const v = c.value ?? null;
        const failing = (c.score ?? 0) > 0;
        if (hp && failing && v !== null && v < c.passMin && thigh) {
          zone = { kind: "arrows", at: hp, size: 0.6 * thigh };
        } else if (hp && kn && an && sc && sc.signal === "ratio") {
          const a = len(sub(hp, kn));
          const b = len(sub(kn, an));
          const now = (an.y - hp.y) / (a + b);
          /** The knee when the legs are `d` of the way up (0–100). */
          const kneeAt = (d: number): Pt | null => {
            const lim = legHeightAt(sc, d);
            const D = Math.min(a + b, (len(sub(hp, an)) * lim) / now);
            const cos = (a * a + b * b - D * D) / (2 * a * b);
            const deg =
              (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
            return jointAt(an, hp, kn, deg);
          };
          if (a > 0 && b > 0 && now > 0) {
            const [lo, hi] =
              failing && v !== null && v > c.passMax
                ? [Math.max(zMin, zMax - DRIVE_SPAN), zMax]
                : v !== null
                  ? [
                      Math.max(zMin, Math.min(v, zMax) - 12),
                      Math.min(zMax, Math.max(v, zMin) + 12),
                    ]
                  : [zMin, zMax];
            const pts = steps(lo, hi)
              .map(kneeAt)
              .filter((p): p is Pt => p !== null);
            if (pts.length) zone = boxOf(pts, "box", kn);
            if (failing && v !== null && v > c.passMax)
              label = "knees too straight";
          }
        }
        put(
          c,
          "knee",
          zone?.kind === "arrows" ? hp : kn,
          zone,
          [hp, kn, an],
          label,
        );
        break;
      }
      case "hold":
        put(c, null, null, null, []);
        break;
    }
  }
  return out;
}

// ---- dots ---------------------------------------------------------------------

export interface DotStack {
  /** The joint's position on the stage. */
  readonly at: Pt;
  /** Check ids on this joint, worst first. */
  readonly ids: readonly string[];
  /** Each circle's position (all on the joint: one circle shows). */
  readonly pos: readonly Pt[];
}

/** Stage distance under which two dots share a stack. */
export const STACK_RADIUS = 14;
/**
 * Horizontal step between circles in a stack: 0, one circle per joint (the
 * selected or worst check on top, a count badge; tapping cycles), so
 * circles never overlap.
 */
export const STACK_STEP = 0;

/** Groups the dots (stage coordinates) that sit on the same joint. */
export function dotStacks(
  dots: readonly { id: string; at: Pt; score: number | null }[],
): DotStack[] {
  const groups: { at: Pt; items: { id: string; score: number | null }[] }[] =
    [];
  for (const d of dots) {
    const g = groups.find(
      (x) => Math.hypot(x.at.x - d.at.x, x.at.y - d.at.y) < STACK_RADIUS,
    );
    if (g) g.items.push(d);
    else groups.push({ at: d.at, items: [d] });
  }
  return groups.map((g) => {
    const ids = [...g.items]
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
      .map((i) => i.id);
    const n = ids.length;
    return {
      at: g.at,
      ids,
      pos: ids.map((_, i) => ({
        x: g.at.x + (i - (n - 1) / 2) * STACK_STEP,
        y: g.at.y,
      })),
    };
  });
}

// ---- arrows & callout ---------------------------------------------------------------

/** Zone corners / rectangle on the stage. */
export type StageZone =
  | { kind: "rect"; x: number; y: number; w: number; h: number }
  | { kind: "poly"; pts: readonly Pt[] }
  | { kind: "ghost"; pts: readonly Pt[] }
  | { kind: "arrows"; at: Pt; size: number };

function insidePoly(pts: readonly Pt[], p: Pt): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      c = !c;
  }
  return c;
}

/** The nearest point of a zone to `p` — null when `p` is inside (no arrow). */
export function nearestOnZone(z: StageZone, p: Pt): Pt | null {
  // Arrows carry their own direction: no pointer.
  if (z.kind === "arrows") return null;
  // A ghost limb: point at its knee (none when the dot is already there).
  if (z.kind === "ghost") {
    const k = z.pts[1]!;
    return Math.hypot(k.x - p.x, k.y - p.y) < 6 ? null : k;
  }
  if (z.kind === "rect") {
    if (p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h)
      return null;
    return {
      x: Math.max(z.x, Math.min(z.x + z.w, p.x)),
      y: Math.max(z.y, Math.min(z.y + z.h, p.y)),
    };
  }
  if (insidePoly(z.pts, p)) return null;
  let best: Pt | null = null;
  let bd = Infinity;
  for (let i = 0; i < z.pts.length; i++) {
    const a = z.pts[i]!;
    const b = z.pts[(i + 1) % z.pts.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/** A point the callout should not cover: weight and clearance (px). */
export interface Obstacle {
  readonly x: number;
  readonly y: number;
  readonly weight: number;
  readonly radius: number;
}

/**
 * Where to put a `w`×`h` callout inside `bounds`: the spot that covers the
 * least (weighted obstacles), preferring spots close to its `anchor` dot.
 */
export function placeCallout(
  size: { w: number; h: number },
  anchor: Pt,
  obstacles: readonly Obstacle[],
  bounds: { x0: number; y0: number; x1: number; y1: number },
  step = 8,
): Pt {
  const maxX = Math.max(bounds.x0, bounds.x1 - size.w);
  const maxY = Math.max(bounds.y0, bounds.y1 - size.h);
  let best: Pt = { x: bounds.x0, y: bounds.y0 };
  let bs = Infinity;
  for (let y = bounds.y0; y <= maxY; y += step) {
    for (let x = bounds.x0; x <= maxX; x += step) {
      let s = 0;
      for (const o of obstacles) {
        const dx = Math.max(x - o.x, 0, o.x - (x + size.w));
        const dy = Math.max(y - o.y, 0, o.y - (y + size.h));
        if (dx < o.radius && dy < o.radius) s += o.weight;
      }
      const nx = Math.max(x, Math.min(x + size.w, anchor.x));
      const ny = Math.max(y, Math.min(y + size.h, anchor.y));
      const dist = Math.hypot(nx - anchor.x, ny - anchor.y);
      s += dist * 0.12 + (dist < 24 ? 50 : 0);
      if (s < bs) {
        bs = s;
        best = { x, y };
      }
    }
  }
  return best;
}

// ---- phase icons ----------------------------------------------------------------

/**
 * Small stick figures of the player's own pose at each keyframe (one shared
 * scale so they line up), as SVG line / circle lists in a 40×44 box.
 */
export function poseIcons(
  frames: readonly (readonly OverlayLandmark[] | null)[],
  xScale: number,
  side: "left" | "right",
): ({ lines: [Pt, Pt][]; head: Pt } | null)[] {
  const s = side;
  const ids = [
    0,
    LM.shoulder[s],
    LM.elbow[s],
    LM.wrist[s],
    LM.hip[s],
    LM.knee[s],
    LM.ankle[s],
  ];
  const pts = frames.flatMap((lm) =>
    lm ? ids.map((i) => lm[i]).filter((p): p is OverlayLandmark => !!p) : [],
  );
  if (pts.length === 0) return frames.map(() => null);
  const xs = pts.map((p) => p.x * xScale);
  const ys = pts.map((p) => p.y);
  const mx = Math.min(...xs);
  const Mx = Math.max(...xs);
  const my = Math.min(...ys);
  const My = Math.max(...ys);
  const k = 40 / Math.max(Mx - mx, My - my, 1e-6);
  const T = (p: Pt): Pt => ({
    x: (p.x * xScale - (mx + Mx) / 2) * k + 20,
    y: (p.y - my) * k + 2,
  });
  const o: "left" | "right" = s === "left" ? "right" : "left";
  return frames.map((lm) => {
    if (!lm) return null;
    const p = (i: number) => lm[i];
    const midOf = (a: number, b: number): Pt | null => {
      const A = p(a);
      const B = p(b);
      return A && B ? mid(A, B) : (A ?? B ?? null);
    };
    const sc = midOf(LM.shoulder.left, LM.shoulder.right);
    const hc = midOf(LM.hip.left, LM.hip.right);
    const pairs: [Pt | null | undefined, Pt | null | undefined][] = [
      [sc, hc],
      [p(LM.shoulder[s]), p(LM.elbow[s])],
      [p(LM.elbow[s]), p(LM.wrist[s])],
      [p(LM.hip[s]), p(LM.knee[s])],
      [p(LM.knee[s]), p(LM.ankle[s])],
      [p(LM.hip[o]), p(LM.knee[o])],
      [p(LM.knee[o]), p(LM.ankle[o])],
    ];
    const lines = pairs
      .filter((q): q is [Pt, Pt] => !!q[0] && !!q[1])
      .map(([a, b]) => [T(a), T(b)] as [Pt, Pt]);
    const nose = p(0);
    return { lines, head: nose ? T(nose) : T(sc ?? { x: 0, y: 0 }) };
  });
}
