#!/usr/bin/env python3
"""Set the coach-target ranges that come from the range pros (D43).

    python3 scripts/pro-ranges.py [--dry-run]

Range pros = every pro whose player.json has no "bands": false. Each check's
0 zone is their 10th–90th percentile (25th–75th where the check says so),
with one vote per pro: each shot weighs 1 / that pro's shot count, so a pro
with 17 clips counts the same as one with 1. Values come from
reference-data/metric-cache.json (refresh it first: PLAYER_REPORT=<out.md>
npx vitest run player-report, from app/). Only checks whose reason names a
percentile are changed; the ramp, hand-set limits and other checks stay.
Then rebuild the targets: npm run targets:build:pros:keyframes.
"""
import collections
import json
import re
import sys

CACHE = "reference-data/metric-cache.json"
TARGETS = "reference-data/coach-targets.json"
DEGREES = ("knee_bend", "back", "elbow_lift")
# No upper limit: straighter legs at the finish are fine.
OPEN_MAX = {"release.knee_bend": 180}

OLD = re.compile(r"[Tt]he 0 zone = the pros' (\d+)th–(\d+)th percentile \([^)]*\)")
NEW = re.compile(r"[Tt]he 0 zone = the range pros' (\d+)th–(\d+)th percentile, one vote per pro \([^)]*\)")


def weighted_quantile(xs, q):
    """Same as src/pro-reference/build.ts weightedQuantile (Hazen positions)."""
    s = sorted(x for x in xs if x[1] > 0)
    if len(s) == 1:
        return s[0][0]
    total = sum(w for _, w in s)
    acc, pos = 0.0, []
    for _, w in s:
        pos.append((acc + w / 2) / total)
        acc += w
    if q <= pos[0]:
        return s[0][0]
    if q >= pos[-1]:
        return s[-1][0]
    for i in range(1, len(s)):
        if q <= pos[i]:
            t = (q - pos[i - 1]) / (pos[i] - pos[i - 1])
            return s[i - 1][0] + t * (s[i][0] - s[i - 1][0])
    return s[-1][0]


def main():
    dry = "--dry-run" in sys.argv
    cache = json.load(open(CACHE))
    shots = [
        s
        for src in cache["sources"].values()
        for s in src["shots"]
        if s.get("group") == "pro" and s.get("inBands", True)
    ]
    pros = sorted({s["player"] for s in shots})
    print(f"range pros ({len(pros)}): {', '.join(pros)}")
    doc = json.load(open(TARGETS))
    for key, c in doc["checks"].items():
        reason = c.get("reason", "")
        m = OLD.search(reason) or NEW.search(reason)
        if not m or c.get("hidden"):
            continue
        lo, hi = int(m[1]) / 100, int(m[2]) / 100
        rows = [
            (s["player"], s["keyframes"]["checks"][key]["value"])
            for s in shots
            if s["keyframes"]["checks"].get(key, {}).get("reliable")
        ]
        n = collections.Counter(p for p, _ in rows)
        xs = [(v, 1 / n[p]) for p, v in rows]
        deg = key.split(".")[1] in DEGREES
        rd = (lambda v: int(round(v))) if deg else (lambda v: round(v, 2))
        new_min = rd(weighted_quantile(xs, lo))
        new_max = OPEN_MAX.get(key, rd(weighted_quantile(xs, hi)))
        old = (c["passMin"], c["passMax"])
        phrase = (
            f"the 0 zone = the range pros' {m[1]}th–{m[2]}th percentile, one vote per pro "
            f"({len(n)} pros, {len(rows)} shots)"
        )
        reason = reason[: m.start()] + (phrase[0].upper() if reason[m.start()] == "T" else phrase[0]) + phrase[1:] + reason[m.end():]
        # Keep the value from before D43 (a rerun doesn't overwrite it).
        was = re.search(r" D43: was ([^ ]+) to ([^ ]+)\.$", reason)
        before = (was[1], was[2]) if was else tuple(str(v) for v in old)
        reason = re.sub(r" (D43: )?[Ww]as [^ ]+ to [^ ]+?( torso)?\.$", "", reason)
        if before != (str(new_min), str(new_max)):
            reason += f" D43: was {before[0]} to {before[1]}."
        c.update(passMin=new_min, passMax=new_max, reason=reason)
        print(f"{key:26s} {str(old):18s} -> ({new_min}, {new_max})  {len(n)} pros, {len(rows)} shots")
    if not dry:
        with open(TARGETS, "w") as f:
            json.dump(doc, f, indent=2, ensure_ascii=False)
            f.write("\n")


if __name__ == "__main__":
    main()
