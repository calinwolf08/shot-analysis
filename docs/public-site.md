# Public site

The landing page is `/welcome` (`app/src/routes/welcome/+page.svelte`). It is
prerendered to plain HTML in both builds (`+page.ts`: `ssr` and `prerender`
on), so it shows before any app JavaScript runs.

## Routing

- `app/src/lib/features/site/public-paths.ts` lists the public pages. The root
  layout renders them straight away: no database boot, no session check, no
  "Loading…".
- A signed-out **web** visitor at `/` is sent to `/welcome` once the auth check
  finishes. The native app still goes to sign-in.
- Every other signed-out page still goes to `/auth/sign-in`.
- `/` still shows "Loading…" briefly before that redirect. A server hook can't
  skip it: sign-in is a bearer token the server doesn't see on a page request.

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
- Skipping the "Loading…" flash at `/` for signed-out visitors.
