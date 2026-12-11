/**
 * Metric tuning page (`/tune`): every validation shot's metrics as the app
 * scores them, the windows editable with scores and rankings updating live,
 * and an export the app can take.
 *
 * - Shots: the pose (and the clip's local video, when present) with the
 *   app's own overlay of where each joint should be at a keyframe, and the
 *   shot's items: value, 0–10 zone score and points, app vs tuned.
 * - Windows: each scored standard's zone, ramp and ideal band (inputs, or
 *   drag the strip), fault thresholds and score weights, with every shot's
 *   value on the strip and the live rankings beside it.
 * - Rankings: players by Overall, Sequencing and Form, app vs tuned.
 * - Load poses: measure a poses.json in the page (labels.json windows, or
 *   the live-practice core finds the shots).
 *
 * Shots come from reference-data/metric-cache.json (refreshed by the app's
 * scoring-sim / player-report runs); scoring is the app's (tools/tune/model.ts).
 */
import {
  CHECK_DEFS,
  KEYFRAMES,
  KEYFRAME_NAME,
  parseCheckKey,
  type Keyframe,
  type KeyframeTargets,
  type PoseData,
  type ShotKeyframes,
} from "basketball-shot-analysis";
import { DEFAULT_SCORING } from "$lib/features/scoring/feedback/score";
import type { CheckResult } from "$lib/features/scoring/keyframes/score";
import {
  POSE_PAD_AFTER,
  POSE_PAD_BEFORE,
  keyframesForPoses,
} from "$lib/features/scoring/keyframes/shot";
import { analyzeAndScore } from "$lib/features/live-practice/pipeline/core";
import {
  checkGeometry,
  type Pt,
  type Zone,
} from "$lib/features/live-practice/review/keyframe-overlay";
import {
  SEQUENCING_KEYS,
  diffParams,
  exportParams,
  importParams,
  paramsFromTargets,
  playerRows,
  scoreAll,
  type ItemResult,
  type PlayerRow,
  type RankKey,
  type ShotGroup,
  type ShotResult,
  type TuneParams,
  type TuneShot,
} from "./model";

// ---- types ---------------------------------------------------------------------

interface Landmark {
  x: number;
  y: number;
  visibility?: number;
}
interface PoseFrame {
  frameIndex: number;
  timestamp: number;
  landmarks?: Landmark[] | null;
}
interface Poses {
  fps?: number;
  width: number;
  height: number;
  frames: PoseFrame[];
}
interface Source {
  key: string;
  poses: boolean;
  video: string | null;
  rebased: boolean;
}
interface Shot extends TuneShot {
  source: string;
}
interface Data {
  targets: KeyframeTargets;
  sources: Source[];
  shots: Shot[];
}

// ---- state ---------------------------------------------------------------------

const STORE = "tune.params.v1";
const S = {
  data: null as Data | null,
  shots: [] as Shot[],
  sources: new Map<string, Source>(),
  app: null as TuneParams | null,
  params: null as TuneParams | null,
  appResults: new Map<string, ShotResult>(),
  results: new Map<string, ShotResult>(),
  rowsApp: [] as PlayerRow[],
  rows: [] as PlayerRow[],
  tab: "shots",
  shot: null as string | null,
  pos: 0,
  keyframe: null as Keyframe | null,
  pick: null as string | null,
  playing: false,
  poses: new Map<string, Poses>(),
  /** Per source: the frames with landmarks (rebased sources' index space). */
  lmFrames: new Map<string, PoseFrame[]>(),
  videos: new Map<string, string>(),
  groups: new Set<string>([
    "band",
    "comparison",
    "youth",
    "fault-clip",
    "loaded",
  ]),
  sort: { key: "overall" as string, dir: -1 },
  loadedN: 0,
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const shotKey = (s: Shot) => `${s.source}|${s.id}`;

function toast(msg: string): void {
  const t = $("toast");
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(
    () => (t.style.display = "none"),
    2600,
  );
}

// ---- formatting ----------------------------------------------------------------

const zoneClass = (z: number | null) =>
  z === null ? "n" : z <= 0 ? "g" : z <= 3 ? "y" : "r";
const zoneHtml = (z: number | null) =>
  `<span class="z ${zoneClass(z)}">${z === null ? "–" : z >= 10 ? "10+" : z.toFixed(1)}</span>`;
const s100Class = (s: number | null) =>
  s === null ? "" : s >= 80 ? "g" : s >= 60 ? "y" : "r";
const s100 = (s: number | null) =>
  `<span class="s100 ${s100Class(s)}">${s === null ? "–" : s.toFixed(1)}</span>`;
function delta(now: number | null, was: number | null, digits = 1): string {
  if (now === null || was === null) return "";
  const d = now - was;
  if (Math.abs(d) < 0.05) return "";
  return `<span class="${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d.toFixed(digits)}</span>`;
}
function rankDelta(now: number | null, was: number | null): string {
  if (now === null || was === null || now === was) return "";
  const d = was - now;
  return `<span class="${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"}${Math.abs(d)}</span>`;
}
function fmt(v: number | null, unit?: string): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(3);
  return unit === "deg" ? `${s}°` : s;
}
function checkName(id: string): string {
  if (id.startsWith("fault.")) return id.slice(6).replace(/_/g, " ");
  const k = parseCheckKey(id);
  return k ? `${CHECK_DEFS[k.check].name}` : id;
}
function checkKf(id: string): string {
  const k = parseCheckKey(id);
  return k ? KEYFRAME_NAME[k.keyframe] : "Fault";
}
const groupOf = (s: TuneShot) =>
  s.group === "pro" ? (s.inBands === false ? "comparison" : "band") : s.group;
const GROUP_NAME: Record<string, string> = {
  band: "Band pros",
  comparison: "Comparison pros",
  youth: "Youth",
  "fault-clip": "My clips",
  loaded: "Loaded",
};

// ---- scoring -------------------------------------------------------------------

function rescore(): void {
  const d = S.data;
  if (!d || !S.params || !S.app) return;
  if (S.appResults.size !== S.shots.length) {
    S.appResults.clear();
    scoreAll(S.shots, d.targets, S.app).forEach((r, i) =>
      S.appResults.set(shotKey(S.shots[i]!), r),
    );
  }
  S.results.clear();
  const res = scoreAll(S.shots, d.targets, S.params);
  res.forEach((r, i) => S.results.set(shotKey(S.shots[i]!), r));
  const keep = (r: ShotResult) => S.groups.has(groupOf(r.shot));
  S.rowsApp = playerRows([...S.appResults.values()].filter(keep));
  S.rows = playerRows(res.filter(keep));
  const n = diffParams(S.app, S.params).length;
  const b = $("changes");
  b.textContent = String(n);
  b.className = n ? "badge" : "badge zero";
  localStorage.setItem(STORE, JSON.stringify(S.params));
}

let pending = 0;
/** Re-score and redraw on the next frame (coalesces slider drags). */
function update(): void {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    rescore();
    renderAll();
  });
}

function renderAll(): void {
  if (S.tab === "shots") {
    renderShotList();
    renderMetrics();
    draw();
  } else if (S.tab === "windows") {
    renderWindows(false);
    renderSideRanks();
  } else renderRankings();
}

// ---- data ----------------------------------------------------------------------

async function boot(): Promise<void> {
  const d = (await (await fetch("/api/tune/data")).json()) as Data;
  S.data = d;
  S.shots = d.shots;
  for (const s of d.sources) S.sources.set(s.key, s);
  S.app = paramsFromTargets(d.targets, DEFAULT_SCORING);
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? "null");
  } catch {
    saved = null;
  }
  S.params = saved ? importParams(S.app, saved) : S.app;
  rescore();
  const first = S.shots.find((s) => s.player === "Klay Thompson") ?? S.shots[0];
  if (first) await selectShot(shotKey(first));
  renderAll();
}

async function posesFor(src: string): Promise<Poses | null> {
  if (S.poses.has(src)) return S.poses.get(src)!;
  const info = S.sources.get(src);
  if (!info?.poses) return null;
  const r = await fetch(
    `/api/tune/file?src=${encodeURIComponent(src)}&f=poses.json`,
  );
  if (!r.ok) return null;
  const p = (await r.json()) as Poses;
  S.poses.set(src, p);
  S.lmFrames.set(
    src,
    p.frames.filter((f) => f.landmarks && f.landmarks.length > 0),
  );
  return p;
}

function videoUrl(src: string): string | null {
  if (S.videos.has(src)) return S.videos.get(src)!;
  const info = S.sources.get(src);
  return info?.video
    ? `/api/tune/file?src=${encodeURIComponent(src)}&f=video`
    : null;
}

// ---- shot view -----------------------------------------------------------------

const curShot = () => S.shots.find((s) => shotKey(s) === S.shot) ?? null;

/** The pose frame at position `pos` (keyframe frame space). */
function poseAt(shot: Shot, pos: number): PoseFrame | null {
  const src = S.sources.get(shot.source);
  const i = Math.round(pos);
  if (src?.rebased) return S.lmFrames.get(shot.source)?.[i] ?? null;
  return (
    S.poses.get(shot.source)?.frames.find((f) => f.frameIndex === i) ?? null
  );
}

function kfFrame(shot: Shot, k: Keyframe): number | null {
  const f = (shot.keyframes.keyframes as Partial<Record<Keyframe, number>>)[k];
  return typeof f === "number" && Number.isFinite(f) ? Math.round(f) : null;
}

function shotRange(shot: Shot): [number, number] {
  const fs = KEYFRAMES.map((k) => kfFrame(shot, k)).filter(
    (x): x is number => x !== null,
  );
  const src = S.sources.get(shot.source);
  const n = src?.rebased
    ? (S.lmFrames.get(shot.source)?.length ?? 1) - 1
    : (S.poses.get(shot.source)?.frames.at(-1)?.frameIndex ?? 0);
  if (!fs.length) return [0, Math.max(0, n)];
  return [Math.max(0, Math.min(...fs) - 15), Math.min(n, Math.max(...fs) + 20)];
}

async function selectShot(key: string): Promise<void> {
  S.shot = key;
  S.pick = null;
  const shot = curShot();
  if (!shot) return;
  await posesFor(shot.source);
  const [lo, hi] = shotRange(shot);
  const range = $<HTMLInputElement>("range");
  range.min = String(lo);
  range.max = String(hi);
  const url = videoUrl(shot.source);
  const v = $<HTMLVideoElement>("video");
  if (url) {
    if (v.dataset.src !== url) {
      v.src = url;
      v.dataset.src = url;
    }
    v.style.display = "block";
  } else {
    v.removeAttribute("src");
    v.dataset.src = "";
    v.style.display = "none";
  }
  const r = S.results.get(key);
  const worst = r?.items
    .filter((i) => i.kind !== "fault" && i.zone !== null)
    .sort((a, b) => (b.zone ?? 0) - (a.zone ?? 0))[0];
  const k0 = worst ? (parseCheckKey(worst.id)?.keyframe ?? "load") : "load";
  goKeyframe(k0, worst?.id ?? null);
  renderShotList();
}

function goKeyframe(k: Keyframe, pick: string | null = null): void {
  const shot = curShot();
  if (!shot) return;
  const f = kfFrame(shot, k);
  S.keyframe = k;
  S.pick = pick;
  if (f !== null) seek(f);
  else renderAllShot();
}

function seek(pos: number): void {
  const range = $<HTMLInputElement>("range");
  const lo = Number(range.min);
  const hi = Number(range.max);
  S.pos = Math.max(lo, Math.min(hi, Math.round(pos)));
  range.value = String(S.pos);
  const shot = curShot();
  if (shot) {
    const atK = KEYFRAMES.find((k) => kfFrame(shot, k) === S.pos) ?? null;
    if (atK !== S.keyframe) {
      S.keyframe = atK;
      if (!atK) S.pick = null;
    }
    const f = poseAt(shot, S.pos);
    $("frameNo").textContent =
      `frame ${f?.frameIndex ?? "–"}${atK ? ` · ${KEYFRAME_NAME[atK]}` : ""}`;
    const v = $<HTMLVideoElement>("video");
    const fps = S.poses.get(shot.source)?.fps ?? 30;
    if (v.src && f && !S.playing) v.currentTime = (f.frameIndex + 0.5) / fps;
  }
  renderAllShot();
}

function renderAllShot(): void {
  renderKfButtons();
  renderMetrics();
  draw();
}

function renderShotList(): void {
  const by = new Map<string, Shot[]>();
  for (const s of S.shots) {
    if (!S.groups.has(groupOf(s))) continue;
    by.set(s.player, [...(by.get(s.player) ?? []), s]);
  }
  let html = "";
  for (const g of ["band", "comparison", "youth", "fault-clip", "loaded"]) {
    const players = [...by.entries()].filter(([, ss]) => groupOf(ss[0]!) === g);
    if (!players.length) continue;
    html += `<div class="pl" style="color:var(--text)">${GROUP_NAME[g]}</div>`;
    for (const [player, ss] of players) {
      const row = S.rows.find((r) => r.player === player);
      html += `<div class="pl"><span>${esc(player)}</span><span>${s100(row?.overall ?? null)}</span></div>`;
      for (const s of ss) {
        const k = shotKey(s);
        const r = S.results.get(k);
        const a = S.appResults.get(k);
        html += `<div class="sh ${k === S.shot ? "on" : ""}" data-k="${esc(k)}"><span>${esc(s.id)}</span>
          <span class="sc">${s100(r?.overall ?? null)} ${delta(r?.overall ?? null, a?.overall ?? null)}</span></div>`;
      }
    }
  }
  const el = $("shotList");
  const top = el.scrollTop;
  el.innerHTML =
    html ||
    `<p class="note" style="padding:10px">No shots in the chosen groups.</p>`;
  el.scrollTop = top;
}
$("shotList").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>(".sh");
  if (t?.dataset.k) void selectShot(t.dataset.k);
});

function renderKfButtons(): void {
  const shot = curShot();
  const r = S.shot ? S.results.get(S.shot) : null;
  if (!shot || !r) {
    $("kfButtons").innerHTML = "";
    return;
  }
  const shown = r.score.keyframes.filter((k) => k !== "setup");
  $("kfButtons").innerHTML = shown
    .map((k) => {
      const items = r.items.filter(
        (i) => i.kind !== "fault" && parseCheckKey(i.id)?.keyframe === k,
      );
      const worst = Math.max(-1, ...items.map((i) => i.zone ?? -1));
      const col =
        worst < 0
          ? "var(--dim)"
          : `var(--${worst <= 0 ? "green" : worst <= 3 ? "yellow" : "red"})`;
      return `<button class="kf ${S.keyframe === k ? "on" : ""}" data-k="${k}"><span class="dot" style="background:${col}"></span>${KEYFRAME_NAME[k]}</button>`;
    })
    .join("");
}
$("kfButtons").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".kf");
  if (b?.dataset.k) goKeyframe(b.dataset.k as Keyframe);
});

function renderMetrics(): void {
  const el = $("metricCol");
  const shot = curShot();
  const r = S.shot ? S.results.get(S.shot) : null;
  const a = S.shot ? S.appResults.get(S.shot) : null;
  if (!shot || !r || !a) {
    el.innerHTML = `<p class="note">Pick a shot.</p>`;
    return;
  }
  const card = (k: string, now: number | null, was: number | null) =>
    `<div class="score"><div class="k">${k}</div><div class="v">${s100(now)}</div>
      <div class="was">app ${was === null ? "–" : was.toFixed(1)} ${delta(now, was)}</div></div>`;
  const view = shot.keyframes.view as { angle?: number } | undefined;
  let html = `<div class="note">${esc(shot.player)} · ${esc(shot.id)}${shot.fault ? ` · practiced fault: ${esc(shot.fault)}` : ""}${
    view?.angle !== undefined ? ` · camera ${Math.round(view.angle)}°` : ""
  }${r.score.arrival ? " · Arrival shown" : ""}</div>`;
  html += `<div class="scores">${card("Overall", r.overall, a.overall)}${card("Sequencing", r.sequencing, a.sequencing)}${card("Form", r.form, a.form)}</div>`;
  html += `<table><thead><tr><th>Item</th><th class="num">Value</th><th class="num">Zone</th><th class="num">0–10</th><th class="num">App</th><th class="num">Points</th></tr></thead><tbody>`;
  const unitOf = (id: string) => {
    const k = parseCheckKey(id);
    return k ? CHECK_DEFS[k.check].unit : "";
  };
  const groups: [string, (i: ItemResult) => boolean][] = [
    ["Sequencing", (i) => i.kind === "sequencing"],
    ["Form", (i) => i.kind === "form"],
    ["Faults", (i) => i.kind === "fault"],
  ];
  for (const [title, f] of groups) {
    const items = r.items.filter(f);
    if (!items.length) continue;
    html += `<tr><td colspan="6" class="dim" style="font-size:11px;text-transform:uppercase">${title}</td></tr>`;
    for (const i of items) {
      const ai = a.items.find((x) => x.id === i.id);
      const k = parseCheckKey(i.id)?.keyframe;
      const at = k && kfFrame(shot, k) === S.pos;
      html += `<tr class="click ${S.pick === i.id && at ? "pick" : ""}" data-id="${i.id}">
        <td>${esc(i.name)} <span class="dim">${i.kind === "fault" ? "" : checkKf(i.id)}</span></td>
        <td class="num">${fmt(i.value, unitOf(i.id))}</td>
        <td class="num dim">${fmt(i.passMin)} – ${fmt(i.passMax)}</td>
        <td class="num">${i.kind === "fault" ? (i.zone === null ? zoneHtml(null) : i.zone > 0 ? `<span class="z r">fails</span>` : `<span class="z g">ok</span>`) : zoneHtml(i.zone)}</td>
        <td class="num">${i.kind === "fault" ? "" : zoneHtml(ai?.zone ?? null)}</td>
        <td class="num">${i.points === null ? "–" : i.points.toFixed(1)}</td></tr>`;
    }
  }
  const hidden = a.items.filter((x) => !r.items.some((y) => y.id === x.id));
  html += `</tbody></table>`;
  if (hidden.length)
    html += `<p class="note">Not scored with these windows: ${hidden.map((h) => esc(h.name)).join(", ")}.</p>`;
  html += `<p class="note">0–10: 0 inside the zone, +1 per ramp outside (app colours: 0 green, ≤3 yellow, &gt;3 red). Points: 100 inside the ideal band, 80 at the zone edge, −${S.params!.scoring.perRamp} per ramp outside. Shot = ${(1 - S.params!.scoring.worstWeight).toFixed(2)} × mean + ${S.params!.scoring.worstWeight.toFixed(2)} × worst. Click a row to see it on the body.</p>`;
  el.innerHTML = html;
}
$("metricCol").addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("tr[data-id]");
  const id = t?.dataset.id;
  if (!id) return;
  const k = parseCheckKey(id)?.keyframe;
  if (k) goKeyframe(k, id);
  else {
    const shot = curShot();
    const i = S.results.get(S.shot!)?.items.find((x) => x.id === id);
    if (shot && i?.frame !== null && i?.frame !== undefined) {
      S.pick = id;
      seek(i.frame);
    }
  }
});

// ---- drawing -------------------------------------------------------------------

const SKELETON: [number, number][] = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 31],
  [28, 32],
  [15, 19],
  [16, 20],
  [0, 11],
  [0, 12],
];

function contentRect(): { x: number; y: number; w: number; h: number } {
  const c = $("canvas");
  const v = $<HTMLVideoElement>("video");
  const shot = curShot();
  const p = shot ? S.poses.get(shot.source) : null;
  const W = c.clientWidth;
  const H = c.clientHeight;
  const vw = (v.src && v.videoWidth) || p?.width || 16;
  const vh = (v.src && v.videoHeight) || p?.height || 9;
  const s = Math.min(W / vw, H / vh);
  return { x: (W - vw * s) / 2, y: (H - vh * s) / 2, w: vw * s, h: vh * s };
}

function drawZone(
  ctx: CanvasRenderingContext2D,
  z: Zone,
  P: (p: Pt) => Pt,
  on: boolean,
): void {
  ctx.lineWidth = on ? 2.5 : 1;
  ctx.setLineDash(on ? [] : [4, 3]);
  ctx.strokeStyle = on ? "#ffffff" : "rgb(150 190 255 / 50%)";
  ctx.fillStyle = on
    ? z.kind === "box"
      ? "rgb(36 84 200 / 70%)"
      : "rgb(64 132 255 / 45%)"
    : "rgb(56 120 235 / 14%)";
  if (z.kind === "ghost") {
    const pts = z.pts.map(P);
    ctx.setLineDash([]);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = on ? "rgb(64 132 255 / 75%)" : "rgb(56 120 235 / 30%)";
    ctx.lineWidth = on ? 9 : 5;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    const k = pts[1]!;
    ctx.lineWidth = on ? 2.5 : 1;
    ctx.strokeStyle = on ? "#fff" : "rgb(150 190 255 / 50%)";
    ctx.beginPath();
    ctx.arc(k.x, k.y, on ? 9 : 6, 0, 7);
    ctx.stroke();
  } else if (z.kind === "wedge") {
    const pts = z.pts.map(P);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    const a = P({ x: z.x, y: z.y });
    const b = P({ x: z.x + z.w, y: z.y + z.h });
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  ctx.setLineDash([]);
}

function draw(): void {
  const c = $<HTMLCanvasElement>("canvas");
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(c.clientWidth * dpr);
  c.height = Math.round(c.clientHeight * dpr);
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
  const shot = curShot();
  const f = shot ? poseAt(shot, S.pos) : null;
  $("empty").style.display = f ? "none" : "grid";
  $("empty").textContent = shot ? "No poses for this frame" : "Pick a shot";
  c.dataset.zone = "";
  if (!shot || !f?.landmarks) return;
  const r = contentRect();
  const P = (l: Pt) => ({ x: r.x + l.x * r.w, y: r.y + l.y * r.h });
  const lm = f.landmarks.map((l) => ({
    x: l.x,
    y: l.y,
    visibility: l.visibility ?? 1,
  }));
  const hasVideo = !!$<HTMLVideoElement>("video").src;
  ctx.lineWidth = hasVideo ? 2 : 3;
  ctx.lineCap = "round";
  ctx.strokeStyle = hasVideo
    ? "rgb(64 224 120 / 70%)"
    : "rgb(170 178 192 / 85%)";
  for (const [a, b] of SKELETON) {
    const p = lm[a];
    const q = lm[b];
    if (!p || !q || p.visibility < 0.3 || q.visibility < 0.3) continue;
    const A = P(p);
    const B = P(q);
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(B.x, B.y);
    ctx.stroke();
  }
  // The app's overlay at a keyframe: each scored check's dot and where the
  // joint should be (tuned windows), the picked one bright.
  const k = S.keyframe;
  const res = S.shot ? S.results.get(S.shot) : null;
  if (!k || !res) return;
  const results = res.score.form.standards.filter((x) => x.keyframe === k);
  if (!results.length) return;
  const geo = checkGeometry(
    lm,
    shot.keyframes as ShotKeyframes,
    results as CheckResult[],
  );
  const pick = S.pick && geo[S.pick] ? S.pick : (results[0]?.id ?? null);
  const showAll = $<HTMLInputElement>("showAll").checked;
  if (showAll)
    for (const x of results) {
      const z = geo[x.id]?.zone;
      if (z && x.id !== pick) drawZone(ctx, z, P, false);
    }
  const sel = pick ? geo[pick] : undefined;
  if (sel?.zone) drawZone(ctx, sel.zone, P, true);
  c.dataset.zone = sel?.zone?.kind ?? "";
  if (sel && sel.limbs.length > 1) {
    const pts = sel.limbs.map(P);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  for (const x of results) {
    const g = geo[x.id];
    if (!g?.dot) continue;
    const d = P(g.dot);
    const z = x.score;
    ctx.fillStyle =
      z === null ? "#888" : z <= 0 ? "#3ddc84" : z <= 3 ? "#ffc24b" : "#ff5c5c";
    ctx.beginPath();
    ctx.arc(d.x, d.y, x.id === pick ? 8 : 5.5, 0, 7);
    ctx.fill();
    if (x.id === pick) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  const label = sel?.label ?? (pick ? checkName(pick) : "");
  if (sel?.dot && label) {
    const d = P(sel.dot);
    ctx.font = "600 12px system-ui, sans-serif";
    const tw = ctx.measureText(label).width;
    const lx = Math.min(Math.max(4, d.x + 14), c.clientWidth - tw - 16);
    const ly = Math.max(14, d.y - 18);
    ctx.fillStyle = "rgb(16 19 26 / 85%)";
    ctx.fillRect(lx, ly - 10, tw + 12, 20);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(label, lx + 6, ly);
  }
}
window.addEventListener("resize", () => draw());
$("video").addEventListener("seeked", () => draw());
$("video").addEventListener("loadedmetadata", () => draw());
$("showAll").addEventListener("change", () => draw());
$("range").addEventListener("input", (e) =>
  seek(Number((e.target as HTMLInputElement).value)),
);
$("prev").addEventListener("click", () => seek(S.pos - 1));
$("next").addEventListener("click", () => seek(S.pos + 1));
$("play").addEventListener("click", () => {
  const shot = curShot();
  if (!shot) return;
  S.playing = !S.playing;
  $("play").textContent = S.playing ? "⏸" : "▶";
  if (!S.playing) return;
  const v = $<HTMLVideoElement>("video");
  const hi = Number($<HTMLInputElement>("range").max);
  if (S.pos >= hi) seek(Number($<HTMLInputElement>("range").min));
  let last = performance.now();
  const fps = S.poses.get(shot.source)?.fps ?? 30;
  if (v.src) void v.play();
  const tick = (now: number) => {
    if (!S.playing) {
      v.pause();
      return;
    }
    if (now - last >= 1000 / fps) {
      last = now;
      if (S.pos >= hi) {
        S.playing = false;
        $("play").textContent = "▶";
        v.pause();
        return;
      }
      S.playing = false; // seek() must not move the video while playing
      seek(S.pos + 1);
      S.playing = true;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
$("videoFile").addEventListener("change", (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  const shot = curShot();
  if (!file || !shot) return;
  S.videos.set(shot.source, URL.createObjectURL(file));
  void selectShot(S.shot!);
  toast(`Video attached to ${shot.source.split("/").slice(-2).join("/")}`);
});

// ---- windows -------------------------------------------------------------------

/** Every shot's measured value per check (and fault), for the strips. */
function valuesFor(
  id: string,
): { v: number; z: number | null; g: string; player: string }[] {
  const out: { v: number; z: number | null; g: string; player: string }[] = [];
  for (const s of S.shots) {
    if (!S.groups.has(groupOf(s))) continue;
    const r = S.results.get(shotKey(s));
    let v: number | null = null;
    let z: number | null = null;
    const it = r?.items.find((i) => i.id === id);
    if (it) {
      v = it.value;
      z = it.zone;
    } else if (id.startsWith("fault.")) {
      v =
        (
          s.keyframes.faults as
            | Record<string, { value: number | null }>
            | undefined
        )?.[id.slice(6)]?.value ?? null;
    } else {
      const m = s.keyframes.checks[id];
      v = m && m.reliable && Number.isFinite(m.value) ? m.value : null;
    }
    if (v !== null && Number.isFinite(v))
      out.push({ v, z, g: groupOf(s), player: s.player });
  }
  return out;
}

const STRIP_H = 46;
interface StripScale {
  lo: number;
  hi: number;
  toX: (v: number) => number;
  toV: (x: number) => number;
  w: number;
}
function stripScale(id: string, w: number): StripScale {
  const vals = valuesFor(id).map((x) => x.v);
  const p = S.params!;
  const win = id.startsWith("fault.") ? p.faults[id.slice(6)] : p.checks[id];
  const ideal = id.startsWith("fault.") ? null : p.checks[id]!.ideal;
  const data = [...vals];
  // Off-scale bounds (one-sided zones like −3) don't stretch the strip.
  const span0 = vals.length ? Math.max(...vals) - Math.min(...vals) : 1;
  const near = (b: number) =>
    !vals.length ||
    (b >= Math.min(...vals) - span0 && b <= Math.max(...vals) + span0);
  for (const b of [win?.passMin, win?.passMax, ideal?.[0], ideal?.[1]])
    if (b !== undefined && near(b)) data.push(b);
  let lo = Math.min(...data);
  let hi = Math.max(...data);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) [lo, hi] = [0, 1];
  const pad = (hi - lo || 1) * 0.08;
  lo -= pad;
  hi += pad;
  const L = 8;
  const R = w - 8;
  return {
    lo,
    hi,
    w,
    toX: (v) =>
      L + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (R - L),
    toV: (x) => lo + ((x - L) / (R - L)) * (hi - lo),
  };
}

function stripSvg(id: string, w: number): string {
  const p = S.params!;
  const isFault = id.startsWith("fault.");
  const win = isFault ? p.faults[id.slice(6)]! : p.checks[id]!;
  const app = isFault ? S.app!.faults[id.slice(6)]! : S.app!.checks[id]!;
  const sc = stripScale(id, w);
  const X = sc.toX;
  const y0 = 6;
  const y1 = STRIP_H - 6;
  let s = `<svg class="strip" data-id="${id}" viewBox="0 0 ${w} ${STRIP_H}" width="${w}" height="${STRIP_H}">`;
  s += `<rect x="0" y="0" width="${w}" height="${STRIP_H}" fill="#181b21" rx="4"/>`;
  // Zone (+ the app's, dashed), ideal band.
  s += `<rect x="${X(win.passMin)}" y="${y0}" width="${Math.max(1, X(win.passMax) - X(win.passMin))}" height="${y1 - y0}" fill="rgb(61 220 132 / 10%)" stroke="rgb(61 220 132 / 55%)"/>`;
  if (!isFault) {
    const ideal = (win as TuneParams["checks"][string]).ideal;
    const lo = Math.max(win.passMin, Math.min(ideal[0], win.passMax));
    const hi = Math.min(win.passMax, Math.max(ideal[1], win.passMin));
    s += `<rect x="${X(lo)}" y="${y0 + 8}" width="${Math.max(1, X(hi) - X(lo))}" height="${y1 - y0 - 16}" fill="rgb(61 220 132 / 22%)"/>`;
  }
  if (app.passMin !== win.passMin || app.passMax !== win.passMax)
    s += `<rect x="${X(app.passMin)}" y="${y0 - 3}" width="${Math.max(1, X(app.passMax) - X(app.passMin))}" height="${y1 - y0 + 6}" fill="none" stroke="#9aa1b0" stroke-dasharray="3 3"/>`;
  // Shots.
  const vals = valuesFor(id);
  vals.forEach((x, i) => {
    const col =
      x.z === null
        ? "#6b7280"
        : x.z <= 0
          ? "#3ddc84"
          : x.z <= 3
            ? "#ffc24b"
            : "#ff5c5c";
    const yy = y0 + 4 + ((i * 7) % (y1 - y0 - 8));
    const shape =
      x.g === "fault-clip" || x.g === "loaded"
        ? `<rect x="${X(x.v) - 3}" y="${yy - 3}" width="6" height="6" fill="${col}" stroke="#000" stroke-width=".5"><title>${esc(x.player)}: ${fmt(x.v)}</title></rect>`
        : `<circle cx="${X(x.v)}" cy="${yy}" r="3.2" fill="${col}" stroke="#000" stroke-width=".5" opacity="${x.g === "comparison" ? 0.6 : 1}"><title>${esc(x.player)}: ${fmt(x.v)}</title></circle>`;
    s += shape;
  });
  // Handles (drag): zone edges.
  for (const [edge, v] of [
    ["passMin", win.passMin],
    ["passMax", win.passMax],
  ] as const)
    if (v >= sc.lo && v <= sc.hi)
      s += `<rect class="h" data-edge="${edge}" x="${X(v) - 4}" y="0" width="8" height="${STRIP_H}" fill="rgb(255 255 255 / 0%)" style="cursor:ew-resize"/><line x1="${X(v)}" x2="${X(v)}" y1="0" y2="${STRIP_H}" stroke="#3ddc84" stroke-width="2" pointer-events="none"/>`;
  s += `<text x="4" y="${STRIP_H - 3}" fill="#6b7280" font-size="9">${fmt(sc.lo)}</text><text x="${w - 4}" y="${STRIP_H - 3}" fill="#6b7280" font-size="9" text-anchor="end">${fmt(sc.hi)}</text>`;
  return s + `</svg>`;
}

function numInput(
  id: string,
  field: string,
  v: number,
  appV: number,
  step = "any",
): string {
  const changed = Math.abs(v - appV) > 1e-9;
  return `<input type="number" step="${step}" data-id="${id}" data-f="${field}" value="${+v.toFixed(4)}" class="${changed ? "changed" : ""}" title="app: ${+appV.toFixed(4)}"/>`;
}

let winBuilt = false;
function renderWindows(force: boolean): void {
  const el = $("winMain");
  const p = S.params!;
  const app = S.app!;
  const w = Math.max(320, el.clientWidth - 40);
  if (winBuilt && !force) {
    // Live: only the strips and stats (keeps input focus while typing).
    el.querySelectorAll<SVGSVGElement>("svg.strip").forEach((svg) => {
      svg.outerHTML = stripSvg(svg.dataset.id!, w);
    });
    el.querySelectorAll<HTMLElement>(".stats").forEach(
      (s) => (s.innerHTML = statsHtml(s.dataset.id!)),
    );
    el.querySelectorAll<HTMLInputElement>("input[data-f]").forEach((i) =>
      syncInput(i),
    );
    return;
  }
  winBuilt = true;
  let html = `<div class="legend"><span><i style="background:rgb(61 220 132 / 25%);border:1px solid rgb(61 220 132 / 55%)"></i>zone (drag the edges)</span>
    <span><i style="background:rgb(61 220 132 / 40%)"></i>ideal band</span><span><i style="border:1px dashed #9aa1b0"></i>app zone</span>
    <span>● pro ◦ comparison ■ my / loaded clips — coloured by the tuned 0–10</span></div>`;
  html += `<h3>Score</h3><div class="win"><div class="top">
    <label>Edge points ${numInput("scoring", "edgePoints", p.scoring.edgePoints, app.scoring.edgePoints, "1")}</label>
    <label>Per ramp outside ${numInput("scoring", "perRamp", p.scoring.perRamp, app.scoring.perRamp, "1")}</label>
    <label>Failing fault ${numInput("scoring", "faultPoints", p.scoring.faultPoints, app.scoring.faultPoints, "1")}</label>
    <label>Worst-item weight ${numInput("scoring", "worstWeight", p.scoring.worstWeight, app.scoring.worstWeight, "0.05")}</label>
    </div><p class="note">Shot = (1 − w) × mean item + w × worst item. Item: 100 inside the ideal band, the edge points at the zone edge, minus per-ramp points for each ramp outside.</p></div>`;
  for (const [title, keys] of [
    [
      "Sequencing",
      Object.keys(p.checks).filter((k) => SEQUENCING_KEYS.includes(k)),
    ],
    ["Form", Object.keys(p.checks).filter((k) => !SEQUENCING_KEYS.includes(k))],
  ] as const) {
    html += `<h3>${title}</h3>`;
    for (const id of keys) {
      const c = p.checks[id]!;
      const a = app.checks[id]!;
      const unit = CHECK_DEFS[parseCheckKey(id)!.check].unit;
      html += `<div class="win"><div class="top"><span class="name">${esc(checkName(id))}<small>${checkKf(id)} · ${unit}</small></span>
        <label><input type="checkbox" data-id="${id}" data-f="scored" ${c.scored ? "checked" : ""}/> scored</label>
        <label>zone ${numInput(id, "passMin", c.passMin, a.passMin)} – ${numInput(id, "passMax", c.passMax, a.passMax)}</label>
        <label>ramp ${numInput(id, "rampSd", c.rampSd, a.rampSd)}</label>
        <label>ideal ${numInput(id, "ideal0", c.ideal[0], a.ideal[0])} – ${numInput(id, "ideal1", c.ideal[1], a.ideal[1])}</label>
        <span class="stats" data-id="${id}">${statsHtml(id)}</span></div>${stripSvg(id, w)}</div>`;
    }
  }
  html += `<h3>Faults</h3>`;
  for (const [id, f] of Object.entries(p.faults)) {
    const a = app.faults[id]!;
    html += `<div class="win"><div class="top"><span class="name">${esc(checkName(`fault.${id}`))}<small>pass / fail · ${S.params!.scoring.faultPoints} points when failing</small></span>
      <label><input type="checkbox" data-id="fault.${id}" data-f="enabled" ${f.enabled ? "checked" : ""}/> on</label>
      <label>passes ${numInput(`fault.${id}`, "passMin", f.passMin, a.passMin)} – ${numInput(`fault.${id}`, "passMax", f.passMax, a.passMax)}</label>
      <span class="stats" data-id="fault.${id}">${statsHtml(`fault.${id}`)}</span></div>${stripSvg(`fault.${id}`, w)}</div>`;
  }
  el.innerHTML = html;
}

function statsHtml(id: string): string {
  const vals = valuesFor(id);
  const pros = vals.filter(
    (x) => x.g === "band" || x.g === "comparison" || x.g === "youth",
  );
  const mine = vals.filter((x) => x.g === "fault-clip" || x.g === "loaded");
  const out = (xs: typeof vals) => xs.filter((x) => (x.z ?? 0) > 0).length;
  return `pros/youth outside: <b>${out(pros)}</b>/${pros.length} · my clips outside: <b>${out(mine)}</b>/${mine.length}`;
}

function syncInput(i: HTMLInputElement): void {
  if (document.activeElement === i) return;
  const v = paramValue(i.dataset.id!, i.dataset.f!);
  if (i.type === "checkbox") i.checked = !!v;
  else {
    i.value = String(+Number(v).toFixed(4));
    const a = paramValue(i.dataset.id!, i.dataset.f!, S.app!);
    i.classList.toggle("changed", Math.abs(Number(v) - Number(a)) > 1e-9);
  }
}

function paramValue(
  id: string,
  f: string,
  p: TuneParams = S.params!,
): number | boolean {
  if (id === "scoring") return p.scoring[f as keyof TuneParams["scoring"]];
  if (id.startsWith("fault.")) return p.faults[id.slice(6)]![f as "passMin"];
  const c = p.checks[id]!;
  if (f === "ideal0") return c.ideal[0];
  if (f === "ideal1") return c.ideal[1];
  return c[f as "passMin"];
}

function setParam(id: string, f: string, v: number | boolean): void {
  const p = S.params!;
  if (typeof v === "number" && !Number.isFinite(v)) return;
  if (id === "scoring") S.params = { ...p, scoring: { ...p.scoring, [f]: v } };
  else if (id.startsWith("fault.")) {
    const k = id.slice(6);
    S.params = {
      ...p,
      faults: { ...p.faults, [k]: { ...p.faults[k]!, [f]: v } },
    };
  } else {
    const c = p.checks[id]!;
    const next =
      f === "ideal0"
        ? { ...c, ideal: [v as number, c.ideal[1]] as const }
        : f === "ideal1"
          ? { ...c, ideal: [c.ideal[0], v as number] as const }
          : { ...c, [f]: v };
    S.params = { ...p, checks: { ...p.checks, [id]: next } };
  }
  update();
}

$("winMain").addEventListener("input", (e) => {
  const i = e.target as HTMLInputElement;
  if (!i.dataset.f) return;
  setParam(
    i.dataset.id!,
    i.dataset.f,
    i.type === "checkbox" ? i.checked : Number(i.value),
  );
  if (i.type !== "checkbox")
    i.classList.toggle(
      "changed",
      Math.abs(
        Number(i.value) -
          Number(paramValue(i.dataset.id!, i.dataset.f, S.app!)),
      ) > 1e-9,
    );
});

// Drag a zone edge on a strip.
let drag: {
  id: string;
  edge: "passMin" | "passMax";
  svg: SVGSVGElement;
} | null = null;
$("winMain").addEventListener("pointerdown", (e) => {
  const h = (e.target as Element).closest(".h") as SVGElement | null;
  if (!h) return;
  const svg = h.closest("svg") as SVGSVGElement;
  drag = {
    id: svg.dataset.id!,
    edge: h.dataset.edge as "passMin" | "passMax",
    svg,
  };
  e.preventDefault();
});
window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const svg = document.querySelector<SVGSVGElement>(
    `svg.strip[data-id="${drag.id}"]`,
  );
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  const sc = stripScale(drag.id, Number(svg.getAttribute("width")));
  const x = ((e.clientX - rect.left) / rect.width) * sc.w;
  const raw = sc.toV(x);
  const step = Math.pow(
    10,
    Math.floor(Math.log10(Math.max(1e-9, sc.hi - sc.lo))) - 2,
  );
  setParam(drag.id, drag.edge, Math.round(raw / step) * step);
});
window.addEventListener("pointerup", () => (drag = null));

function renderSideRanks(): void {
  const rows = [...S.rows].sort(
    (a, b) => (b.overall ?? -1) - (a.overall ?? -1),
  );
  let html = `<h3 style="margin-top:0">Rankings (live)</h3><table><thead><tr><th>#</th><th>Player</th><th class="num">Overall</th><th class="num">Seq</th><th class="num">Form</th></tr></thead><tbody>`;
  for (const r of rows) {
    const a = S.rowsApp.find((x) => x.player === r.player);
    html += `<tr><td>${r.rank.overall ?? "–"} ${rankDelta(r.rank.overall, a?.rank.overall ?? null)}</td><td>${esc(r.player)}</td>
      <td class="num">${s100(r.overall)} ${delta(r.overall, a?.overall ?? null)}</td><td class="num">${s100(r.sequencing)}</td><td class="num">${s100(r.form)}</td></tr>`;
  }
  $("winSide").innerHTML = html + `</tbody></table>`;
}

// ---- rankings ------------------------------------------------------------------

function renderRankings(): void {
  const el = $("rankMain");
  const items = Object.keys(S.params!.checks).filter(
    (k) => S.params!.checks[k]!.scored,
  );
  let html = `<div class="filters"><b>Include</b>${Object.entries(GROUP_NAME)
    .filter(([g]) => g !== "loaded" || S.loadedN > 0)
    .map(
      ([g, n]) =>
        `<label><input type="checkbox" data-g="${g}" ${S.groups.has(g) ? "checked" : ""}/> ${n}</label>`,
    )
    .join(
      "",
    )}<span class="dim">Ranks are among the included players. ▲▼ = change from the app's windows.</span></div>`;
  const cols: [string, string][] = [
    ["player", "Player"],
    ["shots", "Shots"],
    ["overall", "Overall"],
    ["sequencing", "Sequencing"],
    ["form", "Form"],
    ...items.map(
      (id) =>
        [id, `${checkName(id)}<br><span class="dim">${checkKf(id)}</span>`] as [
          string,
          string,
        ],
    ),
    ["faults", 'Faults<br><span class="dim">failing</span>'],
  ];
  const fails = new Map<string, number>();
  for (const x of S.results.values())
    if (S.groups.has(groupOf(x.shot)))
      fails.set(
        x.shot.player,
        (fails.get(x.shot.player) ?? 0) +
          x.items.filter((i) => i.kind === "fault" && (i.zone ?? 0) > 0).length,
      );
  const val = (r: PlayerRow, k: string): number | string | null =>
    k === "player"
      ? r.player
      : k === "shots"
        ? r.shots
        : k === "faults"
          ? (fails.get(r.player) ?? 0)
          : k in r.rank
            ? (r[k as RankKey] as number | null)
            : (r.zones[k] ?? null);
  const rows = [...S.rows].sort((a, b) => {
    const x = val(a, S.sort.key);
    const y = val(b, S.sort.key);
    if (x === null) return 1;
    if (y === null) return -1;
    return (
      (typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number)) *
      S.sort.dir
    );
  });
  html += `<table><thead><tr>${cols
    .map(
      ([k, n]) =>
        `<th class="sort ${["player"].includes(k) ? "" : "num"}" data-k="${k}">${n}${S.sort.key === k ? (S.sort.dir < 0 ? " ▼" : " ▲") : ""}</th>`,
    )
    .join("")}</tr></thead><tbody>`;
  for (const r of rows) {
    const a = S.rowsApp.find((x) => x.player === r.player);
    const score = (k: RankKey) =>
      `<td class="num">${s100(r[k])} ${delta(r[k], a?.[k] ?? null)}<br><span class="dim">#${r.rank[k] ?? "–"}</span> ${rankDelta(r.rank[k], a?.rank[k] ?? null)}</td>`;
    html += `<tr><td>${esc(r.player)}<br><span class="dim">${GROUP_NAME[r.group === "pro" ? (r.inBands ? "band" : "comparison") : r.group]}</span></td><td class="num">${r.shots}</td>
      ${score("overall")}${score("sequencing")}${score("form")}
      ${items.map((id) => `<td class="num">${zoneHtml(r.zones[id] ?? null)}</td>`).join("")}
      <td class="num">${fails.get(r.player) ? `<span class="z r">${fails.get(r.player)}</span>` : `<span class="dim">0</span>`}</td></tr>`;
  }
  html += `</tbody></table><p class="note">Overall = the app's shot score, averaged over the player's shots. Sequencing = legs at arrival / set point and the hold; Form = the other scored standards and failing faults, each scored the same way. Metric columns: mean 0–10 (0 inside the zone).</p>`;
  el.innerHTML = html;
}
$("rankMain").addEventListener("click", (e) => {
  const th = (e.target as HTMLElement).closest<HTMLElement>("th.sort");
  if (!th) return;
  const k = th.dataset.k!;
  S.sort = {
    key: k,
    dir: S.sort.key === k ? -S.sort.dir : k === "player" ? 1 : -1,
  };
  renderRankings();
});
$("rankMain").addEventListener("change", (e) => {
  const i = e.target as HTMLInputElement;
  if (!i.dataset.g) return;
  if (i.checked) S.groups.add(i.dataset.g);
  else S.groups.delete(i.dataset.g);
  update();
});

// ---- tabs, reset ---------------------------------------------------------------

document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    S.tab = b.dataset.tab!;
    document
      .querySelectorAll(".tabs button")
      .forEach((x) => x.classList.toggle("on", x === b));
    document
      .querySelectorAll(".view")
      .forEach((v) => v.classList.toggle("on", v.id === `view-${S.tab}`));
    if (S.tab === "windows") renderWindows(true);
    renderAll();
  }),
);
$("reset").addEventListener("click", () => {
  if (!S.app || !confirm("Reset every window to the app's current values?"))
    return;
  S.params = S.app;
  winBuilt = false;
  update();
  if (S.tab === "windows") requestAnimationFrame(() => renderWindows(true));
});

// ---- export / saved ------------------------------------------------------------

function currentExport(name: string) {
  return exportParams(name, S.app!, S.params!, S.rows);
}
$("openExport").addEventListener("click", () => {
  const ch = diffParams(S.app!, S.params!);
  const n = $<HTMLInputElement>("exName");
  if (!n.value) n.value = `tuning-${new Date().toISOString().slice(0, 10)}`;
  $("exChanges").innerHTML = ch.length
    ? `<b>${ch.length} change${ch.length > 1 ? "s" : ""} from the app:</b><br>` +
      ch
        .map(
          (c) =>
            `${esc(c.id)} ${c.field}: ${esc(JSON.stringify(c.app))} → <b>${esc(JSON.stringify(c.tuned))}</b>`,
        )
        .join("<br>")
    : "No changes from the app yet.";
  $<HTMLDialogElement>("exportDlg").showModal();
});
$("exCancel").addEventListener("click", () =>
  $<HTMLDialogElement>("exportDlg").close(),
);
$("exDownload").addEventListener("click", () => {
  const name = $<HTMLInputElement>("exName").value || "tuning";
  const blob = new Blob([JSON.stringify(currentExport(name), null, 2)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$("exSave").addEventListener("click", async () => {
  const name = $<HTMLInputElement>("exName").value || "tuning";
  const r = await fetch("/api/tune/exports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, data: currentExport(name) }),
  });
  const j = (await r.json()) as { path?: string; error?: string };
  toast(r.ok ? `Saved ${j.path}` : `Save failed: ${j.error}`);
  if (r.ok) $<HTMLDialogElement>("exportDlg").close();
});

function applyImported(x: unknown, what: string): void {
  S.params = importParams(S.app!, x);
  winBuilt = false;
  update();
  if (S.tab === "windows") requestAnimationFrame(() => renderWindows(true));
  toast(`Loaded ${what}`);
}
$("openSaved").addEventListener("click", async () => {
  const j = (await (await fetch("/api/tune/exports")).json()) as {
    exports: string[];
  };
  $("savedList").innerHTML = j.exports.length
    ? j.exports
        .map(
          (n) =>
            `<div class="row"><span style="width:auto;flex:1;color:var(--text)">${esc(n)}</span><button class="btn" data-n="${esc(n)}">Load</button></div>`,
        )
        .join("")
    : "None saved yet (reference-data/tuning/).";
  $<HTMLDialogElement>("savedDlg").showModal();
});
$("savedList").addEventListener("click", async (e) => {
  const n = (e.target as HTMLElement).dataset.n;
  if (!n) return;
  const r = await fetch(`/api/tune/exports/${encodeURIComponent(n)}`);
  if (r.ok) applyImported(await r.json(), n);
  $<HTMLDialogElement>("savedDlg").close();
});
$("importFile").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    applyImported(JSON.parse(await f.text()), f.name);
  } catch (err) {
    toast(`Not a tuning file: ${(err as Error).message}`);
  }
  $<HTMLDialogElement>("savedDlg").close();
});
$("savedClose").addEventListener("click", () =>
  $<HTMLDialogElement>("savedDlg").close(),
);

// ---- load poses ----------------------------------------------------------------

interface LabelsFile {
  shots: {
    shotNumber: number;
    startFrame: number;
    endFrame: number;
    status?: string;
  }[];
}

/** The cache's labeled-window measurement (metric-cache.ts windowKeyframes). */
function windowKeyframes(
  poses: Poses,
  start: number,
  end: number,
  hand: "left" | "right",
): ShotKeyframes {
  const frames = poses.frames
    .filter(
      (f) =>
        f.frameIndex >= start - POSE_PAD_BEFORE &&
        f.frameIndex <= end + POSE_PAD_AFTER,
    )
    .filter((f) => f.landmarks && f.landmarks.length > 0)
    .map((f) => ({
      frameIndex: f.frameIndex,
      t: f.timestamp,
      landmarks: f.landmarks!.map((l) => ({
        x: l.x,
        y: l.y,
        visibility: l.visibility ?? 1,
      })),
    }));
  return keyframesForPoses(
    { fps: poses.fps ?? 30, width: poses.width, height: poses.height, frames },
    hand,
  );
}

$("openLoad").addEventListener("click", () => {
  $("ldMsg").textContent = "";
  $<HTMLDialogElement>("loadDlg").showModal();
});
$("ldCancel").addEventListener("click", () =>
  $<HTMLDialogElement>("loadDlg").close(),
);
$("ldGo").addEventListener("click", async () => {
  const msg = $("ldMsg");
  const pf = $<HTMLInputElement>("ldPoses").files?.[0];
  if (!pf) {
    msg.textContent = "Pick a poses.json.";
    return;
  }
  msg.textContent = "Measuring…";
  await new Promise((r) => setTimeout(r, 20));
  try {
    const hand = $<HTMLSelectElement>("ldHand").value as "left" | "right";
    const name =
      $<HTMLInputElement>("ldName").value.trim() ||
      pf.name.replace(/\.json$/i, "");
    const raw = JSON.parse(await pf.text()) as Poses & { poses?: Poses };
    const poses: Poses = raw.frames ? raw : raw.poses!;
    if (!poses?.frames?.length) throw new Error("no frames in the file");
    const lf = $<HTMLInputElement>("ldLabels").files?.[0];
    const key = `loaded/${++S.loadedN}-${name}`;
    let shots: Shot[] = [];
    let rejected = 0;
    let rebased = false;
    if (lf) {
      const labels = JSON.parse(await lf.text()) as LabelsFile;
      const approved = labels.shots.filter((s) => s.status === "approved");
      const use = approved.length ? approved : labels.shots;
      shots = use.map((s) => ({
        id: `${name} #${s.shotNumber}`,
        player: name,
        group: "loaded" as ShotGroup,
        source: key,
        keyframes: windowKeyframes(poses, s.startFrame, s.endFrame, hand),
      }));
    } else {
      // The live-practice core, as for the fault clips: timestamps in seconds.
      const last = poses.frames.at(-1)!;
      const ms = last.timestamp > (last.frameIndex / (poses.fps ?? 30)) * 10;
      const pose = {
        ...poses,
        fps: poses.fps ?? 30,
        frames: poses.frames.map((f) => ({
          ...f,
          timestamp: ms ? f.timestamp / 1000 : f.timestamp,
        })),
      } as unknown as PoseData;
      const out = analyzeAndScore(
        pose,
        { shootingHand: hand, profile: "pro-form" },
        S.data!.targets,
      );
      rejected = out.rejected.length;
      rebased = true;
      shots = out.shots
        .filter((s) => s.analysis.keyframes)
        .map((s, i) => ({
          id: `${name} #${i + 1}`,
          player: name,
          group: "loaded" as ShotGroup,
          source: key,
          keyframes: s.analysis.keyframes!,
        }));
    }
    if (!shots.length)
      throw new Error(
        `no shots found${rejected ? ` (${rejected} rejected by the view check)` : ""}`,
      );
    S.sources.set(key, { key, poses: true, video: null, rebased });
    S.poses.set(key, poses);
    S.lmFrames.set(
      key,
      poses.frames.filter((f) => f.landmarks && f.landmarks.length > 0),
    );
    const vf = $<HTMLInputElement>("ldVideo").files?.[0];
    if (vf) S.videos.set(key, URL.createObjectURL(vf));
    S.shots = [...S.shots, ...shots];
    S.appResults.clear();
    S.groups.add("loaded");
    rescore();
    $<HTMLDialogElement>("loadDlg").close();
    toast(
      `${shots.length} shot${shots.length > 1 ? "s" : ""} measured${rejected ? `, ${rejected} rejected by the view check` : ""}`,
    );
    await selectShot(shotKey(shots[0]!));
    renderAll();
  } catch (err) {
    msg.textContent = `Could not measure: ${(err as Error).message}`;
  }
});

void boot().catch((e) => {
  document.body.insertAdjacentHTML(
    "afterbegin",
    `<p style="padding:10px;background:#5a1f1f">Could not load: ${esc(String(e))}</p>`,
  );
});
