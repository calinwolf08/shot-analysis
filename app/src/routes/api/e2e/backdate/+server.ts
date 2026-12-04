/**
 * E2E-only: moves the signed-in user's shots back in time, so Progress specs
 * can place shots on past days (docs/feedback-v2-plan.md, Phase 0). Gated by
 * AUTH_E2E like the other test routes: 404 in normal builds.
 *
 * POST { shotIds: string[], daysAgo: number }
 *   Shifts each shot's created_at, and its reps' and shot scores'
 *   created_at, back by `daysAgo` days. A session whose shots are all moved
 *   moves with them. Returns { moved: number }.
 */
import { error } from "@sveltejs/kit";
import { z } from "zod";
import { json, parseBody, withUser } from "$lib/server/http";
import { ForbiddenError } from "$lib/server/errors";

const DAY_MS = 86_400_000;

const body = z.object({
  shotIds: z.array(z.string().min(1)).min(1),
  daysAgo: z.number().int().min(0).max(3650),
});

const handler = withUser(async ({ kdb, userId }, event) => {
  const input = await parseBody(event, body);
  const shots = await kdb
    .selectFrom("shots as s")
    .innerJoin("players as p", "s.player_id", "p.id")
    .select(["s.id", "s.session_id"])
    .where("s.id", "in", input.shotIds)
    .where("p.user_id", "=", userId)
    .execute();
  if (shots.length !== new Set(input.shotIds).size) {
    throw new ForbiddenError("not yours");
  }
  const by = input.daysAgo * DAY_MS;
  const ids = shots.map((s) => s.id);
  await kdb.transaction().execute(async (tx) => {
    await tx
      .updateTable("shots")
      .set((eb) => ({ created_at: eb("created_at", "-", by) }))
      .where("id", "in", ids)
      .execute();
    await tx
      .updateTable("reps")
      .set((eb) => ({ created_at: eb("created_at", "-", by) }))
      .where("shot_id", "in", ids)
      .execute();
    await tx
      .updateTable("scores")
      .set((eb) => ({ created_at: eb("created_at", "-", by) }))
      .where("scope", "=", "shot")
      .where("ref_id", "in", ids)
      .execute();
    const sessionIds = [
      ...new Set(shots.map((s) => s.session_id).filter((s) => s !== null)),
    ];
    for (const sid of sessionIds) {
      const others = await tx
        .selectFrom("shots")
        .select("id")
        .where("session_id", "=", sid)
        .where("id", "not in", ids)
        .executeTakeFirst();
      if (others) continue;
      await tx
        .updateTable("sessions")
        .set((eb) => ({
          started_at: eb("started_at", "-", by),
          completed_at: eb("completed_at", "-", by),
        }))
        .where("id", "=", sid)
        .execute();
    }
  });
  return json({ moved: ids.length });
});

export const POST: typeof handler = async (event) => {
  if (process.env.AUTH_E2E !== "1") throw error(404, "Not found");
  return handler(event);
};
