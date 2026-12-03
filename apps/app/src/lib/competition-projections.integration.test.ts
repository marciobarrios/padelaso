import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getGroupElo, getGroupSeasonAwards, getGroupSeasonSnapshots, getGroupSeasonStandings, listAllGroupMatches } from "@padelaso/data/queries";
import { computeSeasonAwards } from "@padelaso/domain/season-awards";
import { computeGroupElo, roundRating } from "@padelaso/domain/elo";
import { computeSeasons, getSeasonKey } from "@padelaso/domain/seasons";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-253 on the local stack: the database replay of Elo and season standings
 * (refresh_group_projections) matches the TS engines on a group with more than
 * 1,000 matches over several quarters, retries and concurrent refreshes don't
 * double count, match rows are untouched, and only members read the result.
 * MAR-254: concurrent match edits from several clients keep the stored
 * projection equal to a fresh replay, without anyone calling a refresh.
 * MAR-256: the client reads (getGroupElo, getGroupSeasonStandings) serve the
 * stored projection and equal the TS engines on the full history.
 * MAR-239: the stored season awards (getGroupSeasonAwards) equal
 * computeSeasonAwards, through the same edits and the deletion.
 * MAR-240: each closed quarter is snapshotted once, even under concurrent
 * reads, with the stored standings and awards; only members read it.
 *
 * The concurrency tests run on a smaller group (MAR-360). Concurrent requests
 * queue on the group's lock and their projection replays run one after another,
 * so the last one waits for every replay before it. API requests have an 8 s
 * statement timeout, and on slow CI runners a queue of 1,100-match replays passed it.
 * Scale is covered by the full-history tests above them.
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const TIMEZONE = "Europe/Madrid";
const MATCHES = 1_100;
// Every tenth fixture match: still six quarters and the live match, a tenth of the replay.
const CONCURRENT_EVERY = 10;
const CONCURRENT_MATCHES = MATCHES / CONCURRENT_EVERY;
const PAGE = 1_000;

let admin: SupabaseClient;
let member: { id: string; client: SupabaseClient };
let stranger: { id: string; client: SupabaseClient };
let groupId: string;
let concurrentGroupId: string;
let otherGroupId: string;
const createdUsers: string[] = [];

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

async function createUser(name: string) {
  const email = `projections-${name}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  createdUsers.push(data.user.id);
  const client = createClient(API(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const session = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (session.error) throw session.error;
  return { id: data.user.id, client };
}

/** Every row of a projection table for a group, past the API's 1,000-row cap. */
async function readAll<T>(client: SupabaseClient, table: string, group: string, order: string[]): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = client.from(table).select("*").eq("group_id", group);
    for (const column of order) query = query.order(column);
    const page = must(await query.range(from, from + PAGE - 1)) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** Deterministic pseudo-random sequence, so a failure reproduces. */
function sequence(seed: number) {
  let state = seed;
  return () => (state = (state * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
}

/**
 * Eight players rotating over ~16 months (six quarters in Madrid), with wins,
 * draws, multi-set matches, same-day matches recorded in one batch (identical
 * created_at, so the id breaks the tie), a match at 23:30 UTC on 30 September
 * (Q4 in Madrid), and matches that must not count: still live, 0-0, a team of one.
 */
function fixture(group: string, userId: string, players: string[]) {
  const random = sequence(237);
  const pick = () => {
    const pool = [...players];
    return Array.from({ length: 4 }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
  };
  const start = Date.UTC(2025, 9, 1, 18);
  return Array.from({ length: MATCHES }, (_, i) => {
    const [a, b, c, d] = pick();
    const roll = random();
    const sets = roll < 0.05
      ? [{ team1Score: 6, team2Score: 6 }]
      : roll < 0.15
        ? [{ team1Score: 6, team2Score: 4 }, { team1Score: 3, team2Score: 6 }, { team1Score: 7, team2Score: 5 }]
        : roll < 0.2
          ? [{ team1Score: 6, team2Score: 4 }, { team1Score: 4, team2Score: 6 }]
          : [random() < 0.5 ? { team1Score: 6, team2Score: Math.floor(random() * 5) } : { team1Score: Math.floor(random() * 5), team2Score: 6 }];
    const match = {
      group_id: group, created_by: userId,
      // Two or three matches share each day.
      date: new Date(start + Math.floor(i / 2.3) * 86_400_000).toISOString(),
      team1: [a, b], team2: [c, d], sets,
      // Explicit: in a bulk insert PostgREST fills a key missing from one row with null.
      finished_at: "2026-12-31T00:00:00Z" as string | null,
    };
    if (i === 500) return { ...match, finished_at: null };
    if (i === 501) return { ...match, sets: [{ team1Score: 0, team2Score: 0 }] };
    if (i === 502) return { ...match, team1: [a], team2: [c, d] };
    if (i === 503) return { ...match, date: "2026-09-30T23:30:00Z" };
    return match;
  });
}

async function seedGroup(name: string, userId: string, count: number, every = 1) {
  const group = must(await admin.from("groups")
    .insert({ name, emoji: "P", invite_code: `${name.slice(0, 2)}${run}`.slice(0, 8), created_by: userId, timezone: TIMEZONE })
    .select("id").single()) as { id: string };
  must(await admin.from("group_members").insert({ group_id: group.id, user_id: userId, role: "admin" }));
  const players = (must(await admin.from("players").insert(Array.from({ length: 8 }, (_, i) => (
    { name: `P${i} ${run}`, emoji: "P", group_id: group.id, created_by: userId }
  ))).select("id")) as { id: string }[]).map((p) => p.id);
  const rows = fixture(group.id, userId, players).filter((_, i) => i % every === 0).slice(0, count);
  // Batches of 250: every row of a batch shares one created_at.
  for (let i = 0; i < rows.length; i += 250) must(await admin.from("matches").insert(rows.slice(i, i + 250)));
  return group.id;
}

const refresh = async (group: string) => must(await admin.rpc("refresh_group_projections", { p_group_id: group }));
const reconcile = async (group: string) =>
  must(await admin.rpc("reconcile_group_projections", { p_group_id: group })) as { inSync: boolean; eligibleMatches: number };

interface RatingRow {
  match_id: string; player_id: string; sequence: number; team: number; result: string; actual: number;
  played_at: string; team_rating: number; opponent_rating: number; expected: number; k: number;
  provisional: boolean; match_number: number; rating_before: number; rating_after: number; projection_version: number;
}
interface StandingRow {
  year: number; quarter: number; player_id: string; rank: number; matches: number; wins: number; draws: number;
  losses: number; points: number; games_for: number; games_against: number;
}

const pickStanding = ({ year, quarter, player_id, rank, matches, wins, draws, losses, points, games_for, games_against }: StandingRow) =>
  ({ year, quarter, player_id, rank, matches, wins, draws, losses, points, games_for, games_against });
const byKey = (a: { year: number; quarter: number; player_id: string }, b: typeof a) =>
  a.year - b.year || a.quarter - b.quarter || a.player_id.localeCompare(b.player_id);

/** computeSeasons tables as stored standing rows, sorted for comparison. */
const engineStandings = (tables: ReturnType<typeof computeSeasons>) =>
  tables.flatMap((table) => {
    const [year, quarter] = table.season.split("-Q").map(Number);
    return table.standings.map((s) => ({
      year, quarter, player_id: s.playerId, rank: s.rank, matches: s.matches, wins: s.wins, draws: s.draws,
      losses: s.losses, points: s.points, games_for: s.gamesFor, games_against: s.gamesAgainst,
    }));
  }).sort(byKey);

/**
 * What a member's client reads from the projection equals the TS engines on the
 * group's raw matches. Within a match the engine lists players in roster order
 * and the read by player id, so events are compared in one order.
 */
async function expectReadsMatchEngines(group: string, matches: Awaited<ReturnType<typeof listAllGroupMatches>>,
  deletedPlayers?: Map<string, string>) {
  const inOrder = (events: { sequence: number; team: number; playerId: string }[]) =>
    [...events].sort((a, b) => a.sequence - b.sequence || a.team - b.team || (a.playerId < b.playerId ? -1 : 1));
  const engine = computeGroupElo(group, matches);
  const read = await getGroupElo(member.client, group);
  expect(read.ratings).toEqual(engine.ratings);
  expect(read.events).toEqual(inOrder(engine.events));

  const tables = computeSeasons(matches, { timeZone: TIMEZONE, deletedPlayers });
  expect(await getGroupSeasonStandings(member.client, group))
    .toEqual(tables.map(({ season, standings, leaders }) => ({ season, standings, leaders })));

  const awards = computeSeasonAwards(matches, engine.events, { timeZone: TIMEZONE, deletedPlayers });
  const stored = (await getGroupSeasonAwards(member.client, group))
    .map(({ season, awards: list }) => ({
      season,
      awards: list.map((award) => {
        const { grantedAt, ...rest } = award;
        expect(Date.parse(grantedAt)).not.toBeNaN();
        return rest;
      }),
    }));
  expect(stored).toEqual(awards);
  // The fixture reaches every award, so each rule is compared on real volume.
  expect(new Set(stored.flatMap((s) => s.awards.map((a) => a.award))).size).toBe(9);
}

beforeAll(async () => {
  admin = createClient(API(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  member = await createUser("member");
  stranger = await createUser("stranger");
  groupId = await seedGroup(`Projections ${run}`, member.id, MATCHES);
  concurrentGroupId = await seedGroup(`Concurrent ${run}`, member.id, CONCURRENT_MATCHES, CONCURRENT_EVERY);
  otherGroupId = await seedGroup(`Other ${run}`, stranger.id, 20);
  await refresh(otherGroupId);
}, 120_000);

afterAll(async () => {
  if (!admin) return;
  for (const id of [groupId, concurrentGroupId, otherGroupId].filter(Boolean)) {
    await admin.from("matches").delete().eq("group_id", id);
    await admin.from("players").delete().eq("group_id", id);
    await admin.from("groups").delete().eq("id", id);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe("persisted competition projections on the real stack", () => {
  it("replays the full history beyond 1,000 matches exactly like the TS engines", async () => {
    const matchesBefore = await listAllGroupMatches(admin, groupId);
    expect(matchesBefore).toHaveLength(MATCHES);

    const summary = await refresh(groupId);
    expect(summary).toMatchObject({ projectionVersion: 2, eligibleMatches: MATCHES - 3 });

    // The TS engines replay the same raw matches; they skip a live match (finishedAt null) themselves.
    const elo = computeGroupElo(groupId, matchesBefore);
    const events = await readAll<RatingRow>(admin, "group_rating_events", groupId, ["sequence", "team", "player_id"]);
    expect(events).toHaveLength(elo.events.length);
    expect(events.length).toBeGreaterThan(4_000);

    // Within a match the engine lists team 1 then team 2 in roster order; compare per match and player.
    const key = (matchId: string, playerId: string) => `${matchId}:${playerId}`;
    const stored = new Map(events.map((row) => [key(row.match_id, row.player_id), row]));
    for (const event of elo.events) {
      const row = stored.get(key(event.matchId, event.playerId));
      expect(row, `${event.matchId} ${event.playerId}`).toBeDefined();
      expect({
        sequence: row!.sequence, team: row!.team, result: row!.result, actual: Number(row!.actual),
        playedAt: new Date(row!.played_at).toISOString(), teamRating: roundRating(row!.team_rating),
        opponentRating: roundRating(row!.opponent_rating), expected: roundRating(row!.expected, 4), k: row!.k,
        provisional: row!.provisional, matchNumber: row!.match_number, ratingBefore: roundRating(row!.rating_before),
        ratingAfter: roundRating(row!.rating_after), delta: roundRating(row!.rating_after - row!.rating_before),
      }).toEqual({
        sequence: event.sequence, team: event.team, result: event.result, actual: event.actual,
        playedAt: event.playedAt, teamRating: event.teamRating, opponentRating: event.opponentRating,
        expected: event.expected, k: event.k, provisional: event.provisional, matchNumber: event.matchNumber,
        ratingBefore: event.ratingBefore, ratingAfter: event.ratingAfter, delta: event.delta,
      });
    }

    const tables = computeSeasons(matchesBefore, { timeZone: TIMEZONE });
    expect(tables.length).toBeGreaterThanOrEqual(5);
    const standings = await readAll<StandingRow>(admin, "group_season_standings", groupId, ["year", "quarter", "rank", "player_id"]);
    expect(standings.map(pickStanding).sort(byKey)).toEqual(engineStandings(tables));

    // The 23:30 UTC match on 30 September counts in Q4 2026 in Madrid.
    const boundary = matchesBefore.find((m) => new Date(m.date).toISOString() === "2026-09-30T23:30:00.000Z")!;
    expect(tables.find((t) => t.season === "2026-Q4")!.matches.some((m) => m.matchId === boundary.id)).toBe(true);

    // Source matches are unchanged by the replay.
    expect(await listAllGroupMatches(admin, groupId)).toEqual(matchesBefore);
    expect(await reconcile(groupId)).toMatchObject({ inSync: true, eligibleMatches: MATCHES - 3 });
  }, 120_000);

  it("serves every client the engines' numbers from the projection, past 1,000 matches", async () => {
    const matches = await listAllGroupMatches(admin, groupId);
    await expectReadsMatchEngines(groupId, matches);
    const elo = await getGroupElo(member.client, groupId);
    expect(new Set(elo.events.map((e) => e.matchId)).size).toBe(MATCHES - 3);
    expect((await getGroupSeasonStandings(member.client, groupId)).length).toBeGreaterThanOrEqual(5);

    // A non-member reads nothing, through the same functions.
    expect(await getGroupElo(stranger.client, groupId)).toEqual({ groupId, ratings: [], events: [] });
    expect(await getGroupSeasonStandings(stranger.client, groupId)).toEqual([]);
  }, 120_000);

  it("converges on the same rows after retries and concurrent refreshes", async () => {
    const group = concurrentGroupId;
    await refresh(group);
    const snapshot = async () => ({
      events: await readAll<RatingRow>(admin, "group_rating_events", group, ["sequence", "player_id"]),
      standings: await readAll<StandingRow>(admin, "group_season_standings", group, ["year", "quarter", "player_id"]),
      state: await readAll<object>(admin, "group_projections", group, ["group_id"]),
    });
    const before = await snapshot();
    expect(before.events.length).toBeGreaterThan(0);
    await Promise.all([refresh(group), refresh(group), refresh(group)]);
    expect(await snapshot()).toEqual(before);
    expect(await reconcile(group)).toMatchObject({ inSync: true });
  }, 120_000);

  it("only lets the service role write through refresh, never directly", async () => {
    // Drift and its repair are covered in pgTAP, where the database owner can inject it.
    for (const table of ["group_rating_events", "group_season_standings", "group_projections"]) {
      expect((await admin.from(table).delete().eq("group_id", groupId)).error).not.toBeNull();
    }
    expect(await reconcile(groupId)).toMatchObject({ inSync: true });
  });

  it("lets members read their group's projections and nobody else", async () => {
    const own = must(await member.client.from("group_projections").select("eligible_matches").eq("group_id", groupId));
    expect(own).toEqual([{ eligible_matches: MATCHES - 3 }]);
    const ownEvents = await member.client.from("group_rating_events").select("match_id", { count: "exact", head: true })
      .eq("group_id", groupId);
    expect(ownEvents.count).toBeGreaterThan(4_000);

    for (const table of ["group_rating_events", "group_season_standings", "group_projections"]) {
      expect(must(await stranger.client.from(table).select("group_id").eq("group_id", groupId))).toEqual([]);
      expect(must(await member.client.from(table).select("group_id").eq("group_id", otherGroupId))).toEqual([]);
    }
    expect(must(await stranger.client.from("group_projections").select("group_id"))).toEqual([{ group_id: otherGroupId }]);
  });

  it("refuses refresh, reconcile and direct writes from signed-in users", async () => {
    expect((await member.client.rpc("refresh_group_projections", { p_group_id: groupId })).error).not.toBeNull();
    expect((await member.client.rpc("reconcile_group_projections", { p_group_id: groupId })).error).not.toBeNull();
    // No write grant: the delete fails, and nothing changed.
    expect((await member.client.from("group_season_standings").delete().eq("group_id", groupId)).error).not.toBeNull();
    expect(await reconcile(groupId)).toMatchObject({ inSync: true });
  });

  // MAR-240. Before the edits below, which correct closed quarters.
  it("snapshots each closed quarter once, as members' clients read it, through concurrent reads", async () => {
    const reads = await Promise.all(Array.from({ length: 5 }, () =>
      member.client.rpc("get_group_seasons", { p_group_id: groupId })));
    for (const read of reads) expect(read.error).toBeNull();
    const closed = (must(reads[0]) as { seasons: { year: number; quarter: number; status: string }[] }).seasons
      .filter((season) => season.status === "closed").map((season) => `${season.year}-Q${season.quarter}`);
    expect(closed.length).toBeGreaterThanOrEqual(4);

    const snapshots = await getGroupSeasonSnapshots(member.client, groupId);
    expect(snapshots.map((s) => [s.season, s.version])).toEqual(closed.map((season) => [season, 1]));
    // The fixture's seasons were created after they ended.
    expect(new Set(snapshots.map((s) => s.kind))).toEqual(new Set(["retroactive"]));

    // Each snapshot holds the closed quarter's stored standings and awards.
    const standings = new Map((await getGroupSeasonStandings(member.client, groupId)).map((t) => [t.season, t]));
    const awards = new Map((await getGroupSeasonAwards(member.client, groupId)).map((s) => [s.season, s.awards]));
    for (const snapshot of snapshots) {
      expect(snapshot.standings).toEqual(standings.get(snapshot.season));
      expect(snapshot.awards).toEqual(awards.get(snapshot.season) ?? []);
      expect(snapshot.champions).toEqual(snapshot.awards.filter((a) => a.award === "champion").map((a) => a.playerId).sort());
    }

    expect(await getGroupSeasonSnapshots(stranger.client, groupId)).toEqual([]);
    // A shared recap link shows a non-member nothing: no awards either (MAR-242).
    expect(await getGroupSeasonAwards(stranger.client, groupId)).toEqual([]);
    expect((await member.client.from("group_season_snapshots").delete().eq("group_id", groupId)).error).not.toBeNull();
    expect((await getGroupSeasonSnapshots(member.client, groupId)).length).toBe(snapshots.length);
  });

  // MAR-257. Near the end: it deletes a player from the shared fixture.
  it("keeps a deleted player's results: Elo unchanged, standings as the TS engine computes them", async () => {
    const matchesBefore = await listAllGroupMatches(admin, groupId);
    const eventsBefore = await readAll<RatingRow>(admin, "group_rating_events", groupId, ["sequence", "player_id"]);
    const target = matchesBefore[0].team1[0];

    const outcome = must(await member.client.rpc("delete_player_atomic", { p_player_id: target })) as Record<string, unknown>;
    expect(outcome).toMatchObject({ player_id: target, updated_matches: 0 });
    expect(outcome.kept_matches).toBeGreaterThan(100);

    // Clients no longer see the player; the matches still name it, 2v2.
    expect(must(await member.client.from("players").select("id").eq("id", target))).toEqual([]);
    expect(await listAllGroupMatches(admin, groupId)).toEqual(matchesBefore);
    expect(await reconcile(groupId)).toMatchObject({ inSync: true, eligibleMatches: MATCHES - 3 });
    expect(await readAll<RatingRow>(admin, "group_rating_events", groupId, ["sequence", "player_id"])).toEqual(eventsBefore);

    const { deleted_at: deletedAt } = must(await admin.from("players").select("deleted_at").eq("id", target).single()) as
      { deleted_at: string };
    const tables = computeSeasons(matchesBefore,
      { timeZone: TIMEZONE, deletedPlayers: new Map([[target, deletedAt]]) });
    const standings = await readAll<StandingRow>(admin, "group_season_standings", groupId, ["year", "quarter", "player_id"]);
    expect(standings.map(pickStanding).sort(byKey)).toEqual(engineStandings(tables));
    // Earlier quarters keep the player; the deletion quarter and later ones don't.
    expect(standings.some((s) => s.player_id === target)).toBe(true);
    const deletionSeason = getSeasonKey(deletedAt, TIMEZONE);
    for (const table of tables.filter((t) => t.season >= deletionSeason)) {
      expect(table.standings.some((s) => s.playerId === target)).toBe(false);
    }
  }, 120_000);

  // MAR-254, with MAR-257's deletion: on the smaller group, so a dozen queued replays stay fast.
  it("stays equal to a fresh replay through concurrent edits from several clients", async () => {
    const group = concurrentGroupId;
    const otherBefore = {
      events: await readAll<RatingRow>(admin, "group_rating_events", otherGroupId, ["sequence", "player_id"]),
      standings: await readAll<StandingRow>(admin, "group_season_standings", otherGroupId, ["year", "quarter", "player_id"]),
      state: await readAll<object>(admin, "group_projections", otherGroupId, ["group_id"]),
    };
    const matches = await listAllGroupMatches(admin, group);
    expect(matches).toHaveLength(CONCURRENT_MATCHES);
    // The edits below must replay with a deleted player in the history.
    must(await member.client.rpc("delete_player_atomic", { p_player_id: matches[0].team1[0] }));
    // Pick among eligible matches, so the expected count below holds.
    const eligible = matches.filter((m) => m.finishedAt !== null && m.team1.length === 2 && m.team2.length === 2
      && m.sets.some((set) => set.team1Score + set.team2Score > 0));
    expect(eligible).toHaveLength(CONCURRENT_MATCHES - 1);
    const at = (i: number) => eligible[i];
    const live = matches.find((m) => m.finishedAt === null)!;
    const flip = (i: number) => at(i).sets.map((set) => ({ team1Score: set.team2Score, team2Score: set.team1Score }));
    const ok = async (request: PromiseLike<{ error: unknown }>) => {
      const { error } = await request;
      if (error) throw error;
    };

    // Every write is its own request, so its own transaction, all racing for the group's lock.
    await Promise.all([
      // Members score, correct and delete through the API, as the clients do.
      ...[3, 25, 60, 105].map((i) => ok(member.client.from("matches").update({ sets: flip(i) }).eq("id", at(i).id))),
      ok(member.client.from("matches").update({ team1: at(4).team2, team2: at(4).team1 }).eq("id", at(4).id)),
      ok(member.client.from("matches").delete().eq("id", at(70).id)),
      ok(member.client.from("matches").delete().eq("id", at(1).id)),
      ok(member.client.from("matches").update({ finished_at: new Date().toISOString() }).eq("id", live.id)),
      // Moves across quarters, both directions.
      ok(admin.from("matches").update({ date: at(100).date }).eq("id", at(2).id)),
      ok(admin.from("matches").update({ date: at(6).date }).eq("id", at(90).id)),
      // New recordings in the middle of the history.
      ok(admin.from("matches").insert([30, 80].map((i) => ({
        group_id: group, created_by: member.id, date: at(i).date, team1: at(i).team1, team2: at(i).team2,
        sets: [{ team1Score: 6, team2Score: 1 }], finished_at: "2026-12-31T00:00:00Z",
      })))),
    ]);

    // Two deleted, two inserted, the live one finished.
    expect(await reconcile(group)).toMatchObject({ inSync: true, eligibleMatches: CONCURRENT_MATCHES });
    expect({
      events: await readAll<RatingRow>(admin, "group_rating_events", otherGroupId, ["sequence", "player_id"]),
      standings: await readAll<StandingRow>(admin, "group_season_standings", otherGroupId, ["year", "quarter", "player_id"]),
      state: await readAll<object>(admin, "group_projections", otherGroupId, ["group_id"]),
    }).toEqual(otherBefore);

    // The replay keeps MAR-257's rule: the deleted player still counts in Elo and
    // earlier quarters, and is left out from the deletion quarter on.
    const deleted = must(await admin.from("players").select("id, deleted_at").eq("group_id", group)
      .not("deleted_at", "is", null)) as { id: string; deleted_at: string }[];
    expect(deleted).toHaveLength(1);
    const after = await listAllGroupMatches(admin, group);
    const tables = computeSeasons(after,
      { timeZone: TIMEZONE, deletedPlayers: new Map(deleted.map((d) => [d.id, d.deleted_at])) });
    expect(tables.length).toBeGreaterThanOrEqual(5);
    const standings = await readAll<StandingRow>(admin, "group_season_standings", group, ["year", "quarter", "player_id"]);
    expect(standings.map(pickStanding).sort(byKey)).toEqual(engineStandings(tables));
    expect(standings.some((s) => s.player_id === deleted[0].id)).toBe(true);
    const events = await readAll<RatingRow>(admin, "group_rating_events", group, ["sequence", "player_id"]);
    expect(events.length).toBe(computeGroupElo(group, after).events.length);
    expect(events.some((e) => e.player_id === deleted[0].id)).toBe(true);

    // And the clients read it straight away.
    await expectReadsMatchEngines(group, after, new Map(deleted.map((d) => [d.id, d.deleted_at])));
  }, 120_000);
});
