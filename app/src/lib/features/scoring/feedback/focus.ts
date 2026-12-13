/**
 * Feedback v2 focus (`feedbackFocus` setting): which checks the readback may
 * speak and the review highlights. Scores ignore it: an unchecked check
 * still counts.
 *
 * One Form page (docs/sequencing-redesign-confirmation.md): the focus is the
 * form standards (sequencing is part of them: the legs and the hold at set
 * point) and faults on / off. `lead` and `sequencing` are kept in the stored
 * shape only to read an older choice:
 *
 * - a stored Sequencing pick becomes its Form checks (Set point → the legs
 *   when the ball arrives and the hold; Release → the legs when the release
 *   starts), added to the Form selection; leading with Sequencing alone keeps
 *   only those;
 * - a player who never chose a focus but saved the old `feedbackChecks`
 *   filter keeps it as their Form checks (its standards); a filter with no
 *   standard left means every standard.
 *
 * Pure (plus `loadFocus` / `saveFocus`, which only touch settings).
 */
import { STANDARD_CHECK_KEYS } from "basketball-shot-analysis";
import type { SettingsRepo } from "$lib/shared/db/repos";
import { FEEDBACK_PRESETS, resolveEnabled } from "../keyframes/filter";

/** Stored only ("sequencing": an older choice, read as Form). */
export type FeedbackLead = "auto" | "sequencing" | "form";

export interface FeedbackFocus {
  readonly lead: FeedbackLead;
  /** Stored only: an older Sequencing pick (read into `form`). */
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

/** The Form checks each older sequencing check became. */
export const SEQUENCING_AS_FORM: Readonly<Record<string, readonly string[]>> = {
  "seq.set_point": ["arrival.leg_drive", "arrival.hold"],
  "seq.release": ["setPoint.leg_drive"],
};
const ALL_SEQUENCING = Object.keys(SEQUENCING_AS_FORM);
const asForm = (ids: readonly string[] | null) =>
  (ids ?? ALL_SEQUENCING).flatMap((id) => SEQUENCING_AS_FORM[id] ?? []);

/**
 * Standards that moved or were replaced (D33): the hold, hands and elbow
 * moved to the ball reaching set point; load depth became the knee bend at
 * Rise; ball path left with the chest keyframe.
 */
export const RENAMED_CHECKS: Readonly<Record<string, readonly string[]>> = {
  "setPoint.hold": ["arrival.hold"],
  // D35: scored at Release again too, so an old pick keeps both.
  "setPoint.hand_height": ["arrival.hand_height", "setPoint.hand_height"],
  // D37: the elbow as a position; D38: one upper-arm angle (elbow_lift).
  "setPoint.elbow_bend": ["arrival.elbow_lift", "setPoint.elbow_lift"],
  "setup.elbow_bend": ["setup.elbow_lift"],
  "load.elbow_bend": ["load.elbow_lift"],
  "arrival.elbow_bend": ["arrival.elbow_lift"],
  "release.elbow_bend": [
    "release.elbow_lift",
    "release.hand_reach",
    "release.hand_forward",
  ],
  ...Object.fromEntries(
    ["setup", "load", "arrival", "setPoint", "release"].flatMap((k) => [
      [`${k}.elbow_height`, [`${k}.elbow_lift`]],
      [`${k}.elbow_forward`, [`${k}.elbow_lift`]],
    ]),
  ),
  // D38: hand height at Load is style.
  "setup.hand_height": [],
  "load.load_depth": ["load.knee_bend"],
  "rise.ball_path": [],
  // D34: the leg drive covers the legs at Release.
  "setPoint.knee_bend": [],
};

const known = (ids: readonly string[] | null, all: readonly string[]) => {
  if (!ids) return null;
  const set = new Set(ids.flatMap((id) => RENAMED_CHECKS[id] ?? [id]));
  return all.filter((id) => set.has(id));
};

/** A form selection with every standard → null. */
function normalized(ids: readonly string[] | null): readonly string[] | null {
  const k = known(ids, STANDARD_CHECK_KEYS);
  return k && k.length === STANDARD_CHECK_KEYS.length ? null : k;
}

/** The focus from the stored settings (see the migration above). */
export function resolveFocus(
  stored: FeedbackFocus | null,
  feedbackChecks: readonly string[] | null,
  legacyAreas: readonly string[] = [],
): FeedbackFocus {
  if (stored) {
    const form =
      stored.lead === "sequencing"
        ? asForm(stored.sequencing)
        : stored.form === null
          ? null
          : [...stored.form, ...asForm(stored.sequencing)];
    return {
      lead: "auto",
      sequencing: null,
      form: normalized(form),
      faults: stored.faults,
    };
  }
  const old = resolveEnabled(
    feedbackChecks?.flatMap((id) => RENAMED_CHECKS[id] ?? [id]) ?? null,
    legacyAreas,
  );
  if (!old) return DEFAULT_FOCUS;
  // The old filter only limited Form; the checks that were Sequencing stay on.
  const seq = new Set(asForm(null));
  if (!STANDARD_CHECK_KEYS.some((id) => old.has(id))) return DEFAULT_FOCUS;
  const form = STANDARD_CHECK_KEYS.filter((id) => old.has(id) || seq.has(id));
  if (form.length === STANDARD_CHECK_KEYS.length) return DEFAULT_FOCUS;
  return {
    lead: "auto",
    sequencing: null,
    form,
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
  // `sequencing: []`: nothing left to migrate (null would read as an older
  // focus with every Sequencing check on).
  await settings.set("feedbackFocus", {
    lead: "auto",
    sequencing: [],
    form: ((n) => (n ? [...n] : null))(normalized(focus.form)),
    faults: focus.faults,
  });
  // The old per-check filter is retired once a focus is chosen: unchecked
  // checks still count toward every score.
  await settings.set("feedbackChecks", null);
}

/** Whether the focus lets a check / fault be spoken and highlighted. */
export function inFocus(
  focus: FeedbackFocus,
  area: "form" | "faults",
  id: string,
): boolean {
  if (area === "faults") return focus.faults;
  return focus.form === null || focus.form.includes(id);
}

/** Same as `inFocus` (the readback's name for it). */
export const focusAllows = inFocus;

// ---- the focus sheet ----------------------------------------------------------

export interface FocusPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly checks: readonly string[];
}

/** Today's Focus areas, over the form standards (the mock's wording). */
const FORM_PRESET_TEXT: Readonly<Record<string, [string, string]>> = {
  all: ["All form", "Every form check"],
  legs: ["Legs", "Load depth, leg drive and hips through the shot"],
  timing: [
    "Timing",
    "Legs when the ball arrives and the release starts, and the hold",
  ],
  "set-point": [
    "Set point",
    "Ball path, hands, elbow and hold on the way to set point",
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

/** The form checks a focus has on (null = every one). */
export function areaChecks(focus: FeedbackFocus): readonly string[] {
  return focus.form ?? STANDARD_CHECK_KEYS;
}

/** The preset the selection matches exactly, or null ("Custom"). */
export function activeFocusPreset(focus: FeedbackFocus): FocusPreset | null {
  const on = new Set(areaChecks(focus));
  return (
    FORM_PRESETS.find(
      (p) => p.checks.length === on.size && p.checks.every((id) => on.has(id)),
    ) ?? null
  );
}

/** The focus with its form selection replaced (every check = null). */
export function withArea(
  focus: FeedbackFocus,
  ids: readonly string[],
): FeedbackFocus {
  return { ...focus, form: normalized(ids) };
}

/** One check toggled. */
export function toggleCheck(focus: FeedbackFocus, id: string): FeedbackFocus {
  const on = areaChecks(focus);
  return withArea(
    focus,
    on.includes(id) ? on.filter((x) => x !== id) : [...on, id],
  );
}

/** The focus's label ("Focus: All" / "Focus: Timing" / "Focus: Custom"). */
export function focusLabel(focus: FeedbackFocus): string {
  if (focus.form === null) return focus.faults ? "All" : "No faults";
  return activeFocusPreset(focus)?.name ?? "Custom";
}
