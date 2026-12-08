<script lang="ts">
  /**
   * Feedback focus sheet (docs/feedback-v2-plan.md, Phase 5), opened from shot
   * review and live practice: one Form area (sequencing is part of it: the
   * legs and the hold at set point) with Focus areas (presets) and Pick
   * checks (toggles), plus the Faults switch.
   * Unchecked checks still count toward the score: they just aren't spoken or
   * highlighted. Every change is applied (and saved by the caller) at once.
   */
  import {
    CHECK_DEFS,
    KEYFRAME_NAME,
    STANDARD_CHECK_KEYS,
    parseCheckKey,
    type CheckId,
  } from "basketball-shot-analysis";
  import { untrack } from "svelte";
  import { Sheet } from "$lib/shared/ui";
  import {
    FORM_PRESETS,
    activeFocusPreset,
    areaChecks,
    toggleCheck,
    withArea,
    type FeedbackFocus,
  } from "./focus";

  let {
    open = $bindable(false),
    focus,
    onchange,
  }: {
    open?: boolean;
    focus: FeedbackFocus;
    onchange: (next: FeedbackFocus) => void;
  } = $props();

  let sub = $state<"areas" | "pick">("areas");

  // Opening: on Focus areas.
  $effect(() => {
    if (open) untrack(() => (sub = "areas"));
  });

  /** Form standards grouped by check: one card per check. */
  const FORM_CARDS = (() => {
    const out: { check: CheckId; ids: string[] }[] = [];
    for (const id of STANDARD_CHECK_KEYS) {
      const c = parseCheckKey(id)!.check;
      const card = out.find((x) => x.check === c);
      if (card) card.ids.push(id);
      else out.push({ check: c, ids: [id] });
    }
    return out;
  })();

  const preset = $derived(activeFocusPreset(focus));
  const on = $derived(new Set(areaChecks(focus)));
</script>

<Sheet bind:open title="Feedback focus">
  <div class="fs" data-testid="feedback-sheet">
    <button
      class="done"
      data-testid="feedback-done"
      onclick={() => (open = false)}>Done</button
    >

    <p class="sub" data-testid="focus-note">
      Spoken feedback: up to 3 items, faults first, then the worst checks.
    </p>

    <div class="seg" role="tablist" aria-label="How to choose">
      <button
        role="tab"
        aria-selected={sub === "areas"}
        data-testid="feedback-tab-focus"
        onclick={() => (sub = "areas")}>Focus areas</button
      >
      <button
        role="tab"
        aria-selected={sub === "pick"}
        data-testid="feedback-tab-pick"
        onclick={() => (sub = "pick")}>Pick checks</button
      >
    </div>

    {#if sub === "areas"}
      {#if !preset}
        <p class="custom" data-testid="focus-custom">
          Custom: edited in Pick checks.
        </p>
      {/if}
      <fieldset class="card" data-testid="focus-presets-form">
        <legend class="sr">Focus area</legend>
        {#each FORM_PRESETS as p (p.id)}
          <label
            class="row"
            class:on={preset?.id === p.id}
            data-testid="feedback-preset-{p.id}"
          >
            <input
              type="radio"
              name="focus-preset"
              checked={preset?.id === p.id}
              onchange={() => onchange(withArea(focus, p.checks))}
            />
            <span class="t"
              ><strong>{p.name}</strong><span class="sub">{p.description}</span
              ></span
            >
          </label>
        {/each}
      </fieldset>
    {:else}
      <div class="cards">
        {#each FORM_CARDS as c (c.check)}
          <section class="card pick" data-testid="feedback-check-{c.check}">
            <h4>{CHECK_DEFS[c.check].name}</h4>
            <p class="sub">{CHECK_DEFS[c.check].help}</p>
            <div class="chips">
              {#each c.ids as id (id)}
                <button
                  class="pill"
                  aria-pressed={on.has(id)}
                  data-testid="feedback-chip-{id}"
                  onclick={() => onchange(toggleCheck(focus, id))}
                  >{KEYFRAME_NAME[parseCheckKey(id)!.keyframe]}</button
                >
              {/each}
            </div>
          </section>
        {/each}
      </div>
    {/if}

    <label class="row card faults" data-testid="focus-faults">
      <input
        type="checkbox"
        checked={focus.faults}
        onchange={() => onchange({ ...focus, faults: !focus.faults })}
      />
      <span class="t"
        ><strong>Faults</strong><span class="sub"
          >Shoulder shrug, elbow hitch, head drift</span
        ></span
      >
    </label>

    <p class="sub">
      Unchecked checks still count toward the score; they just aren't spoken or
      highlighted.
    </p>
  </div>
</Sheet>

<style>
  .fs {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .done {
    position: absolute;
    right: 0;
    top: -44px;
    min-height: 44px;
    padding: 0 6px;
    border: none;
    background: none;
    color: var(--sc-primary);
    font: 700 15px var(--sc-font);
    cursor: pointer;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  legend {
    font-size: 12px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--sc-text-dim);
    margin-bottom: 8px;
    padding: 0;
  }
  .sr {
    position: absolute;
    left: -9999px;
  }
  .sub {
    display: block;
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--sc-text-dim);
    font-weight: 400;
  }
  input {
    accent-color: var(--sc-primary);
    margin: 0;
  }
  .seg {
    display: flex;
    gap: 4px;
    padding: 4px;
    background: var(--sc-card-raised);
    border: 1px solid var(--sc-border);
    border-radius: 10px;
  }
  .seg button {
    flex: 1;
    min-height: 40px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--sc-text-dim);
    font: 600 13px var(--sc-font);
    cursor: pointer;
  }
  .seg button[aria-selected="true"] {
    background: #232936;
    color: var(--sc-text);
  }
  .card {
    background: var(--sc-card-raised);
    border: 1px solid var(--sc-border);
    border-radius: 12px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 10px 14px;
    border-top: 1px solid var(--sc-border);
    cursor: pointer;
  }
  .card > .row:first-of-type,
  .row.faults {
    border-top: 0;
  }
  .row.on {
    background: #2a1d14;
  }
  .row input {
    width: 20px;
    height: 20px;
    flex: none;
  }
  .t {
    flex: 1;
  }
  .custom {
    margin: -2px 2px;
    font-size: 13px;
    font-weight: 600;
    color: var(--sc-primary);
  }
  .cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .pick {
    padding: 11px 12px 12px;
  }
  h4 {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 10px;
  }
  .pill {
    min-height: 36px;
    border: 1.5px solid var(--sc-primary);
    background: rgb(255 122 41 / 16%);
    color: #ffb07d;
    border-radius: 999px;
    padding: 5px 13px;
    font: 600 13px var(--sc-font);
    cursor: pointer;
  }
  .pill[aria-pressed="false"] {
    border-color: var(--sc-border);
    background: transparent;
    color: var(--sc-text-dim);
  }
  button:focus-visible,
  label:has(input:focus-visible) {
    outline: 2px solid var(--sc-primary);
    outline-offset: 2px;
  }
</style>
