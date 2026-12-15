# Public site

The landing page is the home page `/` (`app/src/routes/+page.svelte`). The app
itself starts at `/practice`.

In the web (node) build `/` is prerendered to plain HTML, so it shows before
any app JavaScript runs. The native (static) build keeps it client-rendered:
there `index.html` is the SPA fallback for every route, so it has to stay the
plain app shell. `__PRERENDER_HOME__` in `app/vite.config.ts` switches this.

## Routing

- `app/src/lib/features/site/public-paths.ts` lists the public pages (`/`)
  and the app's start page (`APP_HOME`, `/practice`). The root layout renders
  public pages straight away: no database boot, no session check.
- A small script in `app/src/app.html` runs before anything paints. At `/` it
  sends players with a saved session token, and the native app, to
  `/practice`. The server can't make this choice: sign-in is a bearer token in
  localStorage, not a cookie. If the token has expired, the player goes to
  `/practice` and the guard sends them on to sign-in.
- The root layout also sends the native app from `/` to `/practice`, in case
  the script runs before Capacitor is ready.
- Signed-out visitors on any app page go to `/auth/sign-in`. Signing out goes
  to sign-in too, not the landing page.
- Signing in, and finishing onboarding, go to `/practice`.

## Screenshots

`app/static/site/*.webp` are real app screens (390×844 at 2×), made by
replaying pro pose data through the practice loop and opening the shot
review. **Skeleton only**: no video, no names, no likeness. Don't add frames
from the NBA clips themselves.

| File                 | Screen                                            |
| -------------------- | ------------------------------------------------- |
| `set-point.webp`     | Review, Set point: "legs still down" hip arrow    |
| `ball-wait.webp`     | Review, Release: "Ball still for 0.21 s" bar      |
| `clean-shot.webp`    | Review, Set point: every joint in zone, Form 99.3 |
| `practice-card.webp` | Practice card after a shot: three fixes, scores   |

To remake them: cut a shot from `reference-data/players/<p>/clip-1/poses.json`
into a flat fixture in `app/src-tests/fixtures/poses/` (it needs `extractedAt`,
per-frame `poseConfidence` and per-landmark `confidence`), replay it with
`/practice?e2e=replay&replayFixture=<id>`, screenshot, convert to WebP, and
delete the fixture.

## Copy rules

Each claim on the page was checked against the app. Keep it that way:

- It tracks the body only. Don't claim ball tracking, makes or shot charts.
- Practice video stays on the phone (`shot-clip-store.ts`); scores and
  measurements are saved to the account.
- Form ranges come from nine elite shooters, one vote each (D43). Timing
  targets are coaching rules, not pro data, so the page says "your form" is
  measured against them.
- Feedback comes "right after" the shot, not "instantly".
- No pricing, app-store or device claims until those are true.
- No pro names on the page.
- Plain words. Avoid "unlock", "elevate", "seamless", "journey", "level up".

## Not done yet

- Privacy policy and terms pages.
