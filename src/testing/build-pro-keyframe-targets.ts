#!/usr/bin/env npx tsx
/**
 * Builds the app's keyframe-check targets from the REVIEWED pro library
 * (reference-data/players), and the statistics behind them.
 *
 *   npm run targets:build:pros:keyframes [-- --dry-run] [-- --root <dir>]
 *
 * Reads approved attempts only. Each is measured as the app measures a
 * user's shot (detected keyframes, same padding) with the body-width camera
 * angle corrected for (src/pro-reference/keyframe-build.ts). Writes:
 *   app/static/reference/live-targets-keyframes.json  (what the app scores against)
 *   reference-data/pro-keyframe-profiles.json         (per-pro values + scores)
 *   reference-data/pro-keyframe-report.md             (statistics, committed)
 *
 * Config (optional): reference-data/keyframe-targets-config.json — see
 * KeyframeBuildConfig. --dry-run writes only the report.
 */
import * as fs from "fs";
import * as path from "path";
import { estimateProportions } from "../metrics/v3";
import {
  CHECK_DEFS,
  KEYFRAMES,
  KEYFRAME_NAME,
  parseCheckKey,
  applyCoachTargets,
  type CoachTargets,
  type KeyframeTargets,
} from "../metrics/keyframes";
import { frontalFor, upgradeLabels } from "../pro-reference";
import {
  buildProKeyframeTargets,
  checkExclusion,
  keyframeAngleLimit,
  keyframeBuildConfig,
  measureKeyframeAttempt,
  scoreAttempt,
  wholeScore,
  type KeyframeAttemptValues,
  type KeyframePoseFile,
} from "../pro-reference/keyframe-build";
import { listLibrary } from "../pro-reference/library";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const rootArg = args.indexOf("--root");
const root = path.resolve(
  rootArg >= 0 ? args[rootArg + 1]! : "reference-data/players",
);
const dataDir = path.resolve(root, "..");
const configPath = path.join(dataDir, "keyframe-targets-config.json");
const coachPath = path.join(dataDir, "coach-targets.json");
const targetsPath = path.resolve(
  "app/static/reference/live-targets-keyframes.json",
);
const profilesPath = path.join(dataDir, "pro-keyframe-profiles.json");
const reportPath = path.join(dataDir, "pro-keyframe-report.md");

const readJson = (p: string): unknown =>
  fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;

const mean = (xs: readonly number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : NaN;
};
const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : "–");
const UNIT: Record<string, string> = {
  deg: "°",
  torso: " torso",
  thigh: " thigh",
  arm: " arm",
  s: " s",
  ms: " ms",
};
const digits = (unit: string) => (unit === "deg" || unit === "ms" ? 0 : 2);

async function main(): Promise<void> {
  const cfg = keyframeBuildConfig(readJson(configPath));
  const library = await listLibrary(root);
  const attempts: KeyframeAttemptValues[] = [];
  const players: Record<
    string,
    { name: string; shootingHand: "left" | "right" }
  > = {};
  const excluded: { where: string; why: string }[] = [];
  const left = new Map<string, Map<string, number>>(); // check → reason → count
  const appAgree: { id: string; diff: number }[] = [];
  const detectedByApp: { clip: string; reviewed: number; appFound: number }[] =
    [];
  const angles: { player: string; angle: number; open: boolean }[] = [];
  // Every usable value regardless of the angle limit (for the angle study).
  const anyAngle: AngleRow[] = [];

  for (const p of library) {
    // Comparison players are reported, never part of the bands.
    if (p.bands === false) continue;
    players[p.id] = { name: p.name, shootingHand: p.shootingHand };
    const clips = p.clips
      .filter((c) => c.poses)
      .map((c) => ({
        id: c.id,
        poses: readJson(
          path.join(root, p.id, c.id, "poses.json"),
        ) as KeyframePoseFile,
        labels: upgradeLabels(
          readJson(path.join(root, p.id, c.id, "labels.json")) ?? {},
        ),
      }));
    const props = estimateProportions(
      clips.map((c) => ({
        frames: c.poses.frames,
        aspect: c.poses.width / c.poses.height,
      })),
    );
    const frontal = frontalFor(p.calibration, props);
    for (const c of clips) {
      const appFound = c.labels.shots.filter((s) =>
        /app detector/.test(s.notes),
      ).length;
      detectedByApp.push({
        clip: `${p.id}/${c.id}`,
        reviewed: c.labels.shots.filter((s) => s.status !== "unreviewed")
          .length,
        appFound,
      });
      for (const s of c.labels.shots) {
        const where = `${p.id}/${c.id} shot ${s.shotNumber}`;
        if (s.status !== "approved") {
          if (s.status !== "unreviewed")
            excluded.push({ where, why: s.excludeReason ?? s.status });
          continue;
        }
        const m = measureKeyframeAttempt(c.poses, s, {
          shootingHand: p.shootingHand,
          ...(frontal ? { frontal } : {}),
        });
        angles.push({
          player: p.id,
          angle: m.angle,
          open: !!m.autoCamera?.standingOpen,
        });
        const values: Record<string, number> = {};
        for (const id of Object.keys(m.primary.checks)) {
          if (checkExclusion(m, id, s.metricFlags, { [id]: 90 }) === null)
            anyAngle.push({
              id,
              player: p.id,
              angle: m.angle,
              value: m.primary.checks[id]!.value,
            });
          const why = checkExclusion(m, id, s.metricFlags, cfg.angleLimits);
          if (why === null) values[id] = m.primary.checks[id]!.value;
          else {
            const r = why.startsWith("flagged") ? "flagged in review" : why;
            const byR = left.get(id) ?? new Map<string, number>();
            byR.set(r, (byR.get(r) ?? 0) + 1);
            left.set(id, byR);
          }
          // What the camera correction changed (app vs corrected value).
          const a = m.app.checks[id];
          const b = m.primary.checks[id];
          if (a?.reliable && b?.reliable)
            appAgree.push({ id, diff: b.value - a.value });
        }
        attempts.push({
          player: p.id,
          clip: c.id,
          shotNumber: s.shotNumber,
          angle: m.angle,
          values,
        });
      }
    }
  }

  const previous = readJson(targetsPath) as KeyframeTargets | null;
  const result = buildProKeyframeTargets({
    attempts,
    players,
    config: cfg,
    // Overrides hand-set on the Curry placeholder don't carry over to pro data.
    previous:
      previous && /reference-data/.test(previous.builtFrom) ? previous : null,
  });
  // Coach-set targets (reference-data/coach-targets.json): standards get
  // their hand-set band, every other check is style (unscored).
  const coach = readJson(coachPath) as CoachTargets | null;
  if (!coach) throw new Error(`missing ${coachPath}`);
  const targets = applyCoachTargets(result.targets, coach);
  const { profiles, report } = result;

  // ---- scoring pros against the targets -------------------------------------------
  const scored = attempts.map((a) => ({
    a,
    card: scoreAttempt(a.values, targets),
  }));
  // Leave one player out: targets without them, their shots scored against it.
  const lopo = new Map<string, number[]>();
  for (const p of profiles) {
    const without = buildProKeyframeTargets({
      attempts: attempts.filter((a) => a.player !== p.id),
      players,
      config: cfg,
    }).targets;
    const withoutCoached = applyCoachTargets(without, coach);
    lopo.set(
      p.id,
      attempts
        .filter((a) => a.player === p.id)
        .map((a) => scoreAttempt(a.values, withoutCoached).overall)
        .filter((x): x is number => x !== null),
    );
  }
  const perPlayer = profiles.map((p) => {
    const mine = scored.filter((x) => x.a.player === p.id);
    const overall = mine
      .map((x) => x.card.overall)
      .filter((x): x is number => x !== null);
    const checkScores = mine.flatMap((x) => Object.values(x.card.checks));
    const byKf = Object.fromEntries(
      KEYFRAMES.map((k) => [
        k,
        mean(
          mine
            .map((x) => x.card.keyframes[k])
            .filter((v): v is number => v !== null),
        ),
      ]),
    );
    // Checks where this pro sits outside the band most often.
    const off = new Map<string, number[]>();
    for (const x of mine)
      for (const [id, s] of Object.entries(x.card.checks))
        off.set(id, [...(off.get(id) ?? []), s]);
    const worst = [...off]
      .map(([id, ss]) => ({ id, mean: mean(ss), n: ss.length }))
      .filter((w) => w.mean > 0)
      .sort((a, b) => b.mean - a.mean)
      .slice(0, 4);
    return {
      id: p.id,
      name: p.name,
      shots: mine.length,
      overall: mean(overall),
      overallMedian: median(overall),
      overallMin: Math.min(...overall),
      overallMax: Math.max(...overall),
      lopo: mean(lopo.get(p.id) ?? []),
      zeroShare:
        checkScores.filter((s) => wholeScore(s) === 0).length /
        (checkScores.length || 1),
      byKeyframe: byKf,
      worst,
    };
  });

  // ---- outputs ------------------------------------------------------------------------
  const builtAt = targets.generatedAt;
  const profileOut = {
    version: 1,
    catalog: "keyframes",
    builtAt,
    pros: profiles.map((p) => {
      const s = perPlayer.find((x) => x.id === p.id)!;
      return {
        ...p,
        score: {
          overall: round(s.overall, 2),
          overallRange: [round(s.overallMin, 2), round(s.overallMax, 2)],
          leaveOneOut: round(s.lopo, 2),
          checksAtZero: round(s.zeroShare, 3),
        },
        checks: Object.fromEntries(
          Object.entries(p.checks).map(([id, c]) => [
            id,
            { value: round(c.value, 4), spread: round(c.spread, 4), n: c.n },
          ]),
        ),
      };
    }),
    attempts: scored.map(({ a, card }) => ({
      player: a.player,
      clip: a.clip,
      shot: a.shotNumber,
      angle: round(a.angle, 1),
      overall: card.overall === null ? null : round(card.overall, 2),
      values: Object.fromEntries(
        Object.entries(a.values).map(([k, v]) => [k, round(v, 4)]),
      ),
    })),
  };

  const md = reportMd({
    targets,
    report,
    perPlayer,
    profiles,
    attempts,
    excluded,
    left,
    appAgree,
    detectedByApp,
    angles,
    anyAngle,
    cfg,
  });
  fs.writeFileSync(reportPath, md);
  if (!dryRun) {
    fs.writeFileSync(targetsPath, JSON.stringify(targets, null, 2) + "\n");
    fs.writeFileSync(profilesPath, JSON.stringify(profileOut, null, 2) + "\n");
  }
  const nScored = Object.values(targets.checks).filter(
    (c) => c.override?.scored ?? c.scored,
  ).length;
  console.log(
    `${profiles.length} pros, ${attempts.length} approved shots → ${Object.keys(targets.checks).length} checks (${nScored} scored)` +
      (dryRun ? " [dry run: report only]" : ""),
  );
  console.log(`Report: ${path.relative(process.cwd(), reportPath)}`);
}

interface AngleRow {
  id: string;
  player: string;
  angle: number;
  value: number;
}

/** Pooled within-player regression of value on camera angle, per check. */
function angleStudy(rows: readonly AngleRow[]) {
  const ids = [...new Set(rows.map((r) => r.id))].sort();
  return ids.map((id) => {
    const byP = new Map<string, AngleRow[]>();
    for (const r of rows)
      if (r.id === id) byP.set(r.player, [...(byP.get(r.player) ?? []), r]);
    let sxy = 0;
    let sxx = 0;
    const centred: { x: number; y: number }[] = [];
    for (const xs of byP.values()) {
      const ma = mean(xs.map((x) => x.angle));
      const mv = mean(xs.map((x) => x.value));
      for (const x of xs) {
        centred.push({ x: x.angle - ma, y: x.value - mv });
        sxy += (x.angle - ma) * (x.value - mv);
        sxx += (x.angle - ma) ** 2;
      }
    }
    const b = sxx > 0 ? sxy / sxx : NaN;
    const df = centred.length - byP.size - 1;
    const rss = centred.reduce((s, c) => s + (c.y - b * c.x) ** 2, 0);
    const se = df > 0 && sxx > 0 ? Math.sqrt(rss / df / sxx) : NaN;
    const all = rows.filter((r) => r.id === id).map((r) => r.angle);
    return {
      id,
      n: centred.length,
      players: byP.size,
      min: Math.min(...all),
      max: Math.max(...all),
      slope10: b * 10,
      se10: se * 10,
      t: b / se,
      withinSd: df > 0 ? Math.sqrt(rss / df) : NaN,
    };
  });
}

const round = (x: number, d: number) =>
  Number.isFinite(x) ? Number(x.toFixed(d)) : null;

function reportMd(r: {
  targets: ReturnType<typeof buildProKeyframeTargets>["targets"];
  report: ReturnType<typeof buildProKeyframeTargets>["report"];
  perPlayer: {
    id: string;
    name: string;
    shots: number;
    overall: number;
    overallMedian: number;
    overallMin: number;
    overallMax: number;
    lopo: number;
    zeroShare: number;
    byKeyframe: Record<string, number>;
    worst: { id: string; mean: number; n: number }[];
  }[];
  profiles: ReturnType<typeof buildProKeyframeTargets>["profiles"];
  attempts: KeyframeAttemptValues[];
  excluded: { where: string; why: string }[];
  left: Map<string, Map<string, number>>;
  appAgree: { id: string; diff: number }[];
  detectedByApp: { clip: string; reviewed: number; appFound: number }[];
  angles: { player: string; angle: number; open: boolean }[];
  anyAngle: AngleRow[];
  cfg: ReturnType<typeof keyframeBuildConfig>;
}): string {
  const L: string[] = [];
  const t = r.targets;
  const [lo, hi] = r.cfg.percentiles.default;
  L.push(
    "# Pro keyframe targets — statistics",
    "",
    `Generated by \`npm run targets:build:pros:keyframes\` (${t.generatedAt}). ${t.builtFrom}.`,
    "",
    "How the targets are built: each approved attempt is measured exactly as the app measures a user's shot, at the keyframes a reviewer confirmed (or corrected, where the app's detection was wrong), with the camera angle (from body width) corrected for. Per check, every pro counts equally (near-side-on shots weigh more within a pro); the band is the " +
      `${Math.round(lo * 100)}th–${Math.round(hi * 100)}th percentile of the pooled pro shots, the ideal is the median, and the score step (rampSd) is the pooled robust spread (floored per unit). ` +
      `Checks where pros differ far more from each other than any one varies (between ÷ within spread > ${r.cfg.styleRatio}) are style: shown, not scored.`,
    "",
    "## Pros",
    "",
    "Scores use the app's rule: 0 inside the band, +1 per rampSd outside; keyframe score = mean of its checks; overall = mean of the keyframe scores (lower is better, 0 = everything on target). " +
      "**Leave-one-out** = the pro's shots scored against targets built WITHOUT them: how a new, unseen pro-level shooter would score.",
    "",
    "| Pro | Shots | Camera angle | Overall (mean) | Range | Leave-one-out | Checks at 0 | Most often off target |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const p of r.perPlayer) {
    const prof = r.profiles.find((x) => x.id === p.id)!;
    L.push(
      `| ${p.name} | ${p.shots} | ${f(prof.angles[0], 0)}–${f(prof.angles[1], 0)}° | ${f(p.overall, 2)} | ${f(p.overallMin, 2)}–${f(p.overallMax, 2)} | ${f(p.lopo, 2)} | ${f(p.zeroShare * 100, 0)}% | ${p.worst.map((w) => `${w.id} (${f(w.mean, 1)})`).join(", ") || "–"} |`,
    );
  }
  const all = r.perPlayer.map((p) => p.overall).filter(Number.isFinite);
  const allLopo = r.perPlayer.map((p) => p.lopo).filter(Number.isFinite);
  L.push(
    "",
    `Across pros: mean overall ${f(mean(all), 2)} (median pro ${f(median(all), 2)}), leave-one-out ${f(mean(allLopo), 2)}.`,
    "",
    "### Keyframe scores per pro (mean over their shots)",
    "",
    `| Pro | ${KEYFRAMES.map((k) => KEYFRAME_NAME[k]).join(" | ")} |`,
    `|---|${KEYFRAMES.map(() => "---").join("|")}|`,
    ...r.perPlayer.map(
      (p) =>
        `| ${p.name} | ${KEYFRAMES.map((k) => f(p.byKeyframe[k]!, 2)).join(" | ")} |`,
    ),
    "",
    "## Targets per check",
    "",
    "Values in the check's unit (° for angles; torso / thigh lengths; seconds). Pro median = per-pro weighted mean. Scored = a coach-set standard (reference-data/coach-targets.json, docs/coach-targets.md); every other check is style, shown with the pro band. Pro shots at 0 and mean pro score are against the pro band.",
    "",
    "| Check | Scored | Coach target | Pro band | Ideal | rampSd (pro) | Shots | Pros | Pro medians (min–max) | Style ratio | Pro shots at 0 | Mean pro score |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const m of r.report) {
    const c = t.checks[m.id]!;
    const d = digits(c.unit);
    const u = UNIT[c.unit] ?? "";
    const pv = r.profiles
      .map((p) => p.checks[m.id]?.value)
      .filter((x): x is number => x !== undefined);
    L.push(
      `| ${m.id} | ${c.override?.scored ? "yes" : "no"} | ${c.override?.scored ? `${f(c.override.passMin!, d)}–${f(c.override.passMax!, d)}${u}, ramp ${f(c.override.rampSd!, d === 0 ? 0 : 2)}` : "–"} | ${f(c.passMin, d)}–${f(c.passMax, d)}${u} | ${f(c.ideal, d)} | ${f(c.rampSd, d === 0 ? 1 : 3)} | ${m.shots} | ${m.players} | ${pv.length ? `${f(Math.min(...pv), d)}–${f(Math.max(...pv), d)}` : "–"} | ${m.styleRatio === null ? "–" : f(m.styleRatio, 1)} | ${f(m.zeroShare * 100, 0)}% | ${f(m.meanScore, 1)} |`,
    );
  }
  // Per-pro values, scored checks only, compact.
  const ids = r.report.map((m) => m.id);
  L.push(
    "",
    "## Each pro's values",
    "",
    `| Check | ${r.profiles.map((p) => p.name).join(" | ")} |`,
    `|---|${r.profiles.map(() => "---").join("|")}|`,
    ...ids.map((id) => {
      const c = r.targets.checks[id]!;
      const d = digits(c.unit);
      return `| ${id} | ${r.profiles
        .map((p) => {
          const x = p.checks[id];
          return x ? `${f(x.value, d)} ±${f(x.spread, d)}` : "–";
        })
        .join(" | ")} |`;
    }),
    "",
  );
  // Camera angle effect.
  const angs = r.angles.map((a) => a.angle);
  L.push(
    "## Camera angle",
    "",
    `Approved shots were filmed ${f(Math.min(...angs), 0)}–${f(Math.max(...angs), 0)}° off side-on (median ${f(median(angs), 0)}°; estimate from shoulder / hip width over Setup → Set point). Horizontal distances are stretched by 1/cos(angle) before measuring. A check is used only from shots within its angle limit: ${Object.keys(
      CHECK_DEFS,
    )
      .map(
        (c) =>
          `${c} ≤ ${keyframeAngleLimit(`${CHECK_DEFS[c as keyof typeof CHECK_DEFS].keyframes[0]}.${c}`, r.cfg.angleLimits)}°`,
      )
      .join(", ")}.`,
    "",
    "Does the angle bias a check? Within-pro slope of value on camera angle (each pro's shots centred on their own mean, so differences between pros don't count), using every usable value whatever its angle. |t| ≥ 2 marks a slope unlikely to be chance; the angle limits above follow from this table (see keyframe-targets-config.json).",
    "",
    "| Check | Shots | Pros | Angles | Slope per 10° | ± SE | t | Shot-to-shot SD |",
    "|---|---|---|---|---|---|---|---|",
    ...angleStudy(r.anyAngle).map((a) => {
      const d = digits(r.targets.checks[a.id]?.unit ?? "deg");
      return `| ${a.id} | ${a.n} | ${a.players} | ${f(a.min, 0)}–${f(a.max, 0)}° | ${f(a.slope10, d === 0 ? 1 : 3)} | ${f(a.se10, d === 0 ? 1 : 3)} | ${Math.abs(a.t) >= 2 ? `**${f(a.t, 1)}**` : f(a.t, 1)} | ${f(a.withinSd, d === 0 ? 1 : 3)} |`;
    }),
    "",
    "What review and the angle correction changed: each approved shot's value (reviewer's keyframes where the app's were wrong, camera angle corrected) minus what the app itself measures on the same shot (its detected keyframes, no correction). Large maxima are keyframes the app put in the wrong place.",
    "",
    "| Check | Median change | Max change |",
    "|---|---|---|",
  );
  const byId = new Map<string, number[]>();
  for (const a of r.appAgree)
    byId.set(a.id, [...(byId.get(a.id) ?? []), Math.abs(a.diff)]);
  for (const id of ids) {
    const xs = byId.get(id) ?? [];
    if (!xs.length) continue;
    const d = digits(r.targets.checks[id]!.unit);
    const big = Math.max(...xs);
    if (big < (d === 0 ? 0.5 : 0.005)) continue;
    L.push(`| ${id} | ${f(median(xs), d + 1)} | ${f(big, d + 1)} |`);
  }
  // Values left out.
  L.push(
    "",
    "## Values left out of approved shots",
    "",
    "| Check | Reason | Shots |",
    "|---|---|---|",
  );
  for (const id of ids.concat(
    [...r.left.keys()].filter((k) => !ids.includes(k)),
  )) {
    for (const [why, n] of r.left.get(id) ?? [])
      L.push(`| ${id} | ${why} | ${n} |`);
  }
  L.push(
    "",
    "## Attempts",
    "",
    `${r.attempts.length} approved, ${r.excluded.length} excluded.`,
    "",
    "| Clip | Attempts reviewed | Found by the app's shot detector |",
    "|---|---|---|",
    ...r.detectedByApp.map(
      (d) => `| ${d.clip} | ${d.reviewed} | ${d.appFound} |`,
    ),
    "",
    "Excluded:",
    "",
    ...r.excluded.map((e) => `- ${e.where}: ${e.why}`),
    "",
  );
  return L.join("\n");
}

void CHECK_DEFS;
void parseCheckKey;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
