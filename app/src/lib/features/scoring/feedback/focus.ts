/**
 * Feedback v2 focus (`feedbackFocus` setting): what the readback leads with
 * and which checks it may speak in each area. Scores ignore it: an unchecked
 * check still counts.
 *
 * - lead "auto": sequencing, then faults, then form; "sequencing" / "form":
 *   only that area (faults belong to Form).
 * - sequencing / form: enabled check ids (null = all); faults on / off.
 *
 * Migration: a player who never chose a focus but saved the old
 * `feedbackChecks` filter keeps it as their Form checks (its standards) and
 * leads with Form, since the old filter only knew form checks. The old
 * filter's style checks are dropped (style is never spoken); a filter with no
 * standard left means every standard.
 *
 * Pure (plus `loadFocus` / `saveFocus`, which only touch settings).
 */
import {
  SEQUENCING_CHECKS,
  SEQUENCING_DEFS,
  STANDARD_CHECK_KEYS,
} from "basketball-shot-analysis";
import type { SettingsRepo } from "$lib/shared/db/repos";
import { FEEDBACK_PRESETS, resolveEnabled } from "../keyframes/filter";

export type FeedbackLead = "auto" | "sequencing" | "form";

export interface FeedbackFocus {
  readonly lead: FeedbackLead;
  readonly sequencing: readonly string[] | null;
  readonly form: readonly string[] | null;
  readonly faults: boolean;
}

export const DEFAULT_FOCUS: FeedbackFocus = {
  lead: "auto",
  sequencing: null,
  form: null,
  faults: true,
};

/** The scored sequencing checks (the only ones a focus can pick). */
export const SCORED_SEQUENCING: readonly string[] = SEQUENCING_CHECKS.filter(
  (id) => SEQUENCING_DEFS[id].kind === "standard",
);

const known = (ids: readonly string[] | null, all: readonly string[]) => {
  if (!ids) return null;
  const set = new Set(ids);
  return all.filter((id) => set.has(id));
};

/** The focus from the stored settings (see the migration above). */
export function resolveFocus(
  stored: FeedbackFocus | null,
  feedbackChecks: readonly string[] | null,
  legacyAreas: readonly string[] = [],
): FeedbackFocus {
  if (stored)
    return {
      ...stored,
      sequencing: known(stored.sequencing, SCORED_SEQUENCING),
      form: known(stored.form, STANDARD_CHECK_KEYS),
    };
  const old = resolveEnabled(feedbackChecks, legacyAreas);
  if (!old) return DEFAULT_FOCUS;
  const form = STANDARD_CHECK_KEYS.filter((id) => old.has(id));
  if (form.length === STANDARD_CHECK_KEYS.length) return DEFAULT_FOCUS;
  return {
    lead: "form",
    sequencing: null,
    form: form.length > 0 ? form : null,
    faults: true,
  };
}

export async function loadFocus(
  settings: Pick<SettingsRepo, "get">,
): Promise<FeedbackFocus> {
  const [stored, checks, areas] = await Promise.all([
    settings.get("feedbackFocus").catch(() => null),
    settings.get("feedbackChecks").catch(() => null),
    settings.get("liveFocusAreas").catch(() => [] as string[]),
  ]);
  return resolveFocus(stored, checks, areas);
}

export async function saveFocus(
  settings: Pick<SettingsRepo, "set">,
  focus: FeedbackFocus,
): Promise<void> {
  await settings.set("feedbackFocus", {
    lead: focus.lead,
    sequencing: known(focus.sequencing, SCORED_SEQUENCING),
    form: known(focus.form, STANDARD_CHECK_KEYS),
    faults: focus.faults,
  });
  // The old per-check filter is retired once a focus is chosen: unchecked
  // checks still count toward every score.
  await settings.set("feedbackChecks", null);
}

/** Whether the focus lets a check id be spoken / highlighted. */
export function focusAllows(
  focus: FeedbackFocus,
  area: "sequencing" | "form" | "faults",
  id: string,
): boolean {
  if (area === "faults") return focus.faults && focus.lead !== "sequencing";
  if (focus.lead !== "auto" && focus.lead !== area) return false;
  const ids = focus[area];
  return ids === null || ids.includes(id);
}

/**
 * Whether a check is in the focus's area selection, whatever the lead (the
 * review's highlights and opening item on a tab the player opened).
 */
export function inFocus(
  focus: FeedbackFocus,
  area: "sequencing" | "form" | "faults",
  id: string,
): boolean {
  if (area === "faults") return focus.faults;
  const ids = focus[area];
  return ids === null || ids.includes(id);
}

// ---- the focus sheet ----------------------------------------------------------

export interface FocusPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly checks: readonly string[];
}

export const SEQUENCING_PRESETS: readonly FocusPreset[] = [
  {
    id: "all",
    name: "All sequencing",
    description: "Set point and release against the leg drive",
    checks: SCORED_SEQUENCING,
  },
  {
    id: "set-point",
    name: "Set point",
    description: "Ball reaches set point while the legs extend",
    checks: ["seq.set_point"],
  },
  {
    id: "release",
    name: "Release",
    description: "Release starts just before the legs are straight",
    checks: ["seq.release"],
  },
];

/** Today's Focus areas, over the form standards (the mock's wording). */
const FORM_PRESET_TEXT: Readonly<Record<string, [string, string]>> = {
  all: ["All form", "Every form check"],
  legs: ["Leg drive", "Knees and hips through the shot"],
  "set-point": [
    "Set point",
    "Ball path, hands and elbow at rise and set point",
  ],
  dip: ["Dip & load", "Load depth"],
  release: ["Release", "Hands (arc), elbow and lean at release"],
  posture: ["Posture", "Back and hips over knees"],
};
export const FORM_PRESETS: readonly FocusPreset[] = FEEDBACK_PRESETS.map(
  (p) => {
    const [name, description] = FORM_PRESET_TEXT[p.id] ?? [
      p.name,
      p.description,
    ];
    return {
      id: p.id,
      name,
      description,
      checks: STANDARD_CHECK_KEYS.filter((id) => p.checks.includes(id)),
    };
  },
).filter((p) => p.checks.length > 0);

/** The ids a focus area has on (null = every one). */
export function areaChecks(
  focus: FeedbackFocus,
  area: "sequencing" | "form",
): readonly string[] {
  return (
    focus[area] ?? (area === "form" ? STANDARD_CHECK_KEYS : SCORED_SEQUENCING)
  );
}

/** The preset an area's selection matches exactly, or null ("Custom"). */
export function activeFocusPreset(
  focus: FeedbackFocus,
  area: "sequencing" | "form",
): FocusPreset | null {
  const on = new Set(areaChecks(focus, area));
  const presets = area === "form" ? FORM_PRESETS : SEQUENCING_PRESETS;
  return (
    presets.find(
      (p) => p.checks.length === on.size && p.checks.every((id) => on.has(id)),
    ) ?? null
  );
}

/** The focus with an area's selection replaced (every check = null). */
export function withArea(
  focus: FeedbackFocus,
  area: "sequencing" | "form",
  ids: readonly string[],
): FeedbackFocus {
  const all = area === "form" ? STANDARD_CHECK_KEYS : SCORED_SEQUENCING;
  const set = new Set(ids);
  const next = all.filter((id) => set.has(id));
  return { ...focus, [area]: next.length === all.length ? null : next };
}

/** One check toggled in an area. */
export function toggleCheck(
  focus: FeedbackFocus,
  area: "sequencing" | "form",
  id: string,
): FeedbackFocus {
  const on = areaChecks(focus, area);
  return withArea(
    focus,
    area,
    on.includes(id) ? on.filter((x) => x !== id) : [...on, id],
  );
}

/** The lead's label ("Focus: Auto"). */
export const LEAD_LABEL: Readonly<Record<FeedbackLead, string>> = {
  auto: "Auto",
  sequencing: "Sequencing",
  form: "Form",
};
