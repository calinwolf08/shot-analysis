"""
Movement feature mining (docs/movement-analysis.md), offline analysis only.

Step 1: a per-shot table of candidate movement features (angles, speeds,
peak timing, kinetic-chain lags, leg/arm ratios, wrist path shape,
smoothness, knee-elbow coordination) for every cached validation shot,
with a reliability screen (how much a feature varies within a player vs
between players).

Shots and keyframes come from reference-data/metric-cache.json (the app's
own keyframes); poses from each source's poses.json. 2D, side-on: x is
scaled to true aspect, flipped so +x is the way the player faces, and
lengths are in torso lengths. Time is a % of the shot: Load (0 %) to
Release (100 %), the app's keyframes.

    python3 scripts/analysis/movement_features.py   # writes out/features.json
"""
import json, math, os, sys
import numpy as np
from scipy.signal import savgol_filter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "reference-data", "out", "movement")

IDX = {
    "nose": 0,
    "shoulder": {"left": 11, "right": 12},
    "elbow": {"left": 13, "right": 14},
    "wrist": {"left": 15, "right": 16},
    "index": {"left": 19, "right": 20},
    "hip": {"left": 23, "right": 24},
    "knee": {"left": 25, "right": 26},
    "ankle": {"left": 27, "right": 28},
    "toe": {"left": 31, "right": 32},
}

# Player ratings (user, D28): band pros and Curry good, the comparison pros OK, Ben bad.
RATING = {
    "Stephen Curry": 2, "Buddy Hield": 2, "Damian Lillard": 2, "Duncan Robinson": 2,
    "JJ Redick": 2, "Kevin Durant": 2, "Klay Thompson": 2, "Anthony Edwards": 2,
    "Luka Doncic": 1, "Victor Wembanyama": 1, "Russell Westbrook": 1, "LeBron James": 1,
    "Ben Simmons": 0,
}


def angle(a, b, c):
    """Angle at b (degrees), arrays of shape (n, 2)."""
    v1 = a - b
    v2 = c - b
    cos = (v1 * v2).sum(1) / (np.linalg.norm(v1, axis=1) * np.linalg.norm(v2, axis=1) + 1e-9)
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def smooth(x, win=5):
    if len(x) < win:
        return x
    return savgol_filter(x, win, 2)


def deriv(x, t):
    return np.gradient(x, t)


def load_sources():
    cache = json.load(open(os.path.join(ROOT, "reference-data", "metric-cache.json")))
    manifest = json.load(open(os.path.join(ROOT, "reference-data", "fault-clips", "manifest.json")))
    faults = {c["clip"]: c["fault"] for c in manifest["clips"]}
    for key, src in cache["sources"].items():
        if not src["shots"]:
            continue
        poses = json.load(open(os.path.join(ROOT, key, "poses.json")))
        yield key, src["shots"], poses, faults


def shot_frames(shot, poses, rebased, pad_before=12, pad_after=8):
    """The shot's frames, keyframe index space (rebased: landmark frames only)."""
    k = shot["keyframes"]["keyframes"]
    lo = int(math.floor(k["load"])) - pad_before
    hi = int(math.ceil(k["release"])) + pad_after
    if rebased:
        lm = [f for f in poses["frames"] if f.get("landmarks")]
        idx = {i: f for i, f in enumerate(lm)}
    else:
        idx = {f["frameIndex"]: f for f in poses["frames"] if f.get("landmarks")}
    frames = [(i, idx[i]) for i in range(lo, hi + 1) if i in idx]
    return frames


def signals(shot, poses, frames):
    kf = shot["keyframes"]
    aspect = poses["width"] / poses["height"]
    shoot = kf["shootingSide"]
    near = kf["nearSide"]
    face = 1 if kf.get("facing", 1) >= 0 else -1
    pos = np.array([i for i, _ in frames], float)
    t = np.array([f["timestamp"] for _, f in frames], float)
    if t.max() < 1000 and len(t) > 30:  # seconds → ms
        t = t * 1000

    def P(name, side=None):
        i = IDX[name] if side is None else IDX[name][side]
        xy = np.array([[f["landmarks"][i]["x"] * aspect * face, -f["landmarks"][i]["y"]] for _, f in frames])
        return xy

    sh, el, wr, ix = P("shoulder", shoot), P("elbow", shoot), P("wrist", shoot), P("index", shoot)
    hip, kn, an, toe = P("hip", near), P("knee", near), P("ankle", near), P("toe", near)
    shn = P("shoulder", near)
    torso = np.median(np.linalg.norm(shn - hip, axis=1))
    vis_arm = np.array([[f["landmarks"][IDX[j][shoot]].get("visibility", 1) for j in ("elbow", "wrist")] for _, f in frames]).min(1)
    up = np.array([0.0, 1.0])
    s = {
        "knee": angle(hip, kn, an),
        "hipAng": angle(shn, hip, kn),
        "ankle": angle(kn, an, toe),
        "trunk": np.degrees(np.arctan2(shn[:, 0] - hip[:, 0], shn[:, 1] - hip[:, 1])),  # + = leaning forward
        "shoulderFlex": angle(hip, sh, el),
        "elbow": angle(sh, el, wr),
        "wristAng": angle(el, wr, ix),
        "wristX": (wr[:, 0] - sh[:, 0]) / torso,  # + = in front of the shoulder
        "wristY": (wr[:, 1] - sh[:, 1]) / torso,  # + = above the shoulder
        "hipY": (hip[:, 1] - an[:, 1]) / torso,
        "headY": (P("nose")[:, 1] - an[:, 1]) / torso,
        "forearm": np.degrees(np.arctan2(wr[:, 0] - el[:, 0], wr[:, 1] - el[:, 1])),  # 0 = wrist over elbow, + = ahead
    }
    s = {k: smooth(v) for k, v in s.items()}
    v = {k: deriv(x, t) * 1000 for k, x in s.items()}  # per second
    return pos, t, s, v, torso, vis_arm


def at(pos, x, p):
    """Value of signal x at keyframe position p (interpolated)."""
    return float(np.interp(p, pos, x))


def pct(p, k):
    return (p - k["load"]) / max(1e-6, k["release"] - k["load"]) * 100


def features(shot, pos, t, s, v, k):
    f = {}
    span_ms = float(np.interp(k["release"], pos, t) - np.interp(k["load"], pos, t))
    f["dur.load_release_ms"] = span_ms
    win = (pos >= k["load"] - 3) & (pos <= k["release"] + 3)
    wpos = pos[win]

    def peak(name, sign=1, lo=None, hi=None):
        m = win.copy()
        if lo is not None:
            m &= pos >= lo
        if hi is not None:
            m &= pos <= hi
        if m.sum() < 2:
            return float("nan"), float("nan")
        x = v[name][m] * sign
        i = int(np.argmax(x))
        # Parabolic refinement of the peak time.
        p = pos[m][i]
        if 0 < i < len(x) - 1:
            a, b, c = x[i - 1], x[i], x[i + 1]
            d = a - 2 * b + c
            if d != 0:
                p = p + 0.5 * (a - c) / d
        return float(x[i]), float(pct(p, k))

    # Keyframe values.
    for kn in ("load", "rise", "setPoint", "release"):
        if k.get(kn) is None:
            continue
        for sig in ("knee", "hipAng", "trunk", "shoulderFlex", "elbow", "wristX", "wristY"):
            f[f"pos.{sig}@{kn}"] = at(pos, s[sig], k[kn])
    # Peak speeds and their timing (% of shot).
    peaks = {
        "knee": ("knee", 1),
        "hip": ("hipAng", 1),
        "ankle": ("ankle", 1),
        "hipRise": ("hipY", 1),
        "shoulder": ("shoulderFlex", 1),
        "elbow": ("elbow", 1),
        "wristUp": ("wristY", 1),
        "wristFwd": ("wristX", 1),
        "wristSnap": ("wristAng", -1),
    }
    pk = {}
    for name, (sig, sign) in peaks.items():
        val, when = peak(sig, sign)
        pk[name] = when
        f[f"speed.{name}"] = val
        f[f"time.{name}"] = when
    # Kinetic-chain lags (% of shot): later segment minus earlier.
    for a, b in [("knee", "elbow"), ("hip", "elbow"), ("knee", "hip"), ("knee", "shoulder"),
                 ("shoulder", "elbow"), ("elbow", "wristSnap"), ("hipRise", "wristUp"), ("knee", "wristUp"),
                 ("ankle", "elbow")]:
        f[f"lag.{a}->{b}"] = pk[b] - pk[a]
        f[f"lagms.{a}->{b}"] = (pk[b] - pk[a]) / 100 * span_ms
    # Proximal → distal order: Kendall tau of peak order vs hip<knee<shoulder<elbow<wrist.
    chain = ["hip", "knee", "shoulder", "elbow", "wristSnap"]
    times = [pk[c] for c in chain]
    conc = disc = 0
    for i in range(len(chain)):
        for j in range(i + 1, len(chain)):
            d = times[j] - times[i]
            conc += d > 0
            disc += d < 0
    f["chain.order_tau"] = (conc - disc) / max(1, conc + disc)
    # Leg vs arm contribution.
    f["ratio.knee/elbow_speed"] = f["speed.knee"] / max(1e-6, f["speed.elbow"])
    f["ratio.hipRise/wristUp_speed"] = f["speed.hipRise"] / max(1e-6, f["speed.wristUp"])
    m = win
    rom = lambda sig: float(s[sig][m].max() - s[sig][m].min())
    for sig in ("knee", "hipAng", "ankle", "shoulderFlex", "elbow", "trunk"):
        f[f"rom.{sig}"] = rom(sig)
    f["ratio.knee/elbow_rom"] = f["rom.knee"] / max(1e-6, f["rom.elbow"])
    # Overlap: share of the elbow's extension (load → release) done while the knee is still extending.
    lr = (pos >= k["load"]) & (pos <= k["release"] + 2)
    ve = np.clip(v["elbow"][lr], 0, None)
    vk = v["knee"][lr]
    f["coord.elbow_ext_during_knee_ext"] = float((ve * (vk > 20)).sum() / max(1e-6, ve.sum()))
    # Cross-correlation lag between knee and elbow extension speed (% of shot).
    a = np.clip(v["knee"][win], 0, None)
    b = np.clip(v["elbow"][win], 0, None)
    if a.std() > 0 and b.std() > 0:
        a = (a - a.mean()) / a.std()
        b = (b - b.mean()) / b.std()
        lags = range(-len(a) // 2, len(a) // 2 + 1)
        cc = [np.mean(a[max(0, -l):len(a) - max(0, l)] * b[max(0, l):len(b) - max(0, -l)]) if len(a) - abs(l) > 3 else -9 for l in lags]
        best = list(lags)[int(np.argmax(cc))]
        frame_pct = 100 / max(1e-6, k["release"] - k["load"])
        f["coord.xcorr_knee->elbow"] = best * frame_pct
        f["coord.xcorr_knee->elbow_r"] = float(max(cc))
    # How far the legs have straightened when the elbow is half way through its
    # extension (set point → release): 1 = legs done before the arm goes ("L"
    # on the knee-elbow plot), lower = legs and arm together.
    sp = (pos >= k["setPoint"] - 2) & (pos <= k["release"] + 3)
    if sp.sum() >= 3:
        e0, e1 = at(pos, s["elbow"], k["setPoint"]), s["elbow"][sp].max()
        half = e0 + 0.5 * (e1 - e0)
        idx = np.where(sp & (s["elbow"] >= half))[0]
        if len(idx):
            ph = pos[idx[0]]
            kmin = s["knee"][(pos >= k["load"] - 3) & (pos <= k["setPoint"])].min()
            kmax = s["knee"][win].max()
            f["coord.legs_done_at_half_elbow"] = float((at(pos, s["knee"], ph) - kmin) / max(1e-6, kmax - kmin))
            f["coord.knee_at_half_elbow"] = at(pos, s["knee"], ph)
    # Knee-elbow coupling: correlation of the two angles over load → release.
    kk, ee = s["knee"][lr], s["elbow"][lr]
    f["coord.knee_elbow_corr"] = float(np.corrcoef(kk, ee)[0, 1]) if kk.std() > 0 and ee.std() > 0 else float("nan")
    # Wrist path (relative to the shoulder), rise start (load) → release.
    rr = (pos >= k["load"]) & (pos <= k["release"])
    wx, wy = s["wristX"][rr], s["wristY"][rr]
    if len(wx) >= 3:
        seg = np.hypot(np.diff(wx), np.diff(wy))
        chord = math.hypot(wx[-1] - wx[0], wy[-1] - wy[0])
        f["path.straightness"] = chord / max(1e-6, seg.sum())
        f["path.max_forward"] = float(wx.max())
        f["path.min_forward"] = float(wx.min())
        f["path.forward_range"] = float(wx.max() - wx.min())
        # Signed area between the path and its chord (+ = bows forward).
        cx, cy = wx[-1] - wx[0], wy[-1] - wy[0]
        n = math.hypot(cx, cy) or 1
        dev = ((wx - wx[0]) * cy - (wy - wy[0]) * cx) / n
        f["path.bow"] = float(dev[np.argmax(np.abs(dev))])
        f["path.chord_angle"] = math.degrees(math.atan2(cx, cy))  # 0 = straight up, + = forward
    # Release direction: wrist velocity direction at release (0 = up, + = forward).
    vx = at(pos, v["wristX"], k["release"])
    vy = at(pos, v["wristY"], k["release"])
    f["path.release_dir"] = math.degrees(math.atan2(vx, vy))
    f["path.setpoint_to_release_dir"] = math.degrees(math.atan2(
        at(pos, s["wristX"], k["release"]) - at(pos, s["wristX"], k["setPoint"]),
        at(pos, s["wristY"], k["release"]) - at(pos, s["wristY"], k["setPoint"])))
    # Smoothness: wrist lift speed surges (local maxima > 30 % of the peak), normalized jerk.
    wv = v["wristY"][rr]
    if len(wv) >= 3:
        pkv = wv.max()
        surges = [i for i in range(1, len(wv) - 1) if wv[i] > wv[i - 1] and wv[i] >= wv[i + 1] and wv[i] > 0.3 * pkv]
        f["smooth.wrist_surges"] = float(len(surges))
        sp = np.hypot(v["wristX"][rr], v["wristY"][rr])
        tt = t[rr] / 1000
        if len(sp) >= 4:
            jerk = np.gradient(np.gradient(sp, tt), tt)
            dur = tt[-1] - tt[0]
            f["smooth.norm_jerk"] = float(np.log(np.sqrt(0.5 * np.trapezoid(jerk ** 2, tt) * dur ** 5 / max(1e-6, (np.trapezoid(sp, tt)) ** 2))))
    # Energy-transfer candidates (docs/movement-analysis.md, "Efficiency").
    # Continuous lift: the slowest upward wrist speed between the lift getting
    # going (first reaching 30 % of its peak after Load) and Release, as a
    # share of the peak. 1 = never slows, 0 = stalls, < 0 = drops back.
    lift = (pos >= k["load"]) & (pos <= k["release"])
    wv = v["wristY"]
    if lift.sum() >= 3:
        pkv = wv[lift].max()
        go = np.where(lift & (wv >= 0.3 * pkv))[0]
        if len(go) and pkv > 0:
            seg = (pos >= pos[go[0]]) & (pos <= k["release"])
            f["eff.lift_continuity"] = float(wv[seg].min() / pkv)
    # Body still rising at Release: hip upward speed at Release as a share of
    # its peak (+ = legs still pushing, 0 = top of the rise, < 0 = falling).
    hpk = v["hipY"][win].max()
    if hpk > 0:
        f["eff.hip_rise_at_release"] = at(pos, v["hipY"], k["release"]) / hpk
    # Forearm under the ball: forearm angle from vertical when the elbow
    # straightens fastest (0 = wrist straight above the elbow, + = wrist ahead).
    pe = (pos >= k["setPoint"] - 2) & (pos <= k["release"] + 2)
    if pe.sum() >= 2:
        ie = np.where(pe)[0][int(np.argmax(v["elbow"][pe]))]
        f["eff.forearm_tilt_at_peak_elbow"] = float(s["forearm"][ie])
        f["eff.forearm_tilt_at_release"] = at(pos, s["forearm"], k["release"])
    # Dip: hip drop before load, and wrist dip below its setup height.
    f["dip.hip_drop"] = float(at(pos, s["hipY"], pos[0]) - at(pos, s["hipY"], k["load"]))
    return f


def main():
    os.makedirs(OUT, exist_ok=True)
    rows = []
    curves = []
    for key, shots, poses, faults in load_sources():
        rebased = "fault-clips" in key
        for shot in shots:
            frames = shot_frames(shot, poses, rebased)
            if len(frames) < 12:
                continue
            k = shot["keyframes"]["keyframes"]
            pos, t, s, v, torso, vis_arm = signals(shot, poses, frames)
            f = features(shot, pos, t, s, v, k)
            clip = key.split("/")[-1]
            group = shot["group"]
            if group == "pro" and shot.get("inBands") is False:
                group = "comparison"
            elif group == "pro":
                group = "band"
            row = {
                "id": shot["id"], "player": shot["player"], "group": group,
                "fault": shot.get("fault") or (faults.get(clip) if group == "fault-clip" else None),
                "clip": clip, "source": key,
                "rating": RATING.get(shot["player"]),
                "angle": (shot["keyframes"].get("view") or {}).get("angle"),
                "armVisMin": float(vis_arm.min()),
                **f,
            }
            rows.append(row)
            # Time-normalized curves (−30 % … 130 % of the shot) for the PCA / plots.
            grid = np.linspace(-30, 130, 81)
            p = np.array([pct(x, k) for x in pos])
            curves.append({
                "id": shot["id"], "player": shot["player"], "group": group, "fault": row["fault"],
                "rating": row["rating"],
                "grid": grid.tolist(),
                "s": {n: np.interp(grid, p, x, left=np.nan, right=np.nan).tolist() for n, x in s.items()},
                "v": {n: np.interp(grid, p, x, left=np.nan, right=np.nan).tolist() for n, x in v.items()},
            })
    json.dump(rows, open(os.path.join(OUT, "features.json"), "w"), allow_nan=True)
    json.dump(curves, open(os.path.join(OUT, "curves.json"), "w"), allow_nan=True)
    print(f"{len(rows)} shots, {len(rows[0]) - 9} features → {OUT}")


if __name__ == "__main__":
    main()
