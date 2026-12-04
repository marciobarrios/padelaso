import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-331 on the local stack: the read-only checks the owner runs before and
 * after enabling competition (plans/competition-runbook.md).
 *   * supabase/ops/competition_reconciliation.sql compares every group's stored
 *     Elo, standings, awards and closure snapshots with a fresh replay, and
 *     checks the stored Elo chain across quarters.
 *   * supabase/ops/legacy_completion_check.sql finds matches recorded before
 *     the season lifecycle migration that have a played set and no finished_at.
 * Both run exactly as the runbook says (`supabase db query -f`), in a
 * read-only session, so a write anywhere in them would fail the test.
 *
 * MAR-333: the backfill and the rollback the owner runs when competition is
 * enabled for every group, from the same files (supabase/ops/
 * competition_backfill.sql, competition_pause_replay.sql,
 * competition_resume_replay.sql).
 */

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SUPABASE = path.join(ROOT, "node_modules/.bin/supabase");
const RECONCILIATION = path.join(ROOT, "supabase/ops/competition_reconciliation.sql");
const LEGACY_CHECK = path.join(ROOT, "supabase/ops/legacy_completion_check.sql");
const BACKFILL = path.join(ROOT, "supabase/ops/competition_backfill.sql");
const PAUSE_REPLAY = path.join(ROOT, "supabase/ops/competition_pause_replay.sql");
const RESUME_REPLAY = path.join(ROOT, "supabase/ops/competition_resume_replay.sql");
const REPLAY_TRIGGERS = [
  "groups_replay_projections_timezone", "matches_replay_projections_delete",
  "matches_replay_projections_insert", "matches_replay_projections_update",
];
const run = randomUUID().slice(0, 8);

let admin: SupabaseClient;
let userId: string;
let groupId: string;
let players: string[];

const dbUrl = () => process.env.SUPABASE_DB_URL!;
/** Every transaction in this session is read-only: an INSERT, UPDATE or DELETE fails. */
const readOnlyUrl = () => `${dbUrl()}?options=-c%20default_transaction_read_only%3Don`;

// --agent no: the same plain JSON array everywhere (detected agents get a wrapped object).
const cli = (url: string, args: string[]) =>
  execFileSync(SUPABASE, ["db", "query", "--agent", "no", "--db-url", url, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

const query = <T>(url: string, args: string[]) => JSON.parse(cli(url, ["-o", "json", ...args])) as T[];

/** Test-only tampering with stored rows, as the database owner. */
const write = (sql: string) => cli(dbUrl(), [sql]);

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

interface ReconciliationRow {
  group_id: string;
  in_sync: boolean;
  projection_version_ok: boolean;
  eligible_matches: number;
  elo_missing: number;
  elo_unexpected: number;
  standings_missing: number;
  standings_unexpected: number;
  awards_missing: number;
  awards_unexpected: number;
  elo_chain_breaks: number;
  elo_cross_quarter_breaks: number;
  season_gaps: number;
  snapshot_drift: number;
  state_mismatch: boolean;
}

interface LegacyRow {
  migration_applied_at: string | null;
  unfinished_with_played_set: number;
  unfinished_match_ids: string[];
  ok: boolean;
}

function reconcile(): ReconciliationRow {
  const rows = query<ReconciliationRow>(readOnlyUrl(), ["-f", RECONCILIATION]);
  const row = rows.find((r) => r.group_id === groupId);
  if (!row) throw new Error("the reconciliation has no row for the test group");
  return row;
}

const NO_DIFFERENCES = {
  in_sync: true, projection_version_ok: true, elo_missing: 0, elo_unexpected: 0,
  standings_missing: 0, standings_unexpected: 0, awards_missing: 0, awards_unexpected: 0,
  elo_chain_breaks: 0, elo_cross_quarter_breaks: 0, season_gaps: 0, snapshot_drift: 0, state_mismatch: false,
};

/** Every column of the group's matches, to prove no check or rebuild rewrites them. */
const matchDigest = async () =>
  JSON.stringify(must(await admin.from("matches").select("*").eq("group_id", groupId).order("id")));

/**
 * Six players over three ended quarters of 2026 (closed and snapshotted) and
 * the current one, so Elo carries across quarter boundaries.
 */
function fixture() {
  const quarters = ["2026-01-12", "2026-04-13", "2026-07-13"];
  return quarters.flatMap((start, q) => Array.from({ length: 9 }, (_, i) => {
    const [a, b, c, d] = [0, 1, 2, 3].map((n) => players[(n + i + q) % players.length]);
    return {
      group_id: groupId, created_by: userId,
      date: new Date(Date.parse(`${start}T18:00:00Z`) + i * 7 * 86_400_000).toISOString(),
      team1: [a, b], team2: [c, d],
      sets: [i % 3 === 0 ? { team1Score: 4, team2Score: 6 } : { team1Score: 6, team2Score: i % 5 }],
      finished_at: "2026-11-01T00:00:00Z",
    };
  }));
}

beforeAll(async () => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email: `reconcile-${run}@example.com`, email_confirm: true });
  if (error) throw error;
  userId = data.user.id;
  groupId = (must(await admin.from("groups")
    .insert({ name: `Reconcile ${run}`, emoji: "R", invite_code: `RC${run}`.slice(0, 8), created_by: userId, timezone: "Europe/Madrid" })
    .select("id").single()) as { id: string }).id;
  must(await admin.from("group_members").insert({ group_id: groupId, user_id: userId, role: "admin" }));
  players = (must(await admin.from("players").insert(Array.from({ length: 6 }, (_, i) => (
    { name: `R${i} ${run}`, emoji: "R", group_id: groupId, created_by: userId }
  ))).select("id")) as { id: string }[]).map((p) => p.id);
  must(await admin.from("matches").insert(fixture()));
  // The runbook's rebuild; it also closes and snapshots the ended quarters.
  must(await admin.rpc("refresh_group_projections", { p_group_id: groupId }));
}, 60_000);

afterAll(async () => {
  if (!admin) return;
  if (groupId) {
    await admin.from("matches").delete().eq("group_id", groupId);
    await admin.from("players").delete().eq("group_id", groupId);
    await admin.from("groups").delete().eq("id", groupId);
  }
  if (userId) await admin.auth.admin.deleteUser(userId);
});

describe("competition reconciliation (read-only)", () => {
  it("runs in a session that refuses writes", () => {
    expect(() => query(readOnlyUrl(), [`update public.groups set name = name where id = '${groupId}'`]))
      .toThrow(/read-only transaction/);
  });

  it("calls only functions that can't write, so it writes nothing on any connection", () => {
    // Postgres refuses INSERT, UPDATE and DELETE inside stable or immutable functions.
    const rows = query<{ name: string; volatility: string }>(dbUrl(), [`
      select p.oid::regprocedure::text as name, p.provolatile as volatility from pg_proc as p
      where p.oid in (
        'public.reconcile_group_projections(uuid)'::regprocedure,
        'private.season_quarter_start(timestamptz, text)'::regprocedure,
        'private.season_snapshot_content(uuid, smallint, smallint)'::regprocedure,
        'private.has_played_set(jsonb)'::regprocedure
      )`]);
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row.volatility, row.name).not.toBe("v");
  });

  it("reports no difference for a group whose projection matches a fresh replay", async () => {
    const snapshots = must(await admin.from("group_season_snapshots").select("year,quarter").eq("group_id", groupId)) as
      { year: number; quarter: number }[];
    expect(snapshots).toEqual(expect.arrayContaining([1, 2, 3].map((quarter) => ({ year: 2026, quarter }))));
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 27 });
  });

  it("passes a group that never had an eligible match (no projection row yet)", async () => {
    const empty = (must(await admin.from("groups")
      .insert({ name: `Empty ${run}`, emoji: "E", invite_code: `EM${run}`.slice(0, 8), created_by: userId })
      .select("id").single()) as { id: string }).id;
    try {
      const row = query<ReconciliationRow>(readOnlyUrl(), ["-f", RECONCILIATION]).find((r) => r.group_id === empty);
      expect(row).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 0 });
    } finally {
      await admin.from("groups").delete().eq("id", empty);
    }
  });

  it("reports altered Elo, standings, award and season rows, and the rebuild clears them without touching matches", async () => {
    const matches = await matchDigest();
    // The last Q1 rating of one player: the next event, in Q2, no longer follows it.
    write(`
      update public.group_rating_events set rating_after = rating_after + 5
      where (group_id, match_id, player_id) = (
        select group_id, match_id, player_id from public.group_rating_events
        where group_id = '${groupId}' and player_id = '${players[0]}' and played_at < '2026-04-01'
        order by sequence desc limit 1
      )`);
    // A closed, snapshotted quarter's table.
    write(`
      update public.group_season_standings set points = points + 1
      where group_id = '${groupId}' and year = 2026 and quarter = 1 and rank = 1`);
    write(`
      delete from public.group_season_awards
      where group_id = '${groupId}' and year = 2026 and quarter = 2 and award = 'most_matches'`);
    write(`delete from public.group_seasons where group_id = '${groupId}' and year = 2026 and quarter = 2`);

    const report = reconcile();
    expect(report.in_sync).toBe(false);
    expect(report.elo_missing).toBe(1);
    expect(report.elo_unexpected).toBe(1);
    // The player's Q2 event no longer starts from the altered Q1 rating.
    expect(report.elo_chain_breaks).toBe(1);
    expect(report.elo_cross_quarter_breaks).toBe(1);
    expect(report.standings_missing).toBeGreaterThanOrEqual(1);
    expect(report.standings_unexpected).toBeGreaterThanOrEqual(1);
    expect(report.awards_missing).toBeGreaterThanOrEqual(1);
    expect(report.season_gaps).toBe(1);
    // Q1's table, and Q2's award holders.
    expect(report.snapshot_drift).toBe(2);
    expect(report.state_mismatch).toBe(true);

    must(await admin.rpc("refresh_group_projections", { p_group_id: groupId }));
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 27 });
    expect(await matchDigest()).toBe(matches);
  });
});

describe("legacy completion check (read-only)", () => {
  const legacy = () => query<LegacyRow>(readOnlyUrl(), ["-f", LEGACY_CHECK])[0];

  it("finds a match recorded before the migration with a played set and no finished_at", async () => {
    const before = legacy();
    expect(before.migration_applied_at).not.toBeNull();
    expect(before.unfinished_match_ids.length).toBe(before.unfinished_with_played_set);

    const legacyMatch = must(await admin.from("matches").insert({
      group_id: groupId, created_by: userId, created_at: "2020-01-01T10:00:00Z", date: "2020-01-01T09:00:00Z",
      team1: players.slice(0, 2), team2: players.slice(2, 4), sets: [{ team1Score: 6, team2Score: 3 }], finished_at: null,
    }).select("id").single()) as { id: string };

    const after = legacy();
    expect(after.unfinished_match_ids).toContain(legacyMatch.id);
    expect(after.unfinished_with_played_set).toBe(before.unfinished_with_played_set + 1);
    expect(after.ok).toBe(false);
    // Why reconciliation can't catch it: an unfinished match is in neither side.
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 27 });
  });
});

describe("backfill and rollback (MAR-333)", () => {
  const replayTriggers = () => query<{ tgname: string }>(dbUrl(), [`
    select tgname from pg_trigger
    where tgname in (${REPLAY_TRIGGERS.map((t) => `'${t}'`).join(", ")}) and not tgisinternal
    order by tgname`]).map((r) => r.tgname);

  const corrections = async () =>
    must(await admin.from("group_season_corrections").select("id,year,quarter,cause").eq("group_id", groupId)) as
      { id: string; year: number; quarter: number; cause: string }[];

  const recordMatch = async (date: string) => (must(await admin.from("matches").insert({
    group_id: groupId, created_by: userId, date,
    team1: players.slice(0, 2), team2: players.slice(2, 4), sets: [{ team1Score: 6, team2Score: 2 }],
    finished_at: "2026-11-02T00:00:00Z",
  }).select("id").single()) as { id: string }).id;

  it("replays every group again without changing a group already in sync", async () => {
    const matches = await matchDigest();
    const before = await corrections();
    const rows = query<{ group_id: string }>(dbUrl(), ["-f", BACKFILL]);
    expect(rows.map((r) => r.group_id)).toContain(groupId);
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 27 });
    expect(await corrections()).toEqual(before);
    expect(await matchDigest()).toBe(matches);
  });

  it("pauses the replay without blocking match recording, then resumes and catches up with nothing lost", async () => {
    const matches = JSON.parse(await matchDigest()) as { id: string }[];
    const before = await corrections();
    expect(replayTriggers()).toEqual(REPLAY_TRIGGERS);

    let paused = "";
    try {
      cli(dbUrl(), ["-f", PAUSE_REPLAY]);
      expect(replayTriggers()).toEqual([]);
      // Recording still works; the projection no longer follows it.
      paused = await recordMatch("2026-08-03T18:00:00Z");
      expect(reconcile()).toMatchObject({ in_sync: false, eligible_matches: 28 });
    } finally {
      cli(dbUrl(), ["-f", RESUME_REPLAY]);
    }
    expect(replayTriggers()).toEqual(REPLAY_TRIGGERS);

    // Resuming caught up with the paused recording by itself.
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 28 });
    // The edit to the closed third quarter made during the pause is on the record.
    expect((await corrections()).filter((c) => !before.some((b) => b.id === c.id)))
      .toEqual([expect.objectContaining({ year: 2026, quarter: 3, cause: "refresh" })]);

    // The resumed triggers replay the next recording by themselves.
    const resumed = await recordMatch("2026-08-10T18:00:00Z");
    expect(reconcile()).toMatchObject({ ...NO_DIFFERENCES, eligible_matches: 29 });

    const after = JSON.parse(await matchDigest()) as { id: string }[];
    expect(after.filter((m) => m.id !== paused && m.id !== resumed)).toEqual(matches);
  });
});
