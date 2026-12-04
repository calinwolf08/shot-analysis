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
import { resolveEnabled } from "../keyframes/filter";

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
