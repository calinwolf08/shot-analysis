<script lang="ts">
  import "../app.css";
  import { onDestroy, type Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    AuthStore,
    createBetterAuthApi,
    provideAuth,
  } from "$lib/shared/auth";
  import {
    createAppServices,
    type AppServices,
  } from "$lib/shared/config/services";
  import { provideAppServices } from "$lib/shared/config/services-context";
  import { Toast } from "$lib/shared/ui";
  import { isNative } from "$lib/shared/config/platform";
  import { APP_HOME, isPublicPath } from "$lib/features/site/public-paths";

  let { children }: { children: Snippet } = $props();

  let services = $state<AppServices | null>(null);
  let bootError = $state<string | null>(null);
  /**
   * The public site renders at once: no database, no session check. The
   * native app has no landing page: its home is the app.
   */
  const native = isNative();
  const isPublic = $derived(!native && isPublicPath(page.url.pathname));

  const auth = new AuthStore(createBetterAuthApi());
  provideAuth(auth);

  // Native: `/` is the app's start page, so go straight into the app (the
  // guard below then sends a signed-out user to sign-in). On the web,
  // src/app.html does the same for players with a saved session before
  // anything loads.
  $effect(() => {
    if (native && isPublicPath(page.url.pathname)) {
      void goto(`${APP_HOME}${page.url.search}`, { replaceState: true });
    }
  });

  // Route guard: signed-out users only see /auth/*, the public site and
  // debug surfaces; signed-in users get bounced off the auth pages. Reacts
  // to both auth status changes (sign-in/out) and navigation.
  $effect(() => {
    const status = auth.status;
    const path = page.url.pathname;
    if (status === "unknown" || isPublicPath(path)) return;
    const isAuthRoute = path.startsWith("/auth");
    if (
      status === "signed-out" &&
      !isAuthRoute &&
      !path.startsWith("/__debug")
    ) {
      void goto(`/auth/sign-in${page.url.search}`, { replaceState: true });
    } else if (status === "signed-in" && isAuthRoute) {
      void goto(`${APP_HOME}${page.url.search}`, { replaceState: true });
    }
  });

  // Context must be set synchronously during init; the holder is filled in
  // once boot completes and children only render after that.
  const holder: AppServices = new Proxy({} as AppServices, {
    get(_, prop) {
      if (!services) {
        throw new Error("AppServices accessed before boot completed");
      }
      return services[prop as keyof AppServices];
    },
  });
  provideAppServices(holder);

  // Boot once, on the first app (non-public) route; a visit to the public
  // site first doesn't open the database.
  let booting = false;
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });
  $effect(() => {
    if (isPublic || booting) return;
    booting = true;
    Promise.all([createAppServices(), auth.init()])
      .then(([s]) => {
        if (destroyed) return;
        services = s;
      })
      .catch((err: unknown) => {
        if (destroyed) return;
        bootError = err instanceof Error ? err.message : String(err);
      });
  });

  // Scope player data to the signed-in user, then land users without a
  // player on onboarding — re-checked on every navigation so a fresh
  // sign-up flows straight into it, and per-account so a second account
  // on the same device onboards its own player.
  $effect(() => {
    const s = services;
    const status = auth.status;
    const userId = auth.user?.id ?? null;
    void page.url.pathname; // rerun on navigation
    if (!s) return;
    s.repos.player.setCurrentUser(status === "signed-in" ? userId : null);
    if (status !== "signed-in" || !userId) return;
    void (async () => {
      // Rows written before auth existed belong to the first account.
      await s.repos.player.claimUnowned(userId);
      await redirectIfNotOnboarded(s);
    })();
  });

  /** The signed-in user onboards until they have a player of their own. */
  async function redirectIfNotOnboarded(s: AppServices) {
    const player = await s.repos.player.getFirst();
    const path = page.url.pathname;
    if (
      !player &&
      path !== "/onboarding" &&
      !path.startsWith("/__debug") &&
      !path.startsWith("/auth")
    ) {
      await goto(`/onboarding${page.url.search}`, { replaceState: true });
    }
  }
</script>

<svelte:head>
  <title>ShotCoach</title>
</svelte:head>

{#if isPublic}
  {@render children()}
{:else if bootError}
  <main class="boot-screen" data-testid="boot-error">
    <h1>Something went wrong</h1>
    <p>ShotCoach couldn't open its database. Restart the app to try again.</p>
    <pre>{bootError}</pre>
  </main>
{:else if services}
  <div data-testid="db-ready" hidden></div>
  {#if auth.status === "signed-in" || page.url.pathname.startsWith("/auth") || page.url.pathname.startsWith("/__debug")}
    {@render children()}
  {:else}
    <!-- Signed out on an app route: the guard is redirecting to sign-in. -->
    <main class="boot-screen" aria-busy="true"><p>Loading…</p></main>
  {/if}
  <Toast />
{:else}
  <main class="boot-screen" data-testid="boot-loading" aria-busy="true">
    <p>Loading…</p>
  </main>
{/if}

<style>
  .boot-screen {
    display: grid;
    place-content: center;
    gap: var(--sc-space-3);
    min-height: 100dvh;
    padding: var(--sc-space-5);
    text-align: center;
  }
  pre {
    color: var(--sc-text-dim);
    font-size: 12px;
    white-space: pre-wrap;
  }
</style>
