/**
 * The public site: pages anyone can open without an account. They render
 * straight away, without opening the database or checking the session (see
 * src/routes/+layout.svelte).
 */
export const PUBLIC_PATHS = ["/welcome"] as const;

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}
