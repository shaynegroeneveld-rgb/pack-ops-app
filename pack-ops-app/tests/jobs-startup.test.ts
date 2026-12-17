import { expect, it, vi } from "vitest";
import { SupabaseSessionService } from "@/services/auth/supabase-session-service";
import { SyncEngine } from "@/data/sync/engine";

it("shares overlapping profile reads only within the same session and retries after failure", async () => {
  const read = vi.fn().mockResolvedValueOnce({ error: new Error("offline") })
    .mockResolvedValue({ data: { id: "worker", org_id: "org", role: "field" } });
  const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: read };
  const service = new SupabaseSessionService({ from: () => query } as any);
  const session = { user: { id: "worker" }, access_token: "token" } as any;
  const failed = await Promise.allSettled([service.hydrateSession(session), service.hydrateSession(session)]);
  expect(failed.map(r => r.status)).toEqual(["rejected", "rejected"]);
  expect(read).toHaveBeenCalledTimes(1);
  const result = await Promise.all([service.hydrateSession(session), service.hydrateSession({...session, access_token: "new"})]);
  expect(result.map(r => r.authenticatedUser?.accessToken)).toEqual(["token", "new"]);
  expect(read).toHaveBeenCalledTimes(3);
  localStorage.removeItem("pack-ops:offline-profile");
});

it("restoring a timer never downloads job history and the card sync still covers all four tables", async () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  const engine = new SyncEngine({ pull: { refresh } } as any);
  await engine.refreshTimers();
  expect(refresh.mock.calls).toEqual([[[{table: "active_timers"}]]]);
  refresh.mockClear();
  await engine.refreshJobCards();
  expect(refresh.mock.calls.flat(2).map(row => row.table).sort()).toEqual(["action_items","job_assignments","jobs","time_entries"]);
});
