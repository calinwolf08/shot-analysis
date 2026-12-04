"""Screenshot sheet for one coach target (docs/feedback-v2-plan.md, Phase 2).

Every reference shot with video (approved pros, side-on youth shots), sorted
by the measure's value, at the frame the measure is read at, with the
measured joints drawn. Lines between tiles mark the target's edges; shots
outside are framed red, inside green, unscored/rejected grey.

  python3 scripts/coach-sheets/sheet.py <spec.json> <out.png>

spec: {"title", "value": "checks.release.back" |
 "sequencing.seq.release" | "faults.head_drift", "frame": "checkFrames.release.back"
 | "keyframes.release" | "kneesDeepestFrame" | "seq.release.hand" | "faults.head_drift.to",
 "joints": [[12,24], ...], "min": n|null, "max": n|null, "fmt": "{:.2f}",
 "nose": true (draw the nose, the hand height reference)}
Specs for the coach targets: scripts/coach-sheets/specs/ (docs/coach-targets.md).
Video paths in reference-data/coach-reference.json; the youth clip's video is
local only (VIDEO_YOUTH env var).
"""
import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

spec = json.load(open(sys.argv[1])); out = sys.argv[2]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
shots = json.load(open(os.path.join(ROOT, "reference-data/coach-reference.json")))["shots"]
YOUTH = os.environ.get("VIDEO_YOUTH")
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 14)
B = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 17)
TW, TH = 180, 240

def get(s, path):
    if path.startswith("sequencing."):
        c = s["sequencing"]["checks"][path[len("sequencing."):]]
        return c["offsetMs"]
    if path.startswith("seq."):
        cid, which = path.rsplit(".", 1)
        return s["sequencing"]["checks"][cid][which + "Frame"]
    cur = s
    parts = path.split(".")
    if parts[0] in ("checks", "checkFrames"):
        return s[parts[0]].get(".".join(parts[1:]))
    if parts[0] == "faults":
        f = s["faults"][parts[1]]
        return f["value"] if len(parts) == 2 else f[parts[2]]
    for p in parts:
        cur = cur.get(p) if isinstance(cur, dict) else None
    return cur

def video(s):
    if s["source"] == "youth": return YOUTH
    return os.path.join(ROOT, s["video"]) if s["video"] else None

poses = {}
def tile(s, frame, val, status):
    P = poses.setdefault(s["clip"], json.load(open(os.path.join(ROOT, s["clip"], "poses.json"))))
    W, H = s["width"], s["height"]; fi = max(0, min(len(P["frames"]) - 1, int(round(frame))))
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{(fi + 0.5) / s['fps']:.3f}", "-i", video(s), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    im = Image.frombytes("RGB", (W, H), raw[: W * H * 3]); d = ImageDraw.Draw(im)
    lm = P["frames"][fi]["landmarks"]
    mirror = s["shootingHand"] == "left"
    if lm:
        for seg in spec["joints"]:
            pts = []
            for j in seg:
                if mirror and 11 <= j <= 32: j = j - 1 if j % 2 == 0 else j + 1
                if mirror and j in (7, 8): j = 15 - j
                pts.append((lm[j]["x"] * W, lm[j]["y"] * H))
            d.line(pts, fill=(255, 220, 0), width=max(3, W // 220))
            for p in pts: d.ellipse([p[0] - 5, p[1] - 5, p[0] + 5, p[1] + 5], fill=(255, 220, 0))
        vis = [l for l in lm[:29] if l["visibility"] > 0.3] + [lm[i] for i in (15, 16, 27, 28)]
        xs = [l["x"] * W for l in vis]; ys = [l["y"] * H for l in vis]
        if spec.get("nose"):
            n = (lm[0]["x"] * W, lm[0]["y"] * H); r = max(5, W // 250)
            d.ellipse([n[0] - r, n[1] - r, n[0] + r, n[1] + r], fill=(0, 220, 255))
        # Headroom above the body for the ball and the raised arm.
        span = max(ys) - min(ys)
        cx = (min(xs) + max(xs)) / 2; cy = (min(ys) + max(ys)) / 2 - 0.12 * span; h = span * 1.4
        w = h * TW / TH
        im = im.crop((int(cx - w / 2), int(cy - h / 2), int(cx + w / 2), int(cy + h / 2)))
    im = im.resize((TW, TH)); d = ImageDraw.Draw(im)
    col = {"in": (0, 170, 0), "out": (215, 0, 0), "none": (150, 150, 150)}[status]
    d.rectangle([0, 0, TW - 1, TH - 1], outline=col, width=5)
    for i, t in enumerate([s["id"], spec.get("fmt", "{:.2f}").format(val), f"f{fi}  {s['view']['angle'] or 0:.0f}°"]):
        d.text((6, 5 + 17 * i), t, fill="white", font=F, stroke_width=2, stroke_fill="black")
    return im

rows = []
for s in shots:
    if not video(s) or not s["view"]["accepted"]: continue
    v = get(s, spec["value"]); fr = get(s, spec["frame"])
    if v is None or fr is None: continue
    rows.append((v, s, fr))
rows.sort(key=lambda r: r[0])
lo, hi = spec.get("min"), spec.get("max")
tiles = []; marks = []
for i, (v, s, fr) in enumerate(rows):
    inside = (lo is None or v >= lo) and (hi is None or v <= hi)
    status = "none" if lo is None and hi is None else ("in" if inside else "out")
    tiles.append(tile(s, fr, v, status))
    if i + 1 < len(rows):
        nv = rows[i + 1][0]
        for e, name in ((lo, "min"), (hi, "max")):
            if e is not None and v < e <= nv: marks.append((i + 1, f"{name} {spec.get('fmt', '{:.2f}').format(e)}"))
cols = 8; GAP = 14
n = len(tiles); rws = (n + cols - 1) // cols
sheet = Image.new("RGB", (cols * (TW + GAP) + GAP, 56 + rws * (TH + GAP)), "white"); d = ImageDraw.Draw(sheet)
d.text((GAP, 8), spec["title"], fill="black", font=B)
edge = [f"min {lo}" if lo is not None else "", f"max {hi}" if hi is not None else ""]
d.text((GAP, 32), "Sorted by value. Target " + (" · ".join(e for e in edge if e) or "none (reference only)") + ".  Blue bar = a target edge between two shots.", fill=(60, 60, 60), font=F)
pos = lambda i: (GAP + (i % cols) * (TW + GAP), 56 + (i // cols) * (TH + GAP))
for i, t in enumerate(tiles): sheet.paste(t, pos(i))
for i, name in marks:
    x, y = pos(i); d.rectangle([x - GAP + 3, y, x - 3, y + TH], fill=(0, 90, 255))
sheet.save(out); print(out, sheet.size, f"{len(rows)} shots")
