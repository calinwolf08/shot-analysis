/**
 * The public site: pages anyone can open without an account. They render
 * straight away, without opening the database or checking the session (see
 * src/routes/+layout.svelte). The home page `/` is the landing page; the app
 * itself starts at APP_HOME.
 */
export const PUBLIC_PATHS = ["/"] as const;

/** Where the app starts: signed-in players and the native app go here. */
export const APP_HOME = "/practice";

/**
 * localStorage key of the saved session token. src/app.html reads it before
 * the app loads, to send players at `/` straight to APP_HOME; it must match
 * the default key in src/lib/shared/auth/token-store.ts.
 */
export const SESSION_TOKEN_KEY = "shotcoach.bearer_token";

export function isPublicPath(path: string): boolean {
  return (PUBLIC_PATHS as readonly string[]).includes(path);
}
