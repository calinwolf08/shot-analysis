"""
Movement plots and PCA (docs/movement-analysis.md), step 2.

Reads reference-data/out/movement/curves.json; writes docs/images/movement-*.png
and pca.json (variance explained, per-shot PC scores, reliability and rating
correlation of the PCs, clusters).
"""
import json, math, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from scipy.stats import spearmanr
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "reference-data", "out", "movement")
IMG = os.path.join(ROOT, "docs", "images")
C = json.load(open(os.path.join(OUT, "curves.json")))
grid = np.array(C[0]["grid"])
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False})

REF = [c for c in C if c["group"] in ("band", "comparison", "youth")]
GOOD = [c for c in C if c["group"] == "band"]
COL = {"band": "#2a6fdb", "comparison": "#e3a21a", "youth": "#2ca05a", "fault-clip": "#d6453d"}


def arr(cs, kind, sig):
    return np.array([c[kind][sig] for c in cs], float)


def band_plot(ax, cs, kind, sig, color, label, norm=False, lw=2):
    a = arr(cs, kind, sig)
    if norm:
        a = a / np.nanmax(np.abs(a[:, (grid >= -10) & (grid <= 110)]), axis=1, keepdims=True)
    m = np.nanmean(a, 0)
    ax.plot(grid, m, color=color, lw=lw, label=label)
    if len(cs) > 2:
        lo, hi = np.nanpercentile(a, 20, 0), np.nanpercentile(a, 80, 0)
        ax.fill_between(grid, lo, hi, color=color, alpha=0.15, lw=0)


# ---- 1. Speed profiles: when each segment does its work ------------------------
groups = [
    (GOOD, "#2a6fdb", "Band pros (8)"),
    ([c for c in C if c["player"] == "Ben Simmons"], "#7b3fbf", "Ben Simmons"),
    ([c for c in C if c["group"] == "youth"], "#2ca05a", "Youth"),
    ([c for c in C if c["fault"] and c["fault"].startswith("Release starts late")], "#d6453d", "Me: release late (clip 2)"),
    ([c for c in C if c["fault"] and c["fault"].startswith("Low arc")], "#999999", "Me: clip 7"),
]
fig, axes = plt.subplots(1, 4, figsize=(15, 3.4), sharey=True)
for ax, (sig, title) in zip(axes, [("knee", "Knee straightening"), ("hipAng", "Hip opening"),
                                   ("shoulderFlex", "Shoulder raising arm"), ("elbow", "Elbow straightening")]):
    for cs, col, lab in groups:
        band_plot(ax, cs, "v", sig, col, lab, norm=True)
    ax.axvline(0, color="#bbb", lw=0.8, ls="--")
    ax.axvline(100, color="#bbb", lw=0.8, ls="--")
    ax.set_title(title)
    ax.set_xlabel("% of shot (0 = Load, 100 = Release)")
    ax.set_xlim(-20, 120)
axes[0].set_ylabel("speed ÷ shot's peak")
axes[-1].legend(loc="upper left", fontsize=7, frameon=False)
fig.suptitle("When each joint does its work (mean, band = 20th–80th percentile)", x=0.01, ha="left")
fig.tight_layout()
fig.savefig(os.path.join(IMG, "movement-speed-profiles.png"), dpi=150)
plt.close(fig)

# ---- 2. Knee vs elbow angle (coordination) ---------------------------------------
fig, axes = plt.subplots(1, 2, figsize=(11, 4.4))
m = (grid >= 0) & (grid <= 100)
players = sorted({c["player"] for c in REF})
cmap = plt.get_cmap("tab20")
for i, p in enumerate(players):
    cs = [c for c in REF if c["player"] == p]
    k = np.nanmean(arr(cs, "s", "knee"), 0)[m]
    e = np.nanmean(arr(cs, "s", "elbow"), 0)[m]
    ax = axes[0]
    ax.plot(k, e, color=cmap(i), lw=1.8, label=p.replace(" (uploaded clip)", ""))
    ax.plot(k[0], e[0], "o", color=cmap(i), ms=4)
    ax.plot(k[-1], e[-1], ">", color=cmap(i), ms=5)
axes[0].set_title("Pros and youth: knee vs elbow, Load (●) → Release (▸)")
for i, clip in enumerate(sorted({c["fault"] for c in C if c["group"] == "fault-clip"})):
    cs = [c for c in C if c["fault"] == clip]
    k = np.nanmean(arr(cs, "s", "knee"), 0)[m]
    e = np.nanmean(arr(cs, "s", "elbow"), 0)[m]
    axes[1].plot(k, e, color=cmap(i * 2), lw=1.8, label=clip[:34])
    axes[1].plot(k[0], e[0], "o", color=cmap(i * 2), ms=4)
    axes[1].plot(k[-1], e[-1], ">", color=cmap(i * 2), ms=5)
k = np.nanmean(arr(GOOD, "s", "knee"), 0)[m]
e = np.nanmean(arr(GOOD, "s", "elbow"), 0)[m]
axes[1].plot(k, e, color="k", lw=2.5, ls="--", label="Band pros (mean)")
axes[1].set_title("My fault clips vs the band pros")
for ax in axes:
    ax.set_xlabel("knee angle (° , 180 = straight)")
    ax.set_ylabel("elbow angle (°, 180 = straight)")
    ax.legend(fontsize=6.5, frameon=False, loc="upper left")
fig.tight_layout()
fig.savefig(os.path.join(IMG, "movement-knee-elbow.png"), dpi=150)
plt.close(fig)

# ---- 3. PCA of the whole movement ------------------------------------------------
SIGS = ["knee", "hipAng", "trunk", "shoulderFlex", "elbow", "wristX", "wristY"]
g = (grid >= -10) & (grid <= 110)


def matrix(cs):
    X = np.concatenate([arr(cs, "s", s)[:, g] for s in SIGS], axis=1)
    return X


Xref = matrix(REF)
ok = ~np.isnan(Xref).any(1)
REFok = [c for c, o in zip(REF, ok) if o]
Xref = Xref[ok]
mu = Xref.mean(0)
# Each signal weighs the same: divide by its pooled SD.
n = g.sum()
sd = np.concatenate([np.full(n, Xref[:, i * n:(i + 1) * n].std()) for i in range(len(SIGS))])
Z = (Xref - mu) / sd
U, S, Vt = np.linalg.svd(Z, full_matrices=False)
var = S ** 2 / (S ** 2).sum()
NPC = 5
scores = Z @ Vt[:NPC].T
allX = matrix(C)
okall = ~np.isnan(allX).any(1)
allscores = np.full((len(C), NPC), np.nan)
allscores[okall] = ((allX[okall] - mu) / sd) @ Vt[:NPC].T

# PC reliability (ICC) and rating correlation (player means).
def icc1(groups):
    groups = [np.array(x) for x in groups if len(x) >= 2]
    k = len(groups); N = sum(len(x) for x in groups)
    grand = np.concatenate(groups).mean()
    msb = sum(len(x) * (x.mean() - grand) ** 2 for x in groups) / (k - 1)
    msw = sum(((x - x.mean()) ** 2).sum() for x in groups) / (N - k)
    n0 = (N - sum(len(x) ** 2 for x in groups) / N) / (k - 1)
    return float((msb - msw) / (msb + (n0 - 1) * msw))

pcs = []
for j in range(NPC):
    by = {}
    for c, s in zip(REFok, scores[:, j]):
        by.setdefault(c["player"], []).append(s)
    rated = [(np.mean(v), next(c["rating"] for c in REFok if c["player"] == p)) for p, v in by.items()
             if next(c["rating"] for c in REFok if c["player"] == p) is not None]
    rho = spearmanr([a for a, _ in rated], [b for _, b in rated]).statistic
    pcs.append({"pc": j + 1, "var": float(var[j]), "icc": icc1(list(by.values())), "rhoRating": float(rho),
                "playerMeans": {p: float(np.mean(v)) for p, v in by.items()}})

# Mode shapes: mean ± 2 SD along each PC, per signal.
fig, axes = plt.subplots(3, len(SIGS), figsize=(16, 7.5), sharex=True)
names = {"knee": "Knee °", "hipAng": "Hip °", "trunk": "Lean ° (+fwd)", "shoulderFlex": "Shoulder °",
         "elbow": "Elbow °", "wristX": "Wrist fwd of shoulder", "wristY": "Wrist above shoulder"}
for j in range(3):
    for i, s in enumerate(SIGS):
        ax = axes[j, i]
        sl = slice(i * n, (i + 1) * n)
        base = mu[sl]
        d = Vt[j, sl] * sd[sl] * 2 * S[j] / math.sqrt(len(Z) - 1)
        ax.plot(grid[g], base, color="#555", lw=1.5)
        ax.plot(grid[g], base + d, color="#2a6fdb", lw=1.5)
        ax.plot(grid[g], base - d, color="#d6453d", lw=1.5)
        if j == 0:
            ax.set_title(names[s])
        if i == 0:
            ax.set_ylabel(f"PC{j + 1} ({var[j] * 100:.0f} %)")
        if j == 2:
            ax.set_xlabel("% of shot")
fig.suptitle("The main ways shots differ: mean (grey), + 2 SD (blue), − 2 SD (red)", x=0.01, ha="left")
fig.tight_layout()
fig.savefig(os.path.join(IMG, "movement-pca-modes.png"), dpi=140)
plt.close(fig)

fig, axes = plt.subplots(1, 2, figsize=(12, 5))
for ax, (a, b) in zip(axes, [(0, 1), (2, 3)]):
    for i, p in enumerate(players):
        sel = [k for k, c in enumerate(C) if c["player"] == p and okall[k]]
        ax.scatter(allscores[sel, a], allscores[sel, b], s=22, color=cmap(i), label=p.replace(" (uploaded clip)", ""))
    sel = [k for k, c in enumerate(C) if c["group"] == "fault-clip" and okall[k]]
    ax.scatter(allscores[sel, a], allscores[sel, b], s=40, marker="s", facecolor="none", edgecolor="#d6453d", label="My clips")
    for k in sel:
        ax.annotate(C[k]["id"].split(" ")[0].replace("clip-", "c"), (allscores[k, a], allscores[k, b]), fontsize=6, color="#d6453d")
    ax.set_xlabel(f"PC{a + 1} ({var[a] * 100:.0f} %)")
    ax.set_ylabel(f"PC{b + 1} ({var[b] * 100:.0f} %)")
axes[0].legend(fontsize=6.5, frameon=False, ncol=2)
fig.suptitle("Every shot on the main components (PCA fitted on pros + youth; my clips projected)", x=0.01, ha="left")
fig.tight_layout()
fig.savefig(os.path.join(IMG, "movement-pca-scatter.png"), dpi=150)
plt.close(fig)

# Clusters on the pro/youth shots: do they find styles or just players?
clusters = []
for k in (2, 3, 4):
    km = KMeans(k, n_init=20, random_state=0).fit(scores)
    sil = silhouette_score(scores, km.labels_)
    tab = {}
    for c, l in zip(REFok, km.labels_):
        tab.setdefault(int(l), {}).setdefault(c["player"], 0)
        tab[int(l)][c["player"]] += 1
    clusters.append({"k": k, "silhouette": float(sil), "members": tab})

json.dump({"var": var[:10].tolist(), "pcs": pcs, "clusters": clusters,
           "scores": [{"id": c["id"], "player": c["player"], "group": c["group"], "fault": c["fault"],
                       **{f"PC{j + 1}": (None if np.isnan(allscores[i, j]) else float(allscores[i, j])) for j in range(NPC)}}
                      for i, c in enumerate(C)]},
          open(os.path.join(OUT, "pca.json"), "w"))
print("var", np.round(var[:6], 3))
for p in pcs: print(p["pc"], round(p["var"], 3), "icc", round(p["icc"], 2), "rho", round(p["rhoRating"], 2))
for c in clusters: print(c["k"], round(c["silhouette"], 2), {l: m for l, m in c["members"].items()})
