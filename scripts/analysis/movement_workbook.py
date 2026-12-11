"""Writes docs/movement-features.xlsx from reference-data/out/movement (docs/movement-analysis.md)."""
import json, math, os
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.utils import get_column_letter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "reference-data", "out", "movement")
rows = json.load(open(os.path.join(OUT, "features.json")))
S = json.load(open(os.path.join(OUT, "stats.json")))
P = json.load(open(os.path.join(OUT, "pca.json")))
RED = json.load(open(os.path.join(OUT, "redundancy.json")))
META = ["id", "player", "group", "fault", "rating", "angle"]
FEATS = S["features"]
SIG = {"knee": "knee angle", "hipAng": "hip angle (shoulder-hip-knee)", "trunk": "trunk lean (+ forward)",
       "shoulderFlex": "shoulder angle (hip-shoulder-elbow)", "elbow": "elbow angle", "wristX": "wrist in front of shoulder (torso)",
       "wristY": "wrist above shoulder (torso)", "ankle": "ankle angle", "hip": "hip opening", "hipRise": "hips rising",
       "shoulder": "arm raising at the shoulder", "wristUp": "wrist rising", "wristFwd": "wrist moving forward",
       "wristSnap": "wrist flexing (snap)"}


def define(f):
    fam, rest = f.split(".", 1)
    if fam == "pos":
        sig, kf = rest.split("@")
        return f"{SIG.get(sig, sig)} at {kf}"
    if fam == "speed":
        return f"peak speed: {SIG.get(rest, rest)} (°/s, or torso lengths/s), Load−3 to Release+3 frames"
    if fam == "time":
        return f"when the {SIG.get(rest, rest)} speed peaks, % of shot (0 = Load, 100 = Release)"
    if fam in ("lag", "lagms"):
        a, b = rest.split("->")
        u = "% of shot" if fam == "lag" else "ms"
        return f"{SIG.get(b, b)} peak minus {SIG.get(a, a)} peak ({u}; + = {b} later)"
    if fam == "rom":
        return f"range of motion: {SIG.get(rest, rest)}, Load−3 to Release+3"
    return {
        "dur.load_release_ms": "Load → Release, ms",
        "chain.order_tau": "how close the speed peaks are to hip → knee → shoulder → elbow → wrist order (1 = exact, −1 = reversed)",
        "ratio.knee/elbow_speed": "peak knee speed ÷ peak elbow speed (leg vs arm contribution)",
        "ratio.hipRise/wristUp_speed": "peak hip rise speed ÷ peak wrist rise speed",
        "ratio.knee/elbow_rom": "knee range ÷ elbow range",
        "coord.elbow_ext_during_knee_ext": "share of the elbow's straightening done while the knee is still straightening",
        "coord.xcorr_knee->elbow": "lag (% of shot) that best lines up knee and elbow straightening speeds",
        "coord.xcorr_knee->elbow_r": "how well they line up at that lag",
        "coord.knee_elbow_corr": "correlation of knee and elbow angles, Load → Release (1 = move in lockstep)",
        "coord.legs_done_at_half_elbow": "how far the knee has straightened (0–1) when the elbow is half way through straightening",
        "coord.knee_at_half_elbow": "knee angle when the elbow is half way through straightening",
        "path.straightness": "wrist path Load → Release: straight-line distance ÷ path length",
        "path.max_forward": "wrist path: furthest in front of the shoulder (torso)",
        "path.min_forward": "wrist path: least in front of the shoulder (torso; − = behind)",
        "path.forward_range": "wrist path: forward range (torso)",
        "path.bow": "wrist path: biggest bulge off the straight line (+ = forward)",
        "path.chord_angle": "wrist path direction Load → Release (0 = straight up, + = forward)",
        "path.release_dir": "wrist moving direction at Release (0 = up, + = forward)",
        "path.setpoint_to_release_dir": "wrist direction Set point → Release (0 = up, + = forward)",
        "smooth.wrist_surges": "number of wrist lift speed surges (>30 % of peak), Load → Release",
        "smooth.norm_jerk": "log normalized jerk of wrist speed (higher = jerkier)",
        "dip.hip_drop": "hip drop into Load (torso)",
    }.get(f, f)


wb = Workbook()
H = Font(bold=True, color="FFFFFF")
HF = PatternFill("solid", fgColor="2A4F8F")


def header(ws, cols):
    ws.append(cols)
    for c in ws[1]:
        c.font = H
        c.fill = HF
        c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "B2"


ws = wb.active
ws.title = "Read me"
for line in [
    "Movement feature screen (docs/movement-analysis.md). Offline analysis: nothing here is in the app.",
    "",
    "Shots: every cached validation shot (approved pros, youth, my 7 fault clips; reference-data/metric-cache.json).",
    "Time: % of shot, 0 = the app's Load keyframe, 100 = Release. Lengths in torso lengths. 2D, side-on, 30 fps.",
    "",
    "Sheets",
    "  Features: one row per shot, one column per feature (definitions on the Screen sheet).",
    "  Screen: per feature: reliability (ICC: share of the variation that is between players, not shot to shot),",
    "    camera-angle sensitivity (within-player t; |t| ≥ 2 suspect), overlap with the app's checks (max |ρ|),",
    "    and correlation of player means with the ratings (good 2 / OK 1 / bad 0; 12 pros).",
    "  Faults: per fault clip, the features where both reps sit furthest from my other clips (robust z), and from the pros.",
    "  PCA: each shot's score on the 5 main components of the whole movement, and each component's ICC / rating ρ.",
    "",
    "Caution: 92 features × 12 rated players. 3 features reach p < 0.05 against the ratings; 4.6 would by chance alone.",
]:
    ws.append([line])
ws.column_dimensions["A"].width = 120

ws = wb.create_sheet("Features")
header(ws, META + FEATS)
for r in rows:
    ws.append([r.get(m) for m in META] + [None if not (isinstance(r.get(f), (int, float)) and math.isfinite(r[f])) else round(r[f], 4) for f in FEATS])
for i in range(1, len(META) + len(FEATS) + 1):
    ws.column_dimensions[get_column_letter(i)].width = 14 if i > len(META) else 20

ws = wb.create_sheet("Screen")
cols = ["feature", "family", "definition", "ICC", "within-player SD", "between-player SD", "median (pros+youth)",
        "camera angle t", "max |ρ| with an app check", "that check", "ρ with rating", "ρ range leaving one player out",
        "permutation p", "ρ without Ben"]
header(ws, cols)
for f in FEATS:
    r = S["reliability"][f]
    g = S["ratings"].get(f, {})
    red = RED.get(f, [None, None])
    rnd = lambda x, d=2: None if x is None or not math.isfinite(x) else round(x, d)
    ws.append([f, f.split(".")[0], define(f), rnd(r["icc"]), rnd(r["withinSD"], 3), rnd(r["betweenSD"], 3), rnd(r["median"], 3),
               rnd(r["angleT"], 1), rnd(abs(red[0])) if red[0] is not None else None, red[1], rnd(g.get("rho")),
               f"{g['looMin']:+.2f} … {g['looMax']:+.2f}" if g else None, rnd(g.get("p"), 3), rnd(g.get("rhoNoBen"))])
n = len(FEATS) + 1
ws.conditional_formatting.add(f"D2:D{n}", ColorScaleRule(start_type="num", start_value=0, start_color="F8696B",
                                                          mid_type="num", mid_value=0.5, mid_color="FFEB84", end_type="num", end_value=1, end_color="63BE7B"))
ws.conditional_formatting.add(f"I2:I{n}", ColorScaleRule(start_type="num", start_value=0, start_color="63BE7B",
                                                          end_type="num", end_value=1, end_color="F8696B"))
ws.auto_filter.ref = f"A1:N{n}"
for c, w in zip("ABCDEFGHIJKLMN", [30, 8, 70, 7, 10, 10, 10, 9, 10, 22, 9, 16, 10, 10]):
    ws.column_dimensions[c].width = w

ws = wb.create_sheet("Faults")
header(ws, ["fault clip", "fault", "feature", "rep values", "z vs my other clips (min of reps)", "z vs pros (min of reps)",
            "outside all pros", "outside all my other clips", "ICC"])
fault_name = {r["clip"]: r["fault"] for r in rows if r["group"] == "fault-clip"}
for clip, F in S["faults"].items():
    cands = []
    for f, x in F.items():
        zm, zp = x["zMine"], x["zPro"]
        if not (all(z > 0 for z in zm) or all(z < 0 for z in zm)):
            continue
        zp_min = min(abs(z) for z in zp) if (all(z > 0 for z in zp) or all(z < 0 for z in zp)) else 0
        cands.append((min(abs(z) for z in zm), zp_min, f, x))
    for zm, zp, f, x in sorted(cands, reverse=True)[:10]:
        ws.append([clip, fault_name.get(clip), f, ", ".join(f"{v:.2f}" for v in x["reps"]), round(zm, 1), round(zp, 1),
                   "yes" if x["outsidePros"] else "", "yes" if x["outsideMine"] else "", round(S["reliability"][f]["icc"], 2)])
for c, w in zip("ABCDEFGHI", [10, 40, 30, 20, 14, 14, 10, 12, 7]):
    ws.column_dimensions[c].width = w

ws = wb.create_sheet("PCA")
header(ws, ["component", "variance explained", "ICC", "ρ with rating"])
for p in P["pcs"]:
    ws.append([f"PC{p['pc']}", round(p["var"], 3), round(p["icc"], 2), round(p["rhoRating"], 2)])
ws.append([])
ws.append(["id", "player", "group", "fault", "PC1", "PC2", "PC3", "PC4", "PC5"])
for s in P["scores"]:
    ws.append([s["id"], s["player"], s["group"], s["fault"]] + [None if s[f"PC{j}"] is None else round(s[f"PC{j}"], 2) for j in range(1, 6)])
for c, w in zip("ABCDEFGHI", [22, 22, 12, 30, 9, 9, 9, 9, 9]):
    ws.column_dimensions[c].width = w

wb.save(os.path.join(ROOT, "docs", "movement-features.xlsx"))
print("saved")
