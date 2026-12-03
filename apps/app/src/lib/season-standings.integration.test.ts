import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getGroupSeasonStandings, getGroupSeasons, setGroupSeasonsEnabled } from "@padelaso/data/queries";
import { getNextPosition, getSeasonKey, seasonKeyOf as seasonKey } from "@padelaso/domain/seasons";
import { buildSeasonOptions, defaultSeasonId } from "@padelaso/domain/season-lifecycle";
import { seasonName } from "@padelaso/domain/season-copy";
import { writeSpanish } from "@/i18n/translator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * MAR-238 on the local stack: what the web Temporada tab reads. The season
 * selector lists every quarter of the group (newest first, retroactive ones
 * marked, empty past quarters not selectable), the standings are the stored
 * projection with shared ranks, they follow a match edit, they never mix
 * groups, and only admins switch seasons off (nothing is deleted).
 */

const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const API = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const TIMEZONE = "Europe/Madrid";

let admin: SupabaseClient;
let owner: { id: string; client: SupabaseClient };
let member: { id: string; client: SupabaseClient };
let stranger: { id: string; client: SupabaseClient };
let groupId: string;
let otherGroupId: string;
let emptyGroupId: string;
const players: Record<string, string> = {};
const createdUsers: string[] = [];

function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

async function createUser(name: string) {
  const email = `season-web-${name}-${run}@example.com`;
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

// The current quarter in Madrid and the one two quarters before it, so the
// quarter in between has no matches.
const now = new Date();
const currentKey = getSeasonKey(now, TIMEZONE);
const [currentYear, currentQuarter] = currentKey.split("-Q").map(Number);
const quarterStart = (year: number, quarter: number) => new Date(Date.UTC(year, (quarter - 1) * 3, 10, 18));
const back = (quarters: number) => {
  const index = currentYear * 4 + (currentQuarter - 1) - quarters;
  return quarterStart(Math.floor(index / 4), (index % 4) + 1);
};
const thisQuarter = (day: number) => {
  const date = quarterStart(currentYear, currentQuarter);
  date.setUTCDate(date.getUTCDate() + day - 10);
  // Never in the future: the current quarter may have just started.
  return new Date(Math.min(date.getTime(), now.getTime() - (10 - day) * 60_000)).toISOString();
};

function match(group: string, date: string, team1: string[], team2: string[], score: [number, number][]) {
  return {
    group_id: group, created_by: owner.id, date,
    team1: team1.map((name) => players[name]), team2: team2.map((name) => players[name]),
    sets: score.map(([team1Score, team2Score]) => ({ team1Score, team2Score })),
    finished_at: date,
  };
}

beforeAll(async () => {
  admin = createClient(API(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  owner = await createUser("owner");
  member = await createUser("member");
  stranger = await createUser("stranger");

  const seed = async (name: string) => {
    const group = must(await admin.from("groups")
      .insert({ name, emoji: "P", invite_code: `${name.slice(0, 2)}${run}`.slice(0, 8), created_by: owner.id, timezone: TIMEZONE })
      .select("id").single()) as { id: string };
    must(await admin.from("group_members").insert({ group_id: group.id, user_id: owner.id, role: "admin" }));
    return group.id;
  };
  groupId = await seed("Seasons web");
  otherGroupId = await seed("Other web");
  emptyGroupId = await seed("Empty web");
  must(await admin.from("group_members").insert({ group_id: groupId, user_id: member.id, role: "member" }));

  const rows = must(await admin.from("players").insert(["Ana", "Luis", "Marta", "Pablo", "Sara", "Teo"].map((name) => (
    { name: `${name} ${run}`, emoji: "P", group_id: groupId, created_by: owner.id }
  ))).select("id, name")) as { id: string; name: string }[];
  for (const row of rows) players[row.name.split(" ")[0]] = row.id;

  must(await admin.from("matches").insert([
    // Two quarters ago: Ana and Luis win once.
    match(groupId, back(2).toISOString(), ["Ana", "Luis"], ["Marta", "Pablo"], [[6, 3]]),
    // This quarter: Ana and Luis 6 pts (shared 1st), Marta and Pablo 4
    // (shared 3rd), Sara and Teo 2 (shared 5th).
    match(groupId, thisQuarter(1), ["Ana", "Luis"], ["Marta", "Sara"], [[6, 4]]),
    match(groupId, thisQuarter(2), ["Ana", "Luis"], ["Pablo", "Teo"], [[6, 4]]),
    match(groupId, thisQuarter(3), ["Marta", "Pablo"], ["Sara", "Teo"], [[6, 0]]),
  ]));
  // Another group playing the same quarter must never show here.
  const others = (must(await admin.from("players").insert(["W", "X", "Y", "Z"].map((name) => (
    { name: `${name} ${run}`, emoji: "P", group_id: otherGroupId, created_by: owner.id }
  ))).select("id")) as { id: string }[]).map((p) => p.id);
  must(await admin.from("matches").insert({
    group_id: otherGroupId, created_by: owner.id, date: thisQuarter(1), team1: others.slice(0, 2),
    team2: others.slice(2), sets: [{ team1Score: 6, team2Score: 1 }], finished_at: thisQuarter(1),
  }));
});

afterAll(async () => {
  if (!admin) return;
  await admin.from("groups").delete().in("id", [groupId, otherGroupId, emptyGroupId].filter(Boolean));
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe("season selector", () => {
  it("lists every quarter newest first and selects the current one", async () => {
    const seasons = await getGroupSeasons(member.client, groupId);
    const tables = await getGroupSeasonStandings(member.client, groupId);
    const options = buildSeasonOptions(seasons, tables);

    expect(options.map((option) => seasonKey(option.season))).toEqual(
      [...seasons.seasons].reverse().map((season) => seasonKey(season)),
    );
    expect(options).toHaveLength(3);
    const [current, empty, oldest] = options;
    expect(seasonKey(current.season)).toBe(currentKey);
    expect(current.season.status).toBe("active");
    expect(defaultSeasonId(options)).toBe(current.season.id);

    // The quarter in between has no matches: listed, not selectable.
    expect(empty.selectable).toBe(false);
    // The oldest was created after it ended: retroactive, selectable.
    expect(oldest.selectable).toBe(true);
    expect(oldest.season.backfilledAt).not.toBeNull();
    expect(oldest.season.status).not.toBe("active");
    // Quarter dates are local calendar days of a full quarter.
    expect(current.season.startsOn).toMatch(/^\d{4}-(01|04|07|10)-01$/);
    expect(writeSpanish(seasonName(current.season))).toBe(`Temporada T${currentQuarter} ${currentYear}`);
  });

  it("keeps the current quarter selectable before its first match", async () => {
    const seasons = await getGroupSeasons(owner.client, emptyGroupId);
    const options = buildSeasonOptions(seasons, await getGroupSeasonStandings(owner.client, emptyGroupId));
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ selectable: true, season: { status: "active" } });
  });
});

describe("season ranking", () => {
  const table = async (client: SupabaseClient) =>
    (await getGroupSeasonStandings(client, groupId)).find((t) => t.season === currentKey)!;

  it("ranks by points, wins and games, with shared ranks", async () => {
    const { standings, leaders } = await table(member.client);
    const byRank = (ids: string[], rank: number, points: number) => [...ids].sort().map((id) => [id, rank, points]);
    expect(standings.map((s) => [s.playerId, s.rank, s.points])).toEqual([
      ...byRank([players.Ana, players.Luis], 1, 6),
      ...byRank([players.Marta, players.Pablo], 3, 4),
      ...byRank([players.Sara, players.Teo], 5, 2),
    ]);
    expect([...leaders].sort()).toEqual([players.Ana, players.Luis].sort());
    expect(getNextPosition(standings, players.Ana)).toEqual({ kind: "tied", playerIds: [players.Luis], rank: 1 });
    expect(getNextPosition(standings, players.Sara)).toEqual({ kind: "tied", playerIds: [players.Teo], rank: 5 });
    expect(getNextPosition(standings, players.Marta)).toEqual({ kind: "tied", playerIds: [players.Pablo], rank: 3 });
  });

  it("follows a match edit on the next read", async () => {
    const [edited] = must(await admin.from("matches").select("id").eq("group_id", groupId)
      .contains("team2", [players.Sara, players.Teo])) as { id: string }[];
    must(await owner.client.from("matches").update({ sets: [{ team1Score: 0, team2Score: 6 }] })
      .eq("id", edited.id).select("id"));

    const { standings } = await table(member.client);
    // Sara and Teo now won it: 4 pts, shared 3rd, 2 behind the leaders.
    expect(standings.find((s) => s.playerId === players.Sara)).toMatchObject({ rank: 3, points: 4 });
    expect(standings.find((s) => s.playerId === players.Marta)).toMatchObject({ rank: 5, points: 2 });
    expect(getNextPosition(standings, players.Marta)).toEqual({ kind: "tied", playerIds: [players.Pablo], rank: 5 });
    const third = standings.filter((s) => s.rank === 3).map((s) => s.playerId);
    expect(third.sort()).toEqual([players.Sara, players.Teo].sort());
  });

  it("never mixes groups, and shows nothing to non-members", async () => {
    const other = (await getGroupSeasonStandings(owner.client, otherGroupId)).find((t) => t.season === currentKey)!;
    expect(other.standings).toHaveLength(4);
    expect(other.standings.some((s) => Object.values(players).includes(s.playerId))).toBe(false);
    const own = await table(owner.client);
    expect(own.standings).toHaveLength(6);
    expect(await getGroupSeasonStandings(stranger.client, groupId)).toEqual([]);
  });
});

describe("seasons setting", () => {
  it("only lets admins switch seasons off, and keeps the seasons when off", async () => {
    await expect(setGroupSeasonsEnabled(member.client, groupId, false)).rejects.toThrow();
    expect((await getGroupSeasons(member.client, groupId)).seasonsEnabled).toBe(true);

    const before = await getGroupSeasonStandings(member.client, groupId);
    await setGroupSeasonsEnabled(owner.client, groupId, false);
    const off = await getGroupSeasons(member.client, groupId);
    expect(off.seasonsEnabled).toBe(false);
    expect(off.seasons).toHaveLength(3);
    expect(await getGroupSeasonStandings(member.client, groupId)).toEqual(before);

    await setGroupSeasonsEnabled(owner.client, groupId, true);
    expect((await getGroupSeasons(member.client, groupId)).seasonsEnabled).toBe(true);
  });
});
