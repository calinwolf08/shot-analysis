/**
 * Shared e2e flows. Every spec runs against the real backend (the single
 * SvelteKit adapter-node server boots from playwright.config.ts and serves
 * both the app and /api/*), so a fresh browser context must create an account
 * before it can reach the app — `onboard` does sign-up + onboarding in one go.
 */
import { type Page } from "@playwright/test";

export const E2E_PASSWORD = "e2e-password-1";

let counter = 0;
/** Unique per run+call so repeated runs against one auth DB never collide. */
export function uniqueEmail(tag: string): string {
  counter += 1;
  return `${tag}-${Date.now()}-${process.pid}-${counter}@e2e.local`;
}

/** Creates a fresh account; the guard then lands us on onboarding. */
export async function signUp(
  page: Page,
  query: string,
  tag = "user",
): Promise<string> {
  const email = uniqueEmail(tag);
  await page.goto(`/auth/sign-up${query}`);
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(E2E_PASSWORD);
  await page.getByTestId("auth-confirm").fill(E2E_PASSWORD);
  await page.getByTestId("auth-submit").click();
  await page.waitForURL("**/onboarding**");
  return email;
}

/** Fresh profile end to end: sign-up → onboarding → Practice (the entry tab). */
export async function onboard(
  page: Page,
  query = "?e2e=replay",
  name = "Player",
): Promise<string> {
  const email = await signUp(page, query, name.toLowerCase());
  await page.getByTestId("onboarding-next").click();
  await page.getByTestId("onboarding-next").click();
  await page.getByTestId("onboarding-next").click();
  await page.getByTestId("onboarding-name").fill(name);
  await page.getByTestId("onboarding-to-camera").click();
  await page.getByTestId("onboarding-finish").click();
  // The entry route "/" redirects to Practice in the live-first app.
  await page.waitForURL("**/practice**");
  await page.getByTestId("tab-practice").waitFor();
  return email;
}

/**
 * The Practice tab IS the live loop: it opens the camera on arrival. This
 * waits for it and taps the one-time "Tap to start" (audio unlock + shot
 * detection) when shown — it's only shown once per page load.
 */
export async function startLiveLoop(page: Page): Promise<void> {
  await page.getByTestId("practice-loop").waitFor({ timeout: 30_000 });
  const start = page.getByTestId("practice-start");
  if (await start.isVisible()) await start.click();
  await start.waitFor({ state: "detached" });
}

/**
 * Where review screenshots go: test-results/screens/<group>/<name>.png
 * (Playwright clears test-results/ at the start of each run).
 */
export function screenPath(group: string, name: string): string {
  return `test-results/screens/${group}/${name}.png`;
}

/** GET an app API route as the signed-in user (bearer token from storage). */
export async function apiGet<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (p) => {
    const token = localStorage.getItem("shotcoach.bearer_token");
    const res = await fetch(p, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`${p} → HTTP ${res.status}`);
    return res.json();
  }, path) as Promise<T>;
}

/** POST JSON to an app API route as the signed-in user. */
export async function apiPost<T>(
  page: Page,
  path: string,
  body: unknown,
): Promise<T> {
  return page.evaluate(
    async ({ p, b }) => {
      const token = localStorage.getItem("shotcoach.bearer_token");
      const res = await fetch(p, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(b),
      });
      if (!res.ok) throw new Error(`${p} → HTTP ${res.status}`);
      return res.json();
    },
    { p: path, b: body },
  ) as Promise<T>;
}

// ---------------------------------------------------------------------------
// Feedback v2 validation harness (docs/feedback-v2-plan.md, Phase 0)
// ---------------------------------------------------------------------------

/** One entry of the e2e audio log (`window.__scAudioLog`). */
export interface HeardEntry {
  t: number;
  kind: string;
  text?: string;
}

/** Everything the audio layer played since the page loaded, in order. */
export async function audioLog(page: Page): Promise<HeardEntry[]> {
  return page.evaluate(
    () =>
      (window as unknown as { __scAudioLog?: HeardEntry[] }).__scAudioLog ?? [],
  );
}

/** The spoken lines since the page loaded, in order. */
export async function heard(page: Page): Promise<string[]> {
  return (await audioLog(page))
    .filter((e) => e.kind === "speak")
    .map((e) => e.text ?? "");
}

/**
 * Practices `n` shots of a replay fixture through the real practice loop:
 * loads Practice with the fixture (ids from src-tests/fixtures/poses, e.g.
 * "20201212_134104" or "generated/seq-base"), taps start, waits until `n`
 * shots have finished their feedback (the "ready" tone), then pauses
 * (unless `pause: false`, which leaves the post-shot card on screen).
 * Returns the lines spoken for each of those shots, in order.
 *
 * The page must already be signed in and onboarded (see `onboard`).
 */
export async function practiceShots(
  page: Page,
  fixture: string,
  n = 1,
  opts: {
    speed?: number;
    timeoutMs?: number;
    pause?: boolean;
    /** Use the fake camera, so a clip is recorded for each shot. */
    fakecam?: boolean;
  } = {},
): Promise<string[][]> {
  const q = new URLSearchParams({
    e2e: "replay",
    replayFixture: fixture,
    replaySpeed: String(opts.speed ?? 1),
    ...(opts.fakecam ? { fakecam: "1" } : {}),
  });
  await page.goto(`/practice?${q}`);
  await startLiveLoop(page);
  const timeout = opts.timeoutMs ?? 30_000 + n * 15_000;
  // A shot is done when its "ready" tone follows its "captured" tone (the
  // positioning pacer also plays "ready" before any shot).
  await page.waitForFunction(
    (count) => {
      const log =
        (window as unknown as { __scAudioLog?: HeardEntry[] }).__scAudioLog ??
        [];
      let done = 0;
      let inShot = false;
      for (const e of log) {
        if (e.kind !== "earcon") continue;
        if (e.text === "captured") inShot = true;
        else if (e.text === "ready" && inShot) {
          done++;
          inShot = false;
        }
      }
      return done >= count;
    },
    n,
    { timeout },
  );
  if (opts.pause ?? true) await page.getByTestId("practice-pause").click();
  // Split the spoken lines per shot: each shot starts with the "captured"
  // tone and ends with the "ready" tone.
  const perShot: string[][] = [];
  let current: string[] | null = null;
  for (const e of await audioLog(page)) {
    if (e.kind === "earcon" && e.text === "captured") current = [];
    else if (e.kind === "earcon" && e.text === "ready" && current) {
      perShot.push(current);
      current = null;
      if (perShot.length === n) break;
    } else if (e.kind === "speak" && current) current.push(e.text ?? "");
  }
  return perShot;
}

/**
 * Opens shot `n` from the Shots tab (1 = the top row, the most recent) and
 * waits for its review screen.
 */
export async function openShot(page: Page, n = 1): Promise<void> {
  await page.getByTestId("tab-shots").click();
  const row = page.locator('[data-testid^="shot-row-"]').nth(n - 1);
  await row.waitFor({ timeout: 15_000 });
  await row.click();
  await page.getByTestId("shot-review").waitFor();
}

/**
 * Screenshot for the feedback v2 screen review:
 * test-results/screens/feedback-v2/<phase>/<name>.png, at CSS pixel size
 * (390×844 on the mobile project), device scale 1.
 */
export async function screen(
  page: Page,
  phase: string,
  name: string,
): Promise<string> {
  const path = screenPath(`feedback-v2/${phase}`, name);
  await page.screenshot({ path, scale: "css", animations: "disabled" });
  return path;
}

/** The signed-in user's shots, newest first. */
export async function listShots(
  page: Page,
): Promise<{ id: string; createdAt: number }[]> {
  const player = await apiGet<{ id: string } | null>(
    page,
    "/api/players/current",
  );
  if (!player) throw new Error("no player: onboard first");
  const shots = await apiGet<{ id: string; createdAt: number }[]>(
    page,
    `/api/shots?playerId=${player.id}`,
  );
  return [...shots].sort((a, b) => b.createdAt - a.createdAt);
}

/** Moves shots `daysAgo` days into the past (e2e builds only). */
export async function backdateShots(
  page: Page,
  shotIds: string[],
  daysAgo: number,
): Promise<void> {
  await apiPost(page, "/api/e2e/backdate", { shotIds, daysAgo });
}
