<script lang="ts">
  /**
   * Progress (docs/feedback-v2-plan.md, Phase 6): Sequencing and Form over a
   * range (Today · 7 days · Last 20 · All time): averages and their change, a
   * trend chart, the least consistent and most improved checks, recurring
   * faults and the style mix (information only). Each shot is scored from its
   * stored keyframes (older shots are backfilled on read).
   */
  import { useAppServices } from "$lib/shared/config/services-context";
  import {
    loadEnabledChecks,
    loadKeyframeTargets,
  } from "$lib/features/scoring/keyframes";
  import { scoreStoredShots } from "$lib/features/live-practice/review/scored-shots";
  import {
    PROGRESS_RANGES,
    scoreBand,
    scoreShot,
    summarizeProgress,
    trendDescription,
    type ProgressRange,
    type ProgressShot,
    type TrendPoint,
  } from "$lib/features/scoring/feedback";
  import type { StoredShotAnalysis } from "$lib/features/analysis";
  import { EmptyState } from "$lib/shared/ui";

  const services = useAppServices();

  let range = $state<ProgressRange>("7d");
  let shots = $state.raw<ProgressShot[] | null>(null);

  $effect(() => {
    void load();
  });

  async function load() {
    const player = await services.repos.player.getFirst();
    if (!player) {
      shots = [];
      return;
    }
    const [targets, enabled] = await Promise.all([
      loadKeyframeTargets(),
      loadEnabledChecks(services.repos.settings),
    ]);
    const rows = await services.repos.shot.listByPlayer(player.id, {
      limit: 1000,
    });
    // Older shots get their keyframes computed from the pose track (and
    // saved); shots without one are left out.
    const scored = await scoreStoredShots(
      services.repos.shot,
      rows,
      player.shootingHand,
      targets,
      enabled,
    );
    const out: ProgressShot[] = [];
    for (const { record } of scored) {
      const k = (record.analysis as StoredShotAnalysis).keyframes;
      if (k)
        out.push({ createdAt: record.createdAt, score: scoreShot(k, targets) });
    }
    shots = out;
  }

  const p = $derived(
    shots ? summarizeProgress(shots, range, Date.now()) : null,
  );

  const COLOR = { green: "#3ddc84", yellow: "#ffc24b", red: "#ff5c5c" };
  const SEQ = "#ff7a29";
  const FORM = "#60a5fa";
  const STYLE_COLOR = ["#ff7a29", "#60a5fa", "#98a2b3"];
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const styleText = (label: string, share: number) =>
    `${label.charAt(0).toUpperCase()}${label.slice(1)} ${pct(share)}`;
  const shareColor = (n: number) =>
    n >= 0.8 ? COLOR.green : n >= 0.6 ? COLOR.yellow : COLOR.red;

  // ---- the trend chart (SVG, 326 × 170) ----
  const W = 326;
  const H = 170;
  const X0 = 30;
  const TOP = 10;
  const BOTTOM = 150;
  const chart = $derived.by(() => {
    if (!p || p.trend.length === 0) return null;
    const vals = p.trend
      .flatMap((t) => [t.sequencing, t.form])
      .filter((n): n is number => n !== null);
    const lo = Math.min(60, Math.floor((Math.min(...vals) - 5) / 10) * 10);
    const y = (v: number) => BOTTOM - ((v - lo) / (100 - lo)) * (BOTTOM - TOP);
    const n = p.trend.length;
    const x = (i: number) =>
      n === 1 ? (X0 + W) / 2 : X0 + 4 + (i / (n - 1)) * (W - X0 - 8);
    const trend = p.trend;
    const line = (f: (t: TrendPoint) => number | null) =>
      trend
        .map((t, i) => [i, f(t)] as const)
        .filter(([, v]) => v !== null)
        .map(([i, v]) => ({ x: x(i), y: y(v!) }));
    const grid = [100, 80, 60, 40, 20, 0].filter((g) => g >= lo);
    return {
      grid: grid.map((g) => ({ v: g, y: y(g) })),
      seq: line((t) => t.sequencing),
      form: line((t) => t.form),
    };
  });
  const pts = (l: { x: number; y: number }[]) =>
    l.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");
</script>

<main class="progress" data-testid="insights">
  <h1>Your progress</h1>
  <div class="ranges" role="group" aria-label="Range">
    {#each PROGRESS_RANGES as r (r.key)}
      <button
        aria-pressed={r.key === range}
        data-testid="range-{r.key}"
        onclick={() => (range = r.key)}>{r.label}</button
      >
    {/each}
  </div>

  {#if !p}
    <p class="sub">Loading…</p>
  {:else if p.shotCount === 0}
    <div data-testid="progress-empty">
      <EmptyState
        title="No shots in this range"
        body="Practice some shots and your scores, trend and recurring faults will show up here."
      />
    </div>
  {:else}
    <p class="sub count" data-testid="progress-count">
      {p.shotCount} shot{p.shotCount === 1 ? "" : "s"} over {p.dayCount} day{p.dayCount ===
      1
        ? ""
        : "s"} · everything below is for this range
    </p>

    <section class="avgs" aria-label="Averages">
      {#each [["sequencing", "Sequencing", p.sequencing, p.change.sequencing], ["form", "Form", p.form, p.change.form]] as const as [id, name, v, d] (id)}
        <div class="card avg">
          <p class="lbl">{name}</p>
          <div class="val">
            <span
              class="num"
              data-testid="progress-avg-{id}"
              data-band={scoreBand(v) ?? "none"}
              >{v === null ? "–" : v.toFixed(1)}</span
            >
            {#if d !== null}
              <span
                class="chg"
                data-testid="progress-change-{id}"
                style="color:{d > 0
                  ? COLOR.green
                  : d < 0
                    ? COLOR.red
                    : 'var(--sc-text-dim)'}"
                >{d > 0 ? "▲" : d < 0 ? "▼" : "="}
                {Math.abs(d).toFixed(1)}</span
              >
            {/if}
          </div>
          <p class="sub">{p.changeNote}</p>
        </div>
      {/each}
    </section>

    {#if chart}
      <section class="card" aria-label="Trend">
        <div class="head">
          <p class="lbl">Trend</p>
          <p class="sub">per {p.trendBy}</p>
        </div>
        <svg
          viewBox="0 0 {W} {H}"
          role="img"
          aria-label={trendDescription(p)}
          data-testid="progress-trend"
          data-points={p.trend.length}
        >
          {#each chart.grid as g (g.v)}
            <line x1={X0} y1={g.y} x2={W} y2={g.y} stroke="#2c3342" />
            <text x={X0 - 4} y={g.y + 4} text-anchor="end" class="axis"
              >{g.v}</text
            >
          {/each}
          {#each [[chart.form, FORM], [chart.seq, SEQ]] as const as [l, c], i (i)}
            {#if l.length > 1}
              <polyline
                points={pts(l)}
                fill="none"
                stroke={c}
                stroke-width="2.5"
                stroke-linejoin="round"
              />
            {/if}
            {#each l as q, j (j)}
              <circle cx={q.x} cy={q.y} r="3" fill={c} />
            {/each}
          {/each}
          <text x={X0} y={H - 4} class="axis">{p.trend[0]!.label}</text>
          {#if p.trend.length > 1}
            <text x={W} y={H - 4} text-anchor="end" class="axis"
              >{p.trend.at(-1)!.label}</text
            >
          {/if}
        </svg>
        <div class="legend">
          <span><i style="color:{SEQ}">■</i> Sequencing</span>
          <span><i style="color:{FORM}">■</i> Form</span>
        </div>
      </section>
    {/if}

    <section
      class="card"
      aria-label="Least consistent"
      data-testid="progress-least"
    >
      <div class="head">
        <p class="lbl">Least consistent</p>
        <p class="sub">fewest shots in zone</p>
      </div>
      {#each p.leastConsistent as it (it.id)}
        <div class="row" data-testid="progress-least-{it.id}">
          <div class="rt">
            <p class="name">{it.label}</p>
            <p class="sub">
              In zone on {pct(it.inZone)} of {it.measured} shots
            </p>
          </div>
          <div class="bar" aria-hidden="true">
            <div
              style="width:{pct(it.inZone)};background:{shareColor(it.inZone)}"
            ></div>
          </div>
        </div>
      {:else}
        <p class="sub">Every check in zone on every shot.</p>
      {/each}
    </section>

    <section
      class="card"
      aria-label="Most improved"
      data-testid="progress-improved"
    >
      <p class="lbl">Most improved</p>
      {#each p.mostImproved as it (it.id)}
        <div class="row" data-testid="progress-improved-{it.id}">
          <div class="rt">
            <p class="name">{it.label}</p>
            <p class="sub">
              In zone on {pct(it.inZone)} (was {pct(it.was)} in the first half)
            </p>
          </div>
          <span class="up" aria-label="improved">▲</span>
        </div>
      {:else}
        <p class="sub">Nothing has moved much yet in this range.</p>
      {/each}
    </section>

    <section
      class="card"
      aria-label="Recurring faults"
      data-testid="progress-faults"
    >
      <p class="lbl">Recurring faults</p>
      {#each p.faults as f (f.id)}
        <div class="row" data-testid="progress-fault-{f.id}">
          <div class="rt">
            <p class="name">{f.label}</p>
            <p class="sub">{f.count} of {f.of} shots</p>
          </div>
          <span
            class="rate"
            style="color:{f.rate >= 0.15 ? COLOR.red : COLOR.yellow}"
            >{pct(f.rate)}</span
          >
        </div>
      {:else}
        <p class="sub">No faults in this range.</p>
      {/each}
    </section>

    <section class="card" aria-label="Style mix" data-testid="progress-styles">
      <p class="lbl">Style mix</p>
      {#if p.styles.length}
        <div
          class="mix"
          role="img"
          aria-label={p.styles
            .map((s) => `${s.label} ${pct(s.share)}`)
            .join(", ")}
        >
          {#each p.styles as s, i (s.style)}
            <div style="width:{pct(s.share)};background:{STYLE_COLOR[i]}"></div>
          {/each}
        </div>
        <div class="legend">
          {#each p.styles as s, i (s.style)}
            <span data-testid="progress-style-{s.style}"
              ><i style="color:{STYLE_COLOR[i]}">■</i>
              {styleText(s.label, s.share)}</span
            >
          {/each}
        </div>
      {:else}
        <p class="sub">Style not measured.</p>
      {/if}
      <p class="sub">Sequencing is graded for one-motion.</p>
    </section>
  {/if}
</main>

<style>
  .progress {
    max-width: 560px;
    margin: 0 auto;
    padding: 18px 16px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  h1 {
    margin: 0;
    font-size: 22px;
  }
  .ranges {
    display: flex;
    gap: 4px;
    padding: 4px;
    background: var(--sc-card);
    border: 1px solid var(--sc-border);
    border-radius: 12px;
  }
  .ranges button {
    flex: 1;
    min-height: 44px;
    border: 0;
    border-radius: 8px;
    font: 600 13px var(--sc-font);
    background: transparent;
    color: var(--sc-text-dim);
    cursor: pointer;
  }
  .ranges button[aria-pressed="true"] {
    background: var(--sc-primary);
    color: #10131a;
  }
  .count {
    margin: -6px 0 0;
  }
  .card {
    background: var(--sc-card);
    border: 1px solid var(--sc-border);
    border-radius: 12px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .lbl {
    font-size: 12px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--sc-text-dim);
    margin: 0;
  }
  .sub {
    font-size: 13px;
    color: var(--sc-text-dim);
    margin: 2px 0 0;
  }
  .avgs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .avg {
    gap: 4px;
  }
  .avg .sub {
    margin: 0;
  }
  .val {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .num {
    font-size: 28px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .chg {
    font-size: 13px;
    font-weight: 600;
  }
  .head {
    display: flex;
    align-items: baseline;
  }
  .head .sub {
    margin: 0 0 0 auto;
  }
  svg {
    width: 100%;
    height: auto;
  }
  .axis {
    fill: var(--sc-text-dim);
    font-size: 10px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 13px;
  }
  .legend i {
    font-style: normal;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 0;
    border-top: 1px solid var(--sc-border);
  }
  .lbl + .row,
  .head + .row {
    border-top: 0;
  }
  .rt {
    flex: 1;
    min-width: 0;
  }
  .name {
    margin: 0;
    font-weight: 600;
  }
  .bar {
    flex: 1;
    max-width: 90px;
    height: 8px;
    border-radius: 4px;
    background: var(--sc-border);
    overflow: hidden;
  }
  .bar div {
    height: 8px;
  }
  .up {
    color: #3ddc84;
    font-weight: 700;
  }
  .rate {
    font-weight: 700;
  }
  .mix {
    display: flex;
    height: 14px;
    border-radius: 7px;
    overflow: hidden;
    gap: 2px;
  }
</style>
