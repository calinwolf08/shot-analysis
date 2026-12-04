import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RequestEvent } from "@sveltejs/kit";
import { resetDbSingletonForTests } from "$lib/server/db";
import { POST as playersPost } from "../players/+server";
import { GET as sessionsGet, POST as sessionsPost } from "../sessions/+server";
import { GET as shotsGet, POST as shotsPost } from "../shots/+server";
import { POST as backdate } from "../e2e/backdate/+server";

const dir = mkdtempSync(join(tmpdir(), "shotcoach-backdate-"));
const userA = { id: "user-a", email: "a@ex.com", name: "A" };
const userB = { id: "user-b", email: "b@ex.com", name: "B" };
const DAY = 86_400_000;

beforeAll(() => {
  process.env.DATABASE_PATH = join(dir, "api.sqlite");
});
afterAll(() => {
  delete process.env.DATABASE_PATH;
  delete process.env.AUTH_E2E;
  resetDbSingletonForTests();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  resetDbSingletonForTests();
  process.env.AUTH_E2E = "1";
});

type Handler = (event: RequestEvent) => Promise<Response>;

async function call(
  h: Handler,
  opts: { user?: unknown; body?: unknown; url?: string },
) {
  const url = "http://localhost" + (opts.url ?? "/");
  const res = await h({
    locals: { user: opts.user ?? null, session: null },
    request: new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    url: new URL(url),
    params: {},
  } as unknown as RequestEvent);
  return { status: res.status, body: await res.json().catch(() => null) };
}

const fakeAnalysis = (shotIndex: number) => ({
  shotIndex,
  frameRange: { start: 0, end: 10 },
  orientation: "side-left",
  overallConfidence: 0.9,
  metrics: {},
});

async function setup() {
  const p = await call(playersPost, {
    user: userA,
    body: { name: "A", shootingHand: "right", level: "advanced" },
  });
  const playerId = p.body.id as string;
  const s = await call(sessionsPost, {
    user: userA,
    body: { playerId, type: "live_practice" },
  });
  const sessionId = s.body.id as string;
  const ids: string[] = [];
  for (const i of [0, 1]) {
    const shot = await call(shotsPost, {
      user: userA,
      body: { sessionId, analysis: fakeAnalysis(i) },
    });
    ids.push(shot.body.id);
  }
  return { playerId, sessionId, ids };
}

const shots = async (sessionId: string) =>
  (
    await call(shotsGet, {
      user: userA,
      url: `/api/shots?sessionId=${sessionId}`,
    })
  ).body as { id: string; createdAt: number }[];

describe("POST /api/e2e/backdate", () => {
  it("moves the chosen shots back by whole days, and the session once all its shots move", async () => {
    const { playerId, sessionId, ids } = await setup();
    const before = await shots(sessionId);
    const sessionsBefore = (
      await call(sessionsGet, {
        user: userA,
        url: `/api/sessions?playerId=${playerId}`,
      })
    ).body as { id: string; startedAt: number }[];

    const one = await call(backdate, {
      user: userA,
      body: { shotIds: [ids[0]], daysAgo: 3 },
    });
    expect(one).toEqual({ status: 200, body: { moved: 1 } });
    let after = await shots(sessionId);
    const at = (list: typeof after, id: string) =>
      list.find((s) => s.id === id)!.createdAt;
    expect(at(before, ids[0]!) - at(after, ids[0]!)).toBe(3 * DAY);
    expect(at(after, ids[1]!)).toBe(at(before, ids[1]!));

    // The session moves only when all of its shots do.
    await call(backdate, { user: userA, body: { shotIds: ids, daysAgo: 1 } });
    after = await shots(sessionId);
    expect(at(before, ids[1]!) - at(after, ids[1]!)).toBe(DAY);
    const sessionsAfter = (
      await call(sessionsGet, {
        user: userA,
        url: `/api/sessions?playerId=${playerId}`,
      })
    ).body as { id: string; startedAt: number }[];
    expect(sessionsBefore[0]!.startedAt - sessionsAfter[0]!.startedAt).toBe(
      DAY,
    );
  });

  it("refuses another user's shots", async () => {
    const { ids } = await setup();
    const r = await call(backdate, {
      user: userB,
      body: { shotIds: [ids[0]], daysAgo: 1 },
    });
    expect(r.status).toBe(403);
  });

  it("is not there outside e2e builds", async () => {
    const { ids } = await setup();
    delete process.env.AUTH_E2E;
    await expect(
      call(backdate, { user: userA, body: { shotIds: [ids[0]], daysAgo: 1 } }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
