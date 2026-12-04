<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { useAppServices } from "$lib/shared/config/services-context";
  import type { ShotRecord } from "$lib/shared/db/repos";
  import {
    groupByDay,
    shotNote,
    timeLabel,
  } from "$lib/features/live-practice/review/shot-list";
  import { loadKeyframeTargets } from "$lib/features/scoring/keyframes";
  import { loadFocus, scoreBand } from "$lib/features/scoring/feedback";
  import { scoreStoredShots } from "$lib/features/live-practice/review/scored-shots";
  import { EmptyState } from "$lib/shared/ui";

  const services = useAppServices();

  let shots = $state<ShotRecord[]>([]);
  /** Per shot: its two scores and its first readback line. */
  let rowInfo = $state<
    Record<
      string,
      { sequencing: number | null; form: number | null; note: string }
    >
  >({});
  const groups = $derived(groupByDay(shots, Date.now()));
  let loading = $state(true);

  $effect(() => {
    void load();
  });

  async function load() {
    const player = await services.repos.player.getFirst();
    if (!player) {
      loading = false;
      return;
    }
    const [targets, focus] = await Promise.all([
      loadKeyframeTargets(),
      loadFocus(services.repos.settings),
    ]);
    const rows = await services.repos.shot.listByPlayer(player.id, {
      limit: 50,
    });
    const scored = await scoreStoredShots(
      services.repos.shot,
      rows,
      player.shootingHand,
      targets,
    );
    shots = scored.map((x) => x.record);
    const info: typeof rowInfo = {};
    for (const { record, score } of scored) {
      info[record.id] = {
        sequencing: score?.sequencing.score ?? null,
        form: score?.form.score ?? null,
        note: shotNote(score, focus),
      };
    }
    rowInfo = info;
    loading = false;
  }

  function open(id: string) {
    void goto(`/shots/${id}${page.url.search}`);
  }

  const fmt = (n: number | null | undefined) =>
    n === null || n === undefined ? "–" : String(Math.round(n));
</script>

<main class="shots" data-testid="shots-list">
  <h1>Shots</h1>
  {#if loading}
    <p class="dim">Loading…</p>
  {:else if shots.length === 0}
    <EmptyState
      title="No shots yet"
      body="Take some shots in Practice and they'll show up here to review."
    />
  {:else}
    {#each groups as g (g.key)}
      <section class="day" data-testid="shot-day-{g.key}">
        <h2 class="day-label" data-testid="shot-day-label">{g.label}</h2>
        <ul>
          {#each g.rows as s (s.id)}
            {@const info = rowInfo[s.id] ?? null}
            <li class:excluded={s.excluded}>
              <button
                class="row"
                data-testid="shot-row-{s.id}"
                onclick={() => open(s.id)}
              >
                <span class="badges">
                  <span
                    class="badge"
                    data-band={scoreBand(info?.sequencing ?? null) ?? "none"}
                    data-testid="shot-score-sequencing"
                    title="Sequencing"
                    ><span class="badge-label">Seq</span>{fmt(
                      info?.sequencing,
                    )}</span
                  >
                  <span
                    class="badge"
                    data-band={scoreBand(info?.form ?? null) ?? "none"}
                    data-testid="shot-score-form"
                    title="Form"
                    ><span class="badge-label">Form</span>{fmt(
                      info?.form,
                    )}</span
                  >
                </span>
                <span class="meta" data-testid="shot-label">
                  <span class="time">{timeLabel(s.createdAt)}</span>
                  <span class="issue" data-testid="shot-note"
                    >{info?.note ?? ""}</span
                  >
                </span>
                <span class="chev">›</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</main>

<style>
  .shots {
    max-width: 560px;
    margin: 0 auto;
    padding: var(--sc-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-3);
  }
  h1 {
    margin: 0;
    font-size: 22px;
  }
  .dim {
    color: var(--sc-text-dim);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2);
  }
  li.excluded {
    opacity: 0.5;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--sc-space-3);
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius);
    background: var(--sc-card);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .badges {
    display: flex;
    gap: 4px;
  }
  .badge {
    min-width: 2.6rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 3px 0 4px;
    border-radius: 8px;
    font-weight: 800;
    color: #0b1220;
    background: #6b7280;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }
  .badge-label {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.75;
  }
  .badge[data-band="green"] {
    background: #34d399;
  }
  .badge[data-band="yellow"] {
    background: #fde047;
  }
  .badge[data-band="red"] {
    background: #f87171;
  }
  .meta {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .day {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2);
  }
  .day-label {
    margin: var(--sc-space-2) 0 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--sc-text-dim);
  }
  .time {
    font-weight: 600;
  }
  .issue {
    font-size: 0.85rem;
    color: var(--sc-text-dim);
  }
  .chev {
    color: var(--sc-text-dim);
    font-size: 20px;
  }
</style>
