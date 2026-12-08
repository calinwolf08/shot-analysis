"""
Confirmation run for the proposed sequencing redesign (comparison only; nothing
in the app uses it). For every cached validation shot it computes the proposed
checks next to today's verdicts:

- Leg drive anchored on the hips' lowest point (not the knee-angle minimum):
  hip height above the ankle / leg length, near side, 5-frame mean.
  0 = hips lowest, 100 = highest point of the shot, -100 = standing before the dip.
- Hold at set point = the ball slowing down before the release: from the first
  frame after the peak upward wrist speed (wrist vs head, head = nose + ears)
  where the speed falls below 50% of that peak, until the Set point keyframe.
  Arrival frame = Set point - hold.
- Rise: hands start rising (Load) - legs start straightening, % of the shot.
- Set point: leg drive at Arrival.
- Release: leg drive at the Set point keyframe; flag = today's legs-straight check.
Bands: the pros' 20th-80th percentile, each pro weighted equally.
Run: python3 scripts/sequencing-redesign-confirmation.py -> docs/sequencing-redesign-confirmation.md
"""
import json, math, pathlib, statistics as st
ROOT = str(pathlib.Path(__file__).resolve().parents[1]) + '/'
cache = json.load(open(ROOT + 'reference-data/metric-cache.json'))
targets = json.load(open(ROOT + 'reference-data/coach-targets.json'))['sequencing']
LEG = {'left': (23, 25, 27), 'right': (24, 26, 28)}
ARM = {'left': 15, 'right': 16}
SLOW = 0.5          # speed below 50% of peak lift speed = slowing down
SPLIT_MS = 100      # show a separate Arrival frame when hold >= this
_poses = {}

def smooth(d):
    o = {}
    for k in d:
        w = [d.get(k + i) for i in range(-2, 3)]
        w = [x for x in w if x is not None]
        o[k] = sum(w) / len(w)
    return o

def load_series(key, side, xs):
    if (key, side) in _poses: return _poses[(key, side)]
    p = json.load(open(ROOT + key + '/poses.json'))
    H, K, A = LEG[side]; W = ARM[side]
    posed = [f for f in p['frames'] if f.get('landmarks')]
    hip, head = {}, {}
    for f in posed:
        lm = f['landmarks']; h, k, a = lm[H], lm[K], lm[A]
        L = math.hypot((h['x'] - k['x']) * xs, h['y'] - k['y']) + math.hypot((k['x'] - a['x']) * xs, k['y'] - a['y'])
        if L > 0: hip[f['frameIndex']] = (a['y'] - h['y']) / L
        hd = (lm[0]['y'] + lm[7]['y'] + lm[8]['y']) / 3
        head[f['frameIndex']] = hd - lm[W]['y']
    _poses[(key, side)] = (smooth(hip), smooth(head), [f['frameIndex'] for f in posed], p.get('fps', 30))
    return _poses[(key, side)]

def at(sm, x):
    if x is None: return None
    a = math.floor(x)
    if a in sm and a + 1 in sm: return sm[a] + (sm[a + 1] - sm[a]) * (x - a)
    return sm.get(round(x))

def slowdown(sig, a, b):
    v = {i: (sig[i + 1] - sig[i - 1]) / 2 for i in range(a, b + 1) if i - 1 in sig and i + 1 in sig}
    if not v: return None
    ip = max(v, key=v.get); pk = v[ip]
    if pk <= 0: return None
    for i in range(ip, b + 1):
        if i in v and v[i] < SLOW * pk: return max(0, b - i)
    return 0

rows = []
for key, src in cache['sources'].items():
    fault_clip = key.startswith('reference-data/fault-clips')
    for s in src['shots']:
        kf = s['keyframes']; K = kf['keyframes']; q = kf['sequencing']['checks']
        hip, head, posed, fps = load_series(key, kf['nearSide'], kf['xScale'])
        def F(x):  # cached frame -> source frame
            if x is None or not fault_clip: return x
            i = math.floor(x)
            return posed[i] + (x - i) if 0 <= i < len(posed) else None
        setup, load, sp, rel = F(K['setup']), F(K['load']), F(K['setPoint']), F(K['release'])
        deep_knee = F(q['seq.rise']['legFrame'])
        legs_start = F(q['seq.set_point']['legFrame'])
        if None in (load, sp, rel): continue
        lo_start = setup if setup is not None else load - 20
        win = [f for f in hip if lo_start <= f <= rel]
        low_f = min(win, key=lambda f: hip[f]); low = hip[low_f]
        top = max(hip[f] for f in hip if low_f <= f <= rel + 5)
        pre = max(hip[f] for f in hip if lo_start - 10 <= f <= low_f)
        def drive(x):
            r = at(hip, x)
            if r is None: return None
            if x >= low_f: return 100 * (r - low) / (top - low) if top > low else None
            return -100 * (r - low) / (pre - low) if pre > low else 0.0
        span = rel - (deep_knee if deep_knee is not None else low_f)   # today's ruler A, in frames
        hold_f = slowdown(head, math.floor(load), round(sp))
        arrival = sp - hold_f if hold_f is not None else None
        pct = lambda frames: None if frames is None or span <= 0 else 100 * frames / span
        g = s['group']
        clip = s['id'].split(' ')[0]
        cohort = ('Pros' if g == 'pro' else 'Youth' if g == 'youth' else
                  {'clip-1': 'Me: set point early (clip 1)', 'clip-2': 'Me: release late (clips 2-3)', 'clip-3': 'Me: release late (clips 2-3)',
                   'clip-6': 'Me: clean (clips 6-7)', 'clip-7': 'Me: clean (clips 6-7)'}.get(clip, 'Me: other faults (clips 4-5)'))
        rows.append(dict(
            id=s['id'], player=s['player'], cohort=cohort, fault=s.get('fault') or '',
            holdMs=None if hold_f is None else hold_f * 1000 / fps, holdPct=pct(hold_f),
            holdLift=None if hold_f is None or sp <= load else 100 * hold_f / (sp - load),
            split=hold_f is not None and hold_f * 1000 / fps >= SPLIT_MS,
            rise=pct(None if legs_start is None else load - legs_start),
            riseLeg=drive(load), spLeg=drive(arrival) if arrival is not None else None,
            relLeg=drive(sp), lowGap=None if deep_knee is None else (deep_knee - low_f) * 1000 / fps,
            todaySp=q['seq.set_point']['offsetPct'], todayRel=q['seq.release']['offsetPct'],
            todayRise=q['seq.rise']['offsetPct']))

# ---- bands: pros' 20th-80th percentile, each pro weighted equally ----------
def wpct(vals, p):
    xs = sorted(vals)
    tot = sum(w for _, w in xs); acc = 0
    for v, w in xs:
        acc += w
        if acc >= p * tot - 1e-9: return v
    return xs[-1][0]
def band(field):
    pr = [r for r in rows if r['cohort'] == 'Pros' and r[field] is not None]
    n = {}
    for r in pr: n[r['player']] = n.get(r['player'], 0) + 1
    vals = sorted((r[field], 1 / n[r['player']]) for r in pr)
    return wpct(vals, .2), wpct(vals, .8)
BANDS = {f: band(f) for f in ('holdPct', 'holdLift', 'rise', 'spLeg', 'relLeg')}

def zone_verdict(check, v):
    z = targets[check]
    if v is None: return '–'
    if v < z['passMin'] - z['ramp'] or v > z['passMax'] + z['ramp']: return 'OUT'
    if v < z['passMin'] or v > z['passMax']: return 'near'
    return 'ok'
def band_verdict(field, v):
    if v is None: return '–'
    lo, hi = BANDS[field]
    if v < lo: return f"low {lo - v:.0f}"
    if v > hi: return f"high {v - hi:.0f}"
    return 'ok'

# ---- report ----------------------------------------------------------------
N = lambda x: '–' if x is None else f"{x:.0f}"
order = ['Pros', 'Youth', 'Me: clean (clips 6-7)', 'Me: set point early (clip 1)', 'Me: release late (clips 2-3)', 'Me: other faults (clips 4-5)']
def rng(xs):
    xs = [x for x in xs if x is not None]
    return '–' if not xs else f"{min(xs):.0f} to {max(xs):.0f} (med {st.median(xs):.0f})"
L = ["# Sequencing redesign: confirmation run", "",
     "Generated by `python3 scripts/sequencing-redesign-confirmation.py` from the metric cache and the pose files. Comparison only: the app is unchanged.", "",
     "## Proposed checks", "",
     "| Check | Hand moment | Measured | Today |", "|---|---|---|---|",
     "| Rise (style) | hands start rising (Load) | Load − legs start straightening, % of the shot | Load − deepest knee bend |",
     "| Hold at set point | Arrival → Set point | time the ball is slowed (wrist vs head below 50% of its peak lift speed) before the release, % of the shot | Rise keyframe (80% of screen height) → Set point |",
     "| Set point | Arrival (ball slows at set point) | leg drive when the ball arrives | arrival (80% of wrist-vs-shoulder climb) − legs start straightening, % |",
     "| Release | Set point (release starts) | leg drive when the release starts; legs-straight flag unchanged | Set point − legs straight, % |", "",
     "**Leg drive**: 0 = hips at their lowest, 100 = highest point of the shot, −100 = standing before the dip. Anchored on the hips' lowest point rather than the knee-angle minimum.",
     f"**Arrival frame**: shown separately from Set point only when hold ≥ {SPLIT_MS} ms; otherwise the two are one chip.", "",
     "## Bands (pros' 20th–80th percentile, each pro weighted equally)", "",
     "| Check | Band |", "|---|---|"]
names = {'holdPct': 'Hold at set point (% of shot)', 'holdLift': 'Hold at set point (% of the lift, Load → Set point)', 'rise': 'Rise: hands − legs start (% of shot)', 'spLeg': 'Set point: leg drive at arrival', 'relLeg': 'Release: leg drive at release start'}
for f, (lo, hi) in BANDS.items(): L.append(f"| {names[f]} | {lo:.0f} to {hi:.0f} |")
L += ["", "## Ranges by group", "",
      "| Group | Shots | Hold ms | Hold % of shot | Hold % of lift | Separate Arrival chip | Rise % | Set point leg drive | Release leg drive |", "|---|---|---|---|---|---|---|---|---|"]
for g in order:
    xs = [r for r in rows if r['cohort'] == g]
    if not xs: continue
    L.append(f"| {g} | {len(xs)} | {rng([r['holdMs'] for r in xs])} | {rng([r['holdPct'] for r in xs])} | {rng([r['holdLift'] for r in xs])} | {sum(r['split'] for r in xs)}/{len(xs)} | "
             f"{rng([r['rise'] for r in xs])} | {rng([r['spLeg'] for r in xs])} | {rng([r['relLeg'] for r in xs])} |")
L += ["", "## Every shot: today vs proposed", "",
      "Today: % timing and its verdict against today's zones (ok / near = in the ramp / OUT). Proposed: value and verdict against the pro band (ok / low N / high N).", "",
      "| Shot | Fault | Hold ms (% shot) | Hold % lift | Chips | Rise today | Rise proposed | Set point today | Set point proposed | Release today | Release proposed |",
      "|---|---|---|---|---|---|---|---|---|---|---|"]
for r in rows:
    L.append(f"| {r['id']} | {r['fault'][:28]} | {N(r['holdMs'])} ({N(r['holdPct'])}%) {band_verdict('holdPct', r['holdPct'])} | {N(r['holdLift'])} {band_verdict('holdLift', r['holdLift'])} | {'2' if r['split'] else '1'} | "
             f"{N(r['todayRise'])} {zone_verdict('seq.rise', r['todayRise'])} | {N(r['rise'])} {band_verdict('rise', r['rise'])} | "
             f"{N(r['todaySp'])} {zone_verdict('seq.set_point', r['todaySp'])} | {N(r['spLeg'])} {band_verdict('spLeg', r['spLeg'])} | "
             f"{N(r['todayRel'])} {zone_verdict('seq.release', r['todayRel'])} | {N(r['relLeg'])} {band_verdict('relLeg', r['relLeg'])} |")
L += ["", "## Hips lowest vs knee-angle minimum", "",
      "Gap between the knee-angle minimum (today's anchor) and the hips' lowest frame, ms (positive = knee minimum later).", "",
      "| Group | Gap ms |", "|---|---|"]
for g in order:
    xs = [r['lowGap'] for r in rows if r['cohort'] == g]
    L.append(f"| {g} | {rng(xs)} |")
open(ROOT + 'docs/sequencing-redesign-confirmation.md', 'w').write('\n'.join(L) + '\n')
print('wrote docs/sequencing-redesign-confirmation.md')
