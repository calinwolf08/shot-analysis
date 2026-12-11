"""
Movement feature screen (docs/movement-analysis.md), steps 1 and 3.

Reads reference-data/out/movement/features.json (movement_features.py) and
writes stats.json:
 - reliability: ICC(1) across players with 2+ shots (pros + youth), the
   within-player SD, and camera-angle sensitivity (within-player slope);
 - faults: for each fault clip, how far its reps sit from the pros and from
   my other clips (robust z: (value − median) / (1.4826 × MAD));
 - ratings: Spearman ρ of player means with the user's ratings
   (good 2 / OK 1 / bad 0), leave-one-player-out range, permutation p.
"""
import json, math, os, sys, random
import numpy as np
from scipy.stats import spearmanr

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "reference-data", "out", "movement")
META = {"id", "player", "group", "fault", "clip", "source", "rating", "angle", "armVisMin"}


def finite(x):
    return x is not None and isinstance(x, (int, float)) and math.isfinite(x)


def icc1(groups):
    groups = [np.array(g) for g in groups if len(g) >= 2]
    k = len(groups)
    if k < 3:
        return float("nan")
    N = sum(len(g) for g in groups)
    grand = np.concatenate(groups).mean()
    msb = sum(len(g) * (g.mean() - grand) ** 2 for g in groups) / (k - 1)
    msw = sum(((g - g.mean()) ** 2).sum() for g in groups) / (N - k)
    n0 = (N - sum(len(g) ** 2 for g in groups) / N) / (k - 1)
    return float((msb - msw) / (msb + (n0 - 1) * msw)) if msb + (n0 - 1) * msw > 0 else float("nan")


def robust(vals):
    v = np.array(vals)
    med = np.median(v)
    mad = 1.4826 * np.median(np.abs(v - med))
    return med, mad if mad > 0 else (v.std() or 1)


def main():
    rows = json.load(open(os.path.join(OUT, "features.json")))
    feats = [k for k in rows[0] if k not in META]
    pros = [r for r in rows if r["group"] in ("band", "comparison")]
    ref = [r for r in rows if r["group"] in ("band", "comparison", "youth")]
    mine = [r for r in rows if r["group"] == "fault-clip"]
    out = {"features": feats, "reliability": {}, "faults": {}, "ratings": {}}
    random.seed(1)
    np.random.seed(1)
    for f in feats:
        by = {}
        for r in ref:
            if finite(r.get(f)):
                by.setdefault(r["player"], []).append((r[f], r["angle"]))
        icc = icc1([[x for x, _ in g] for g in by.values()])
        within = [np.std([x for x, _ in g], ddof=1) for g in by.values() if len(g) >= 2]
        allv = [x for g in by.values() for x, _ in g]
        # Camera angle: within-player slope (each player centred).
        xs, ys = [], []
        for g in by.values():
            if len(g) < 2:
                continue
            a = np.array([y for _, y in g if y is not None], float)
            v = np.array([x for x, y in g if y is not None], float)
            if len(a) < 2:
                continue
            xs += list(a - a.mean())
            ys += list(v - v.mean())
        slope_t = float("nan")
        if len(xs) > 5 and np.std(xs) > 0:
            xs, ys = np.array(xs), np.array(ys)
            b = (xs * ys).sum() / (xs ** 2).sum()
            res = ys - b * xs
            se = math.sqrt((res ** 2).sum() / (len(xs) - 1) / (xs ** 2).sum())
            slope_t = float(b / se) if se > 0 else float("nan")
        out["reliability"][f] = {
            "icc": icc,
            "withinSD": float(np.median(within)) if within else float("nan"),
            "betweenSD": float(np.std([np.mean([x for x, _ in g]) for g in by.values()], ddof=1)) if len(by) > 2 else float("nan"),
            "median": float(np.median(allv)) if allv else float("nan"),
            "angleT": slope_t,
        }
        # Faults: each clip's reps vs pros (+youth) and vs my other clips.
        pv = [r[f] for r in ref if finite(r.get(f))]
        if len(pv) < 10:
            continue
        pm, ps = robust(pv)
        pmin, pmax = min(pv), max(pv)
        for clip in sorted({r["clip"] for r in mine}):
            reps = [r[f] for r in mine if r["clip"] == clip and finite(r.get(f))]
            others = [r[f] for r in mine if r["clip"] != clip and finite(r.get(f))]
            if not reps or len(others) < 4:
                continue
            om, os_ = robust(others)
            out["faults"].setdefault(clip, {})[f] = {
                "reps": reps,
                "zPro": [(x - pm) / ps for x in reps],
                "zMine": [(x - om) / os_ for x in reps],
                "outsidePros": all(x < pmin or x > pmax for x in reps),
                "outsideMine": all(x < min(others) or x > max(others) for x in reps),
            }
        # Ratings: player means vs rating.
        pl = {}
        for r in pros:
            if finite(r.get(f)) and r["rating"] is not None:
                pl.setdefault(r["player"], []).append(r[f])
        names = sorted(pl)
        if len(names) >= 8:
            x = np.array([np.mean(pl[n]) for n in names])
            y = np.array([next(r["rating"] for r in pros if r["player"] == n) for n in names])
            rho = spearmanr(x, y).statistic
            loo = [spearmanr(np.delete(x, i), np.delete(y, i)).statistic for i in range(len(names))]
            perm = [abs(spearmanr(x, np.random.permutation(y)).statistic) for _ in range(2000)]
            p = (1 + sum(q >= abs(rho) for q in perm)) / (1 + len(perm))
            # Without Ben (the only "bad"): good vs OK only.
            keep = [i for i, n in enumerate(names) if n != "Ben Simmons"]
            rho_nb = spearmanr(x[keep], y[keep]).statistic
            out["ratings"][f] = {
                "rho": float(rho), "looMin": float(np.nanmin(loo)), "looMax": float(np.nanmax(loo)),
                "p": float(p), "rhoNoBen": float(rho_nb), "n": len(names),
                "means": {n: float(np.mean(pl[n])) for n in names},
            }
    json.dump(out, open(os.path.join(OUT, "stats.json"), "w"), allow_nan=True)
    # Redundancy: each feature's largest |Spearman ρ| with an app check (all shots).
    cache = json.load(open(os.path.join(ROOT, "reference-data", "metric-cache.json")))
    checks = {(key, s["id"]): s["keyframes"]["checks"] for key, v in cache["sources"].items() for s in v["shots"]}
    std = ["load.load_depth", "load.hips_over_knees", "rise.ball_path", "arrival.leg_drive", "setPoint.hand_height",
           "setPoint.hold", "setPoint.leg_drive", "setPoint.elbow_bend", "release.elbow_bend", "release.back"]

    def chk(r, cid):
        m = checks[(r["source"], r["id"])].get(cid)
        return m["value"] if m and m.get("reliable") else None

    red = {}
    for f in feats:
        best = (0.0, None)
        for cid in std:
            xy = [(r[f], chk(r, cid)) for r in rows if finite(r.get(f)) and chk(r, cid) is not None]
            if len(xy) > 20:
                rho = spearmanr(*zip(*xy)).statistic
                if abs(rho) > abs(best[0]):
                    best = (float(rho), cid)
        red[f] = best
    json.dump(red, open(os.path.join(OUT, "redundancy.json"), "w"))
    print("ok", len(feats))


if __name__ == "__main__":
    main()
