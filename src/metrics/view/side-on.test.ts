import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";
import { computeShotKeyframes } from "../keyframes/measure";
import type { SignalFrame } from "../v3/signals";
import { checkSideOnView, viewWindow, type SideOnView } from "./side-on";

/**
 * The view check on real footage, judged by eye (review-to-confirm/view-check.png):
 * the multi-angle clip of one player from nine views, and every approved
 * pro shot.
 */
const R = path.resolve(__dirname, "../../../reference-data");
type Shot = {
  shotNumber: number;
  startFrame: number;
  endFrame: number;
  status?: string;
};
function verdicts(
  dir: string,
  hand: "left" | "right",
  keep: (s: Shot) => boolean,
): Map<number, SideOnView> {
  const read = (f: string) =>
    JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const P = read("poses.json") as {
    width: number;
    height: number;
    frames: SignalFrame[];
  };
  const out = new Map<number, SideOnView>();
  for (const s of (read("labels.json") as { shots: Shot[] }).shots) {
    if (!keep(s)) continue;
    const opts = { aspect: P.width / P.height, shootingHand: hand };
    const w = P.frames.slice(Math.max(0, s.startFrame - 45), s.endFrame + 11);
    const kf = computeShotKeyframes(w, opts);
    out.set(
      s.shotNumber,
      checkSideOnView(viewWindow(w, kf.keyframes.setPoint), opts),
    );
  }
  return out;
}

describe("view check: the multi-angle clip", () => {
  const v = verdicts(
    path.join(R, "view-tests/20231018_174116"),
    "right",
    () => true,
  );
  it("accepts the shooting-side views (1 and 8 side, 2 three-quarter front)", () => {
    for (const n of [1, 2, 8])
      expect(v.get(n)!.accepted, `shot ${n}`).toBe(true);
  });
  it("rejects the guide side (3, 4, 5), behind (6, 7) and front (9)", () => {
    for (const n of [3, 4, 5, 6, 7, 9]) {
      expect(v.get(n)!.accepted, `shot ${n}`).toBe(false);
    }
    // Behind reads 32–35°: the angle alone would pass it, the near arm doesn't.
    for (const n of [6, 7]) expect(v.get(n)!.reason).toBe("wrong-side");
  });
});

describe("view check: approved pro shots", () => {
  const players = fs.readdirSync(path.join(R, "players"));
  it("accepts every shot filmed from the shooting side; rejects those from the guide side", () => {
    const rejected: string[] = [];
    let n = 0;
    for (const p of players) {
      const hand = JSON.parse(
        fs.readFileSync(path.join(R, "players", p, "player.json"), "utf8"),
      ).shootingHand;
      for (const c of fs.readdirSync(path.join(R, "players", p))) {
        const dir = path.join(R, "players", p, c);
        if (!fs.existsSync(path.join(dir, "labels.json"))) continue;
        for (const [shot, r] of verdicts(
          dir,
          hand,
          (s) => s.status === "approved",
        )) {
          n++;
          if (!r.accepted) rejected.push(`${p} #${shot} ${r.reason}`);
        }
      }
    }
    expect(n).toBe(81);
    // Both face screen-left: a right-hander's guide arm is the near arm.
    // Wembanyama's whole clip is filmed from his left (guide) side.
    const wemby = [1, 2, 3, 6, 7, 10, 13, 15, 16, 17, 19].map(
      (k) => `victor-wembanyama #${k} wrong-side`,
    );
    expect(rejected.sort()).toEqual(
      [
        "anthony-edwards #2 wrong-side",
        "kevin-durant #4 wrong-side",
        ...wemby,
      ].sort(),
    );
  });
});

describe("view check: rules", () => {
  /** One frame: shoulders 0.2 apart on screen (~30° off side-on), arms' visibility given. */
  const frame = (shoot: number, guide: number, spread = 0.06): SignalFrame => {
    const lm = Array.from({ length: 33 }, () => ({
      x: 0.5,
      y: 0.5,
      visibility: 0.9,
    }));
    lm[11] = { x: 0.5 - spread, y: 0.3, visibility: 0.9 };
    lm[12] = { x: 0.5 + spread, y: 0.3, visibility: 0.9 };
    lm[23] = { x: 0.5 - spread * 0.6, y: 0.55, visibility: 0.9 };
    lm[24] = { x: 0.5 + spread * 0.6, y: 0.55, visibility: 0.9 };
    for (const i of [14, 16]) lm[i]!.visibility = shoot;
    for (const i of [13, 15]) lm[i]!.visibility = guide;
    return { frameIndex: 0, timestamp: 0, landmarks: lm } as SignalFrame;
  };
  const opts = { aspect: 1, shootingHand: "right" as const };
  it("needs the shooting arm clearly nearer", () => {
    expect(checkSideOnView([frame(0.95, 0.2)], opts).accepted).toBe(true);
    expect(checkSideOnView([frame(0.9, 0.85)], opts).reason).toBe("wrong-side");
    expect(checkSideOnView([frame(0.3, 0.95)], opts).reason).toBe("wrong-side");
  });
  it("rejects a camera too far round to the front", () => {
    const r = checkSideOnView([frame(0.95, 0.2, 0.15)], opts);
    expect(r.angle!).toBeGreaterThan(37);
    expect(r.reason).toBe("angle");
  });
  it("accepts when nothing can be measured", () => {
    expect(checkSideOnView([], opts).accepted).toBe(true);
  });
});
