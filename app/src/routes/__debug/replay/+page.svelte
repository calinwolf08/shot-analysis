<script lang="ts">
  /**
   * Dev-only replay harness for live scoring (Sequencing and Form, /100).
   *
   * Load a `poses.json` (anything from `test-data/`, e.g. the Curry clips) — it's
   * run through the SAME isomorphic core the live pipeline uses (`analyzeAndScore`)
   * against the keyframe targets, then each detected shot is rendered with its
   * two scores, the readback the live loop would speak (default focus) and
   * every item that's off, in readback priority.
   * Lets you validate scoring + targets from recorded clips with no camera.
   *
   * For the FULL live loop (rep detection + earcons + voice) driven from a video
   * instead of the webcam, use the practice route with `?liveVideo=<url>` in dev.
   */
  import type { KeyframeTargets, PoseData } from "basketball-shot-analysis";
  import { loadKeyframeTargets } from "$lib/features/scoring/keyframes";
  import {
    DEFAULT_FOCUS,
    readbackCandidates,
    readbackItems,
    readbackText,
    scoreBand,
  } from "$lib/features/scoring/feedback";
  import {
    analyzeAndScore,
    type ScoredShot,
  } from "$lib/features/live-practice";

  let targets = $state<KeyframeTargets | null>(null);
  let shots = $state<ScoredShot[]>([]);
  let shotIndex = $state(0);
  let hand = $state<"left" | "right">("right");
  let fileName = $state<string | null>(null);
  let error = $state<string | null>(null);

  async function ensureTargets(): Promise<KeyframeTargets> {
    if (!targets) targets = await loadKeyframeTargets();
    return targets;
  }

  async function onFile(e: Event) {
    error = null;
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    fileName = file.name;
    try {
      const poses = JSON.parse(await file.text()) as PoseData;
      const t = await ensureTargets();
      const res = analyzeAndScore(
        poses,
        { shootingHand: hand, profile: "pro-form" },
        t,
      );
      shots = res.shots;
      shotIndex = 0;
      if (shots.length === 0) {
        error =
          res.rejected.length > 0
            ? `No accepted shots: ${res.rejected.length} detected from a camera angle live practice rejects (${[...new Set(res.rejected.map((r) => r.orientation))].join(", ")}).`
            : "No shots detected in this poses file.";
      }
    } catch (err) {
      error = (err as Error).message;
      shots = [];
    }
  }

  const current = $derived(shots[shotIndex] ?? null);
  // What the live loop would say (default focus), and everything that's off.
  const fb = $derived(
    current
      ? {
          spoken: readbackText(readbackItems(current.score, DEFAULT_FOCUS)),
          all: readbackCandidates(current.score, DEFAULT_FOCUS),
        }
      : null,
  );
  const fmt = (n: number | null) => (n === null ? "–" : n.toFixed(1));
</script>

<div class="page">
  <h1>Live scoring (replay)</h1>
  <p class="hint">
    Load a <code>poses.json</code> (from <code>test-data/</code>) to score it
    against the live targets — the same path the on-device live pipeline runs.
  </p>

  <div class="controls">
    <label>
      Shooting hand
      <select bind:value={hand}>
        <option value="right">Right</option>
        <option value="left">Left</option>
      </select>
    </label>
    <input type="file" accept="application/json,.json" onchange={onFile} />
    {#if fileName}<span class="file">{fileName}</span>{/if}
  </div>

  {#if error}<p class="error">{error}</p>{/if}

  {#if shots.length > 0}
    <div class="tabs">
      {#each shots as _, i (i)}
        <button class:active={i === shotIndex} onclick={() => (shotIndex = i)}>
          Shot {i + 1}
        </button>
      {/each}
    </div>
    {#if current && fb}
      <p class="scores">
        <span
          data-testid="replay-score-sequencing"
          data-band={scoreBand(current.score.sequencing.score) ?? "none"}
          >Sequencing {fmt(current.score.sequencing.score)}</span
        >
        <span
          data-testid="replay-score-form"
          data-band={scoreBand(current.score.form.score) ?? "none"}
          >Form {fmt(current.score.form.score)}</span
        >
      </p>
      <p class="readback" data-testid="replay-readback">🔊 “{fb.spoken}”</p>
      {#if fb.all.length > 0}
        <ul class="items" data-testid="replay-items">
          {#each fb.all as item (item.area + item.id)}
            <li
              data-testid="replay-item"
              data-area={item.area}
              data-band={item.band}
            >
              <span class="area">{item.area}</span>
              {item.text}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .page {
    max-width: 640px;
    margin: 0 auto;
    padding: 24px 16px;
    color: #e5e7eb;
    background: #0b1220;
    min-height: 100vh;
  }
  h1 {
    font-size: 1.2rem;
  }
  .hint {
    color: #9ca3af;
    font-size: 0.85rem;
  }
  .controls {
    display: flex;
    gap: 12px;
    align-items: center;
    margin: 12px 0;
    flex-wrap: wrap;
  }
  .file {
    color: #9ca3af;
    font-size: 0.8rem;
  }
  .error {
    color: #f87171;
  }
  .tabs {
    display: flex;
    gap: 6px;
    margin-bottom: 12px;
    flex-wrap: wrap;
  }
  .tabs button {
    background: #1f2937;
    color: #cbd5e1;
    border: none;
    border-radius: 6px;
    padding: 4px 10px;
    cursor: pointer;
  }
  .tabs button.active {
    background: #2563eb;
    color: white;
  }
  .readback {
    font-size: 0.95rem;
    margin: 8px 0 16px;
  }
  .scores {
    display: flex;
    gap: 16px;
    font-weight: 700;
  }
  [data-band="green"] {
    color: #34d399;
  }
  [data-band="yellow"] {
    color: #fde047;
  }
  [data-band="red"] {
    color: #f87171;
  }
  .items {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.9rem;
  }
  .area {
    display: inline-block;
    min-width: 6.5em;
    font-size: 0.7rem;
    text-transform: uppercase;
    color: #9ca3af;
  }
</style>
