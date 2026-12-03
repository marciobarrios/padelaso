import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-334 on the local stack: supabase/ops/competition_pilot_metrics.sql, the
 * read-only before/after report the owner runs on the competition pilot
 * (plans/competition-pilot-metrics.md). It runs in a read-only session, so a
 * write anywhere in it would fail the test.
 */

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SUPABASE = path.join(ROOT, "node_modules/.bin/supabase");
const METRICS = path.join(ROOT, "supabase/ops/competition_pilot_metrics.sql");
const run = randomUUID().slice(0, 8);
const DAY = 86_400_000;

let admin: SupabaseClient;
let userId: string;
let groupId: string;
let otherGroupId: string;
let players: string[];
let pilotStart: string;

const dbUrl = () => process.env.SUPABASE_DB_URL!;
const readOnlyUrl = () => `${dbUrl()}?options=-c%20default_transaction_read_only%3Don`;

const cli = (url: string, args: string[]) =>
  execFileSync(SUPABASE, ["db", "query", "--agent", "no", "--db-url", url, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
const query = <T>(url: string, args: string[]) => JSON.parse(cli(url, ["-o", "json", ...args])) as T[];

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

/** The owner edits the params lines at the top of the file; the test does the same. */
function withParams(sql: string, params: { pilotStart: string; weeks: number; groupIds: string[] | null }) {
  const edits: [RegExp, string][] = [
    [/date '\d{4}-\d{2}-\d{2}' as pilot_start/, `date '${params.pilotStart}' as pilot_start`],
    [/\d+ as weeks/, `${params.weeks} as weeks`],
    [/null::uuid\[\] as group_ids/, params.groupIds
      ? `array[${params.groupIds.map((id) => `'${id}'`).join(", ")}]::uuid[] as group_ids`
      : "null::uuid[] as group_ids"],
  ];
  return edits.reduce((text, [pattern, replacement]) => {
    if (!pattern.test(text)) throw new Error(`params line not found: ${pattern}`);
    return text.replace(pattern, replacement);
  }, sql);
}

interface MetricsRow {
  group_id: string;
  group_name: string;
  seasons_enabled: boolean;
  period: "before" | "after";
  first_day: string | null;
  last_day: string | null;
  weeks: number;
  matches: number;
  matches_per_week: number | null;
  active_players: number;
  weekly_active_players: number | null;
  repeat_players_pct: number | null;
  elo_sd: number | null;
  elo_range: number | null;
  partnerships: number;
  partnership_coverage_pct: number | null;
  new_partnerships: number;
  votes_per_match: number | null;
  highlights_per_match: number | null;
}

const COLUMNS = [
  "group_id", "group_name", "seasons_enabled", "period", "first_day", "last_day", "weeks", "matches",
  "matches_per_week", "active_players", "weekly_active_players", "repeat_players_pct", "elo_sd", "elo_range",
  "partnerships", "partnership_coverage_pct", "new_partnerships", "votes_per_match", "highlights_per_match",
];

function report(params: { start?: string; weeks?: number; groupIds?: string[] | null } = {}) {
  const sql = withParams(readFileSync(METRICS, "utf8"), {
    pilotStart: params.start ?? pilotStart, weeks: params.weeks ?? 2, groupIds: params.groupIds === undefined ? [groupId] : params.groupIds,
  });
  // An edited copy, run with -f exactly as the owner runs the file.
  const dir = mkdtempSync(path.join(tmpdir(), "pilot-metrics-"));
  const file = path.join(dir, "competition_pilot_metrics.sql");
  writeFileSync(file, sql);
  let rows: MetricsRow[];
  try {
    rows = query<MetricsRow>(readOnlyUrl(), ["-f", file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // numeric columns may come back as strings.
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key, typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value,
  ])) as unknown as MetricsRow);
}

/** Local (Europe/Madrid) noon, `days` after the pilot's first day. */
const at = (days: number) => new Date(Date.parse(`${pilotStart}T11:00:00Z`) + days * DAY).toISOString();

beforeAll(async () => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email: `pilot-${run}@example.com`, email_confirm: true });
  if (error) throw error;
  userId = data.user.id;

  // Two complete weeks on each side: the pilot started 14 local days ago.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
  pilotStart = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * DAY).toISOString().slice(0, 10);

  const groups = must(await admin.from("groups").insert([
    { name: `Pilot ${run}`, emoji: "P", invite_code: `PI${run}`.slice(0, 8), created_by: userId, timezone: "Europe/Madrid" },
    { name: `Other ${run}`, emoji: "O", invite_code: `PO${run}`.slice(0, 8), created_by: userId, timezone: "Europe/Madrid" },
  ]).select("id, name")) as { id: string; name: string }[];
  groupId = groups.find((g) => g.name.startsWith("Pilot"))!.id;
  otherGroupId = groups.find((g) => g.name.startsWith("Other"))!.id;
  must(await admin.from("group_members").insert([
    { group_id: groupId, user_id: userId, role: "admin" },
    { group_id: otherGroupId, user_id: userId, role: "admin" },
  ]));
  players = (must(await admin.from("players").insert(Array.from({ length: 6 }, (_, i) => (
    { name: `P${i} ${run}`, emoji: "P", group_id: groupId, created_by: userId }
  ))).select("id, name")) as { id: string; name: string }[])
    .sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id);
  const others = (must(await admin.from("players").insert(Array.from({ length: 4 }, (_, i) => (
    { name: `O${i} ${run}`, emoji: "O", group_id: otherGroupId, created_by: userId }
  ))).select("id")) as { id: string }[]).map((p) => p.id);

  const [p0, p1, p2, p3, p4, p5] = players;
  const match = (days: number, team1: string[], team2: string[], extra: object = {}) => ({
    group_id: groupId, created_by: userId, date: at(days), team1, team2,
    sets: [{ team1Score: 6, team2Score: 3 }], finished_at: at(days), ...extra,
  });
  const inserted = must(await admin.from("matches").insert([
    // Before both windows: P2 and P3 have already played together.
    match(-20, [p2, p3], [p4, p5]),
    // Before, week 1 of 2. Week 2 has no match.
    match(-14, [p0, p1], [p2, p3]),
    match(-13, [p0, p1], [p2, p3]),
    // Not finished: never counted.
    match(-12, [p0, p4], [p1, p5], { finished_at: null }),
    // After, week 1.
    match(0, [p0, p2], [p1, p3]),
    // After, week 2.
    match(8, [p0, p4], [p1, p5]),
    match(9, [p0, p1], [p4, p5]),
    // Today, in the week that hasn't ended: outside both windows.
    match(14, [p2, p3], [p4, p5]),
  ]).select("id, date")) as { id: string; date: string }[];
  const byDay = (days: number) => inserted.find((m) => Date.parse(m.date) === Date.parse(at(days)))!.id;

  must(await admin.from("matches").insert({
    group_id: otherGroupId, created_by: userId, date: at(1), team1: others.slice(0, 2), team2: others.slice(2, 4),
    sets: [{ team1Score: 6, team2Score: 3 }], finished_at: at(1),
  }));
  must(await admin.from("match_events").insert([p0, p1, p2].map((player_id) => (
    { match_id: byDay(-14), player_id, type: "ace", created_by: userId, created_at: at(-14) }
  ))));
  must(await admin.from("match_votes").insert([
    { match_id: byDay(0), voter_player_id: p1, voted_for_player_id: p0, vote_type: "mvp", created_at: at(0) },
    { match_id: byDay(0), voter_player_id: p2, voted_for_player_id: p0, vote_type: "mvp", created_at: at(0) },
    // Cast during the pilot on a "before" match: not part of the before window.
    { match_id: byDay(-14), voter_player_id: p3, voted_for_player_id: p0, vote_type: "mvp", created_at: at(1) },
  ]));
  // Recorded during the pilot on a "before" match: not counted either.
  must(await admin.from("match_events").insert({ match_id: byDay(-13), player_id: p3, type: "ace", created_by: userId, created_at: at(1) }));
  for (const id of [groupId, otherGroupId]) must(await admin.rpc("refresh_group_projections", { p_group_id: id }));
}, 60_000);

afterAll(async () => {
  if (!admin) return;
  for (const id of [groupId, otherGroupId].filter(Boolean)) {
    await admin.from("matches").delete().eq("group_id", id);
    await admin.from("players").delete().eq("group_id", id);
    await admin.from("groups").delete().eq("id", id);
  }
  if (userId) await admin.auth.admin.deleteUser(userId);
});

/** Each player's last stored Elo before `end`, then the population spread: independent of the SQL. */
async function eloSpread(playerIds: string[], end: string) {
  const events = must(await admin.from("group_rating_events").select("player_id, sequence, rating_after")
    .eq("group_id", groupId).lt("played_at", end)) as { player_id: string; sequence: number; rating_after: number }[];
  const ratings = playerIds.map((id) => events.filter((e) => e.player_id === id)
    .sort((a, b) => b.sequence - a.sequence)[0].rating_after);
  const mean = ratings.reduce((a, b) => a + b, 0) / ratings.length;
  const sd = Math.sqrt(ratings.reduce((a, b) => a + (b - mean) ** 2, 0) / ratings.length);
  return { sd: Math.round(sd), range: Math.round(Math.max(...ratings) - Math.min(...ratings)) };
}

describe("competition pilot metrics (read-only)", () => {
  it("calls only functions that can't write, so it writes nothing on any connection", () => {
    // Postgres refuses INSERT, UPDATE and DELETE inside stable or immutable functions.
    const rows = query<{ name: string; volatility: string }>(dbUrl(), [`
      select p.oid::regprocedure::text as name, p.provolatile as volatility from pg_proc as p
      where p.oid in (
        'private.match_is_season_eligible(timestamptz, uuid[], uuid[], jsonb)'::regprocedure,
        'private.has_played_set(jsonb)'::regprocedure
      )`]);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.volatility, row.name).not.toBe("v");
  });

  it("reports each group before and after the pilot, from complete weeks only", async () => {
    const [before, after] = report();
    const [p0, p1, p2, p3, p4, p5] = players;

    expect(before).toMatchObject({
      group_id: groupId, period: "before", weeks: 2, matches: 2, matches_per_week: 1,
      active_players: 4,
      // Week 1: four players. Week 2: nobody.
      weekly_active_players: 2,
      // Nobody played in both weeks.
      repeat_players_pct: 0,
      // P0+P1 and P2+P3 out of the 6 possible pairs of four players.
      partnerships: 2, partnership_coverage_pct: 33.3,
      // P2+P3 had played together before the window.
      new_partnerships: 1,
      votes_per_match: 0, highlights_per_match: 1.5,
    });
    expect(after).toMatchObject({
      group_id: groupId, period: "after", weeks: 2, matches: 3, matches_per_week: 1.5,
      active_players: 6,
      weekly_active_players: 4,
      // P0 and P1 played in both weeks.
      repeat_players_pct: 33.3,
      // P0+P2, P1+P3, P0+P4, P1+P5, P0+P1, P4+P5 out of 15.
      partnerships: 6, partnership_coverage_pct: 40,
      // P0+P1 (before window) and P4+P5 (day -20) had played together.
      new_partnerships: 4,
      votes_per_match: 0.7, highlights_per_match: 0,
    });

    // Windows are local days: before [start-14, start-1], after [start, start+13].
    const day = (offset: number) => new Date(Date.parse(`${pilotStart}T00:00:00Z`) + offset * DAY).toISOString().slice(0, 10);
    expect([before.first_day, before.last_day, after.first_day, after.last_day])
      .toEqual([day(-14), day(-1), day(0), day(13)]);

    const end = (offset: number) => new Date(Date.parse(at(offset)) - 11 * 3_600_000).toISOString();
    const beforeElo = await eloSpread([p0, p1, p2, p3], end(0));
    const afterElo = await eloSpread([p0, p1, p2, p3, p4, p5], end(14));
    expect(beforeElo.sd).toBeGreaterThan(0);
    expect([before.elo_sd, before.elo_range]).toEqual([beforeElo.sd, beforeElo.range]);
    expect([after.elo_sd, after.elo_range]).toEqual([afterElo.sd, afterElo.range]);
  });

  it("compares windows of equal length: the complete weeks of an ongoing pilot", () => {
    // Four weeks asked, two have ended: both windows are two weeks.
    const [before, after] = report({ weeks: 4 });
    expect(before).toMatchObject({ weeks: 2, matches: 2 });
    expect(after).toMatchObject({ weeks: 2, matches: 3, matches_per_week: 1.5 });
  });

  it("has nothing to compare before the pilot's first week has ended", () => {
    const today = new Date(Date.parse(`${pilotStart}T00:00:00Z`) + 14 * DAY).toISOString().slice(0, 10);
    const rows = report({ start: today });
    expect(rows.map((r) => r.period)).toEqual(["before", "after"]);
    for (const row of rows) expect(row).toMatchObject({ weeks: 0, first_day: null, last_day: null, matches: 0 });
  });

  it("leaves repeat participation empty in a 1-week window", () => {
    const [before, after] = report({ weeks: 1 });
    // Days -7 to -1: no match.
    expect(before).toMatchObject({ weeks: 1, matches: 0, repeat_players_pct: null });
    expect(after).toMatchObject({ weeks: 1, matches: 1, repeat_players_pct: null });
  });

  it("covers every group with matches when no group is named, and keeps groups apart", () => {
    const rows = report({ groupIds: null });
    const other = rows.filter((r) => r.group_id === otherGroupId);
    expect(other.map((r) => [r.period, r.matches, r.active_players])).toEqual([["before", 0, 0], ["after", 1, 4]]);
    expect(rows.filter((r) => r.group_id === groupId).map((r) => r.matches)).toEqual([2, 3]);
  });

  it("shows a named group even when it played no match in either window", async () => {
    const quiet = (must(await admin.from("groups")
      .insert({ name: `Quiet ${run}`, emoji: "Q", invite_code: `PQ${run}`.slice(0, 8), created_by: userId })
      .select("id").single()) as { id: string }).id;
    try {
      expect(report({ groupIds: [quiet] }).map((r) => [r.period, r.matches, r.active_players]))
        .toEqual([["before", 0, 0], ["after", 0, 0]]);
      expect(report({ groupIds: null }).some((r) => r.group_id === quiet)).toBe(false);
    } finally {
      await admin.from("groups").delete().eq("id", quiet);
    }
  });

  it("returns group-level numbers only: no player ids, names or emails", () => {
    const rows = report({ groupIds: null });
    for (const row of rows) expect(Object.keys(row).sort()).toEqual([...COLUMNS].sort());
    const text = JSON.stringify(rows);
    for (const id of players) expect(text).not.toContain(id);
    expect(text).not.toContain(`P0 ${run}`);
    expect(text).not.toContain("@example.com");
  });
});
