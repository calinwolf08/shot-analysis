<script lang="ts">
  /**
   * Feedback focus sheet (docs/feedback-v2-plan.md, Phase 5), opened from shot
   * review and live practice:
   *  - Lead with Auto / Sequencing / Form;
   *  - tabs Sequencing | Form, each with Focus areas (presets) and Pick checks
   *    (toggles); Form adds the Faults switch.
   * Unchecked checks still count toward the scores: they just aren't spoken or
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
    SEQUENCING_PRESETS,
    activeFocusPreset,
    areaChecks,
    toggleCheck,
    withArea,
    type FeedbackFocus,
    type FeedbackLead,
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

  type Area = "sequencing" | "form";
  let area = $state<Area>("sequencing");
  let sub = $state<"areas" | "pick">("areas");

  // Opening: the lead's tab (Auto: Sequencing), on Focus areas.
  $effect(() => {
    if (open)
      untrack(() => {
        area = focus.lead === "form" ? "form" : "sequencing";
        sub = "areas";
      });
  });

  const LEADS: { id: FeedbackLead; name: string; note: string }[] = [
    {
      id: "auto",
      name: "Auto",
      note: "Auto: up to 3 items, sequencing first, then faults, then form.",
    },
    {
      id: "sequencing",
      name: "Sequencing",
      note: "Sequencing: spoken feedback and the review open on Sequencing, limited to the checks below.",
    },
    {
      id: "form",
      name: "Form",
      note: "Form: spoken feedback and the review open on Form, limited to the area below.",
    },
  ];

  /** The sequencing checks, as the sheet lists them (Dip and Rise: style). */
  const SEQ_ROWS = [
    {
      id: "seq.dip",
      name: "Hands dip vs knee bend",
      text: "Hands start dropping as the knees start bending",
      style: true,
    },
    {
      id: "seq.rise",
      name: "Hands rise vs knees bottom",
      text: "Hands start up as the knees stop bending",
      style: true,
    },
    {
      id: "seq.set_point",
      name: "Set point vs leg drive",
      text: "Ball reaches set point while the legs extend",
      style: false,
    },
    {
      id: "seq.release",
      name: "Release vs legs straight",
      text: "Release starts just before the legs are straight",
      style: false,
    },
  ];

  /** Form standards grouped by check: one card per body part. */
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

  const presets = $derived(area === "form" ? FORM_PRESETS : SEQUENCING_PRESETS);
  const preset = $derived(activeFocusPreset(focus, area));
  const on = $derived(new Set(areaChecks(focus, area)));
  const note = $derived(LEADS.find((l) => l.id === focus.lead)!.note);
</script>

<Sheet bind:open title="Feedback focus">
  <div class="fs" data-testid="feedback-sheet">
    <button
      class="done"
      data-testid="feedback-done"
      onclick={() => (open = false)}>Done</button
    >

    <fieldset class="lead">
      <legend>Lead with</legend>
      <div class="leads">
        {#each LEADS as l (l.id)}
          <label class:on={focus.lead === l.id} data-testid="focus-lead-{l.id}">
            <input
              type="radio"
              name="focus-lead"
              checked={focus.lead === l.id}
              onchange={() => onchange({ ...focus, lead: l.id })}
            />{l.name}
          </label>
        {/each}
      </div>
      <p class="sub" data-testid="focus-lead-note">{note}</p>
    </fieldset>

    <div class="tabs" role="tablist" aria-label="Feedback area">
      {#each [["sequencing", "Sequencing"], ["form", "Form"]] as const as [a, name] (a)}
        <button
          role="tab"
          aria-selected={area === a}
          data-testid="focus-tab-{a}"
          onclick={() => (area = a)}>{name}</button
        >
      {/each}
    </div>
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
      <fieldset class="card" data-testid="focus-presets-{area}">
        <legend class="sr"
          >{area === "form" ? "Form" : "Sequencing"} area</legend
        >
        {#each presets as p (p.id)}
          <label
            class="row"
            class:on={preset?.id === p.id}
            data-testid="feedback-preset-{p.id}"
          >
            <input
              type="radio"
              name="focus-preset-{area}"
              checked={preset?.id === p.id}
              onchange={() => onchange(withArea(focus, area, p.checks))}
            />
            <span class="t"
              ><strong>{p.name}</strong><span class="sub">{p.description}</span
              ></span
            >
          </label>
        {/each}
      </fieldset>
    {:else if area === "sequencing"}
      <div class="card">
        {#each SEQ_ROWS as r (r.id)}
          {#if r.style}
            <div class="row style" data-testid="focus-check-{r.id}">
              <span class="tag">Style</span>
              <span class="t"
                ><strong>{r.name}</strong><span class="sub"
                  >{r.text}. Shown in review, never spoken.</span
                ></span
              >
            </div>
          {:else}
            <label class="row" data-testid="focus-check-{r.id}">
              <input
                type="checkbox"
                checked={on.has(r.id)}
                onchange={() =>
                  onchange(toggleCheck(focus, "sequencing", r.id))}
              />
              <span class="t"
                ><strong>{r.name}</strong><span class="sub">{r.text}</span
                ></span
              >
            </label>
          {/if}
        {/each}
      </div>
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
                  onclick={() => onchange(toggleCheck(focus, "form", id))}
                  >{KEYFRAME_NAME[parseCheckKey(id)!.keyframe]}</button
                >
              {/each}
            </div>
          </section>
        {/each}
      </div>
    {/if}

    {#if area === "form"}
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
    {/if}

    <p class="sub">
      Unchecked checks still count toward the {area === "form"
        ? "Form"
        : "Sequencing"} score; they just aren't spoken or highlighted.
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
  .leads {
    display: flex;
    gap: 8px;
  }
  .leads label {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    border-radius: 10px;
    border: 1px solid var(--sc-border);
    background: var(--sc-card-raised);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .leads label.on {
    border-color: var(--sc-primary);
  }
  input {
    accent-color: var(--sc-primary);
    margin: 0;
  }
  .lead .sub {
    margin-top: 8px;
  }
  .tabs {
    display: flex;
    border-bottom: 1px solid var(--sc-border);
  }
  .tabs button {
    flex: 1;
    min-height: 44px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--sc-text-dim);
    font: 600 15px var(--sc-font);
    cursor: pointer;
  }
  .tabs button[aria-selected="true"] {
    color: var(--sc-text);
    border-bottom-color: var(--sc-primary);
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
  .row.style {
    cursor: default;
  }
  .t {
    flex: 1;
  }
  .tag {
    flex: none;
    width: 44px;
    text-align: center;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 2px 0;
    border-radius: 5px;
    color: #bcd6fb;
    background: rgb(96 165 250 / 14%);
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
