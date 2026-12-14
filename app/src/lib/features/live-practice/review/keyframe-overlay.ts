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
 * Every scored joint gets one circle and one zone, a box of where that
 * joint should be for its checks to score 0 (D36: the pros' 10th–90th
 * percentile; the caller may pass an `ideal` band instead). D37: boxes
 * everywhere, so the zone says which way to move:
 *  - the hand (in the player's own arm lengths, D38): its height from hand height (vs the hips at Load and Rise,
 *    the head at Set point and Release) or hand reach (vs the shoulder at
 *    Finish), how far in front from ball close (vs the hips) or hand
 *    forward (vs the head; the shoulder at Finish);
 *  - the elbow: the elbow positions the upper arm's angle band allows, at
 *    the player's own upper arm length (D38);
 *  - the knee: the knee positions across the band, the foot planted and the
 *    hips dropping on the ankle → hip line (more bent = further forward);
 *  - the back: the shoulder-centre positions leaning from the hip centre
 *    through the band (at most BACK_SPAN of it);
 *  - the hips: across from hips over knees, up and down from the leg drive
 *    (the hip heights its band allows); hips still going down → an arrow
 *    down at the hip;
 *  - load depth (style): a band of hip heights;
 *  - ball keeps moving (D39): a wait bar beside the hand, its length the
 *    time from Set point to the release starting, red where the ball
 *    barely rises; its circle at the bar's end, off the wrist's stack.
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
  /** A wedge: its apex, then the points along its arc. */
  | { readonly kind: "wedge"; readonly pts: readonly Pt[] }
  /** A ghost limb (hip → knee → ankle) at the target angle. */
  | { readonly kind: "ghost"; readonly pts: readonly [Pt, Pt, Pt] }
  /**
   * Leg drive, hips still going down: arrows at the hip (`at`), `size`
   * long (frame heights): down = what the hips do, up = what they should.
   */
  | { readonly kind: "arrows"; readonly at: Pt; readonly size: number }
  /**
   * Ball keeps moving (D39): a bar from `at` running `length` (frame
   * heights) toward `dir` (+1 = image right): Set point → the release
   * starting. `segs` are its parts (0..1 along it), `slow` where the ball
   * rose slower than the moving speed; `ms` the waiting time.
   */
  | {
      readonly kind: "wait";
      readonly at: Pt;
      readonly length: number;
      readonly dir: 1 | -1;
      readonly segs: readonly WaitSeg[];
      readonly ms: number;
    };

/** A part of the wait bar (0..1 along it). */
export interface WaitSeg {
  readonly a: number;
  readonly b: number;
  readonly slow: boolean;
}

/** Wait bar length per second of wait, in torso lengths (0.25 s = 1 torso). */
export const WAIT_BAR_PER_S = 4;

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
/** Degrees of back lean drawn from the back limit (the wedge stays narrow). */
export const BACK_SPAN = 30;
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

/**
 * Where the knee is when its angle is `deg`: the ankle A planted, the hip on
 * the ankle → hip line, the knee forward of that line (toward facing `f`).
 */
export function kneeAt(A: Pt, H: Pt, K: Pt, deg: number, f: 1 | -1): Pt {
  const la = len(sub(K, A));
  const lb = len(sub(H, K));
  const u = unit(sub(H, A));
  // The normal (−u.y, u.x) × side points toward facing.
  const side = -u.y * f >= 0 ? 1 : -1;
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
    Partial<
      Pick<ShotKeyframes, "points" | "legDrive" | "keyframes" | "ballRise">
    >,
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
  // The hand checks' unit (D38): the player's own arm.
  const arm = shot.lengths.arm ?? null;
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
      if (z.kind === "wait")
        return { ...z, at: toLm(z.at), length: z.length / xs };
      if (z.kind === "wedge") return { kind: "wedge", pts: z.pts.map(toLm) };
      if (z.kind === "ghost")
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
  const hp = J.hip;
  const band = (c: OverlayCheck): [number, number] =>
    c.ideal ? [c.ideal[0], c.ideal[1]] : [c.passMin, c.passMax];
  const find = (id: CheckId) => checks.find((c) => c.check === id);
  /** A box from x / y ranges (padded away from `avoid` when tiny). */
  const rect = (
    xs: readonly [number, number],
    ys: readonly [number, number],
    avoid: Pt | null,
  ): Zone =>
    boxOf(
      [
        { x: Math.min(...xs), y: Math.min(...ys) },
        { x: Math.max(...xs), y: Math.max(...ys) },
      ],
      "box",
      avoid,
    );
  /** [ref + lo, ref + hi] forward of `ref` (torso units → frame). */
  const across = (ref: number, [a, b]: [number, number], unit: number) =>
    [ref + f * a * unit, ref + f * b * unit] as [number, number];
  /** Heights [lo, hi] above `ref` (torso units → frame y). */
  const upFrom = (ref: number, [a, b]: [number, number], unit: number) =>
    [ref - b * unit, ref - a * unit] as [number, number];

  // Every zone is a box where that joint should be (D37).

  // The hand: height from hand height (vs the hips at Load / Rise, the head
  // at Set point / Release) or hand reach (vs the shoulder, Finish); how far
  // in front from ball close (vs the hips) or hand forward (vs the head, the
  // shoulder at Finish). With only one of them, a band across the other.
  let handZone: Zone | null = null;
  {
    const hh = find("hand_height");
    const reach = find("hand_reach");
    const bc = find("ball_close");
    const hf = find("hand_forward");
    if (wr && arm && (hh || reach || bc || hf)) {
      let ys: [number, number] = [wr.y - 0.25 * arm, wr.y + 0.25 * arm];
      const yRef = hh ? (early(hh.keyframe) ? hc : J.head) : reach ? sh : null;
      const yc = hh ?? reach;
      if (yc && yRef) ys = upFrom(yRef.y, band(yc), arm);
      let xs: [number, number] = [wr.x - 0.25 * arm, wr.x + 0.25 * arm];
      const xRef = bc
        ? hc
        : hf
          ? hf.keyframe === "release"
            ? sh
            : J.head
          : null;
      const xc = bc ?? hf;
      if (xc && xRef) xs = across(xRef.x, band(xc), arm);
      handZone = rect(xs, ys, wr);
    }
  }

  // The elbow: the upper arm's angle (0° down, 90° forward, 180° up), drawn
  // at the player's own upper arm length: the elbow positions the band
  // allows (D38).
  let elbowZone: Zone | null = null;
  {
    const lift = find("elbow_lift");
    if (lift && el && sh) {
      const L = len(sub(el, sh));
      const [lo, hi] = band(lift);
      if (L > 0)
        elbowZone = boxOf(
          steps(Math.max(lo, -180), Math.min(hi, 180)).map((deg) => ({
            x: sh.x + f * L * Math.sin((deg * Math.PI) / 180),
            y: sh.y + L * Math.cos((deg * Math.PI) / 180),
          })),
          "box",
          el,
        );
    }
  }

  // The hips: across from hips over knees (behind / over the knee), up and
  // down from the leg drive (the hip heights its band allows).
  const hk = find("hips_over_knees");
  const ld = find("leg_drive");
  const scale = shot.legDrive ?? null;
  let hipZone: Zone | null = null;
  if (hp && thigh && (hk || ld)) {
    let xs: [number, number] = [hp.x - 0.2 * thigh, hp.x + 0.2 * thigh];
    if (hk && kn) xs = across(kn.x, band(hk), thigh);
    let ys: [number, number] = [hp.y - 0.2 * thigh, hp.y + 0.2 * thigh];
    if (ld && kn && an && scale && scale.signal === "ratio") {
      const leg = len(sub(hp, kn)) + len(sub(kn, an));
      const [a, b] = band(ld).map((d) => an.y - legHeightAt(scale, d) * leg);
      ys = [Math.min(a!, b!), Math.max(a!, b!)];
    }
    hipZone = rect(xs, ys, hp);
  }

  for (const c of checks) {
    const [zMin, zMax] = band(c);
    switch (c.check) {
      case "hand_height":
      case "hand_reach":
      case "ball_close":
      case "hand_forward":
        put(c, "wrist", wr, handZone, []);
        break;
      case "elbow_lift":
        put(c, "elbow", el, elbowZone, [sh, el]);
        break;
      case "elbow_bend":
        // Style since D37 (the elbow's position covers it): no dot.
        put(c, null, null, null, []);
        break;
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
      case "knee_bend": {
        // Where the knee would be: the foot planted, the hips dropping on the
        // ankle → hip line, the knee coming forward as it bends.
        const label =
          (c.score ?? 0) > 0
            ? c.value !== undefined && c.value !== null && c.value < c.passMin
              ? "knees too bent"
              : "knees too straight"
            : undefined;
        const zone =
          kn && hp && an
            ? boxOf(
                steps(zMin, zMax).map((d) => kneeAt(an, hp, kn, d, f)),
                "box",
                kn,
              )
            : null;
        put(c, "knee", kn, zone, [hp, kn, an], label);
        break;
      }
      case "back": {
        // Where the shoulders would be: leaning from the hips through the
        // band (at most BACK_SPAN wide).
        let zone: Zone | null = null;
        if (hc && sc) {
          const R = len(sub(sc, hc));
          const lo = Math.max(zMin, -90);
          const hi = Math.min(zMax, lo + BACK_SPAN, 90);
          const pts = steps(lo, hi).map((deg) => ({
            x: hc.x + f * R * Math.sin((deg * Math.PI) / 180),
            y: hc.y - R * Math.cos((deg * Math.PI) / 180),
          }));
          zone = boxOf(pts, "box", sc);
        }
        put(c, "shoulders", sc, zone, [hc, sc]);
        break;
      }
      case "load_depth": {
        // How low the hips may sit: a band of hip heights above the ankle,
        // as shares of the leg length at Load.
        let zone: Zone | null = null;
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
      case "hips_over_knees":
        put(c, "hip", hp, hipZone, [hp, kn]);
        break;
      case "leg_drive": {
        // Hips still going down (below the limit): an arrow down at the hip.
        // Otherwise the hips' box (the hip heights the band allows).
        const v = c.value ?? null;
        const failing = (c.score ?? 0) > 0;
        const dropping = hp && failing && v !== null && v < c.passMin && thigh;
        const zone: Zone | null = dropping
          ? { kind: "arrows", at: hp, size: 0.6 * thigh }
          : hipZone;
        const label =
          failing && v !== null && v > c.passMax
            ? "legs too straight"
            : undefined;
        put(c, "hip", hp, zone, [hp, kn, an], label);
        break;
      }
      case "hold":
        put(c, null, null, null, []);
        break;
      case "ball_wait": {
        // A bar above and in front of the hand: Set point → the release
        // starting, red where the ball barely rose (D39). The circle sits
        // at its end, so it doesn't stack with the hand's circles.
        if (!wr || !torso) {
          put(c, null, null, null, []);
          break;
        }
        const from = shot.keyframes?.arrival ?? null;
        const to = shot.keyframes?.setPoint ?? null;
        const rise = shot.ballRise ?? null;
        /** Seconds at a source frame, from the stored rise (null: none). */
        const timeOf = (fr: number): number | null => {
          if (!rise?.times || rise.frames.length < 2) return null;
          const { frames: F, times: T } = rise;
          let i = F.findIndex((x) => x >= fr);
          if (i <= 0) i = i < 0 ? F.length - 1 : 1;
          const u = (fr - F[i - 1]!) / (F[i]! - F[i - 1]! || 1);
          return T[i - 1]! + u * (T[i]! - T[i - 1]!);
        };
        const ta = from === null ? null : timeOf(from);
        const tb = to === null ? null : timeOf(to);
        const secs = ta !== null && tb !== null && tb > ta ? tb - ta : 0;
        const length = secs * WAIT_BAR_PER_S * torso;
        const segs: WaitSeg[] = [];
        if (rise && length > 0 && from !== null && to !== null) {
          const { frames, speeds } = rise;
          const speedAt = (fr: number): number | null => {
            let i = frames.findIndex((x) => x >= fr);
            if (i < 0) i = frames.length - 1;
            if (i === 0) return speeds[0] ?? null;
            const a = frames[i - 1]!;
            const b = frames[i]!;
            const va = speeds[i - 1];
            const vb = speeds[i];
            if (va == null || vb == null) return va ?? vb ?? null;
            const u = b > a ? (fr - a) / (b - a) : 0;
            return va + u * (vb - va);
          };
          const N = 24;
          for (let i = 0; i < N; i++) {
            const v = speedAt(from + ((i + 0.5) / N) * (to - from));
            const slow = v !== null && v < rise.moving;
            const last = segs[segs.length - 1];
            if (last && last.slow === slow)
              segs[segs.length - 1] = { ...last, b: (i + 1) / N };
            else segs.push({ a: i / N, b: (i + 1) / N, slow });
          }
        }
        const at = { x: wr.x + f * 0.25 * torso, y: wr.y - 0.4 * torso };
        const dot = { x: at.x + f * (length + 0.18 * torso), y: at.y };
        put(
          c,
          null,
          dot,
          {
            kind: "wait",
            at,
            length,
            dir: f > 0 ? 1 : -1,
            segs,
            ms: c.value ?? 0,
          },
          [],
        );
        break;
      }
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
  | { kind: "arrows"; at: Pt; size: number }
  | {
      kind: "wait";
      at: Pt;
      len: number;
      dir: 1 | -1;
      segs: readonly WaitSeg[];
      ms: number;
    };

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
  // Arrows carry their own direction, the wait bar is its own picture: no pointer.
  if (z.kind === "arrows" || z.kind === "wait") return null;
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
