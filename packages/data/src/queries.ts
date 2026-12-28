import type { SupabaseClient } from '@supabase/supabase-js';
import * as z from 'zod';
import type { Locale } from '@padelaso/i18n';
import { ratingTable, roundRating, type GroupElo, type PlayerRating, type PlayerRatingState, type PreMatchRating, type RatingEvent } from '@padelaso/domain/elo';
import { seasonChallengeGoal, type SeasonChallenge } from '@padelaso/domain/season-challenge';
import { seasonKeyOf, standingsTable, type SeasonStandingsTable, type SeasonTally } from '@padelaso/domain/seasons';
import { compareSeasonAwards, SEASON_AWARD_TYPES, type SeasonAward, type SeasonAwardType } from '@padelaso/domain/season-awards';
import { mapGroup, mapMatch, mapMatchEvent, mapMatchVote } from './mappers';
import { MATCH_EVENTS_GROUP_SELECT, MATCH_VOTES_GROUP_SELECT } from './selects';
import { groupSeasonsSchema, localePreferenceSchema, scoreSchema, type LocalePreference, type NotificationKind } from './contracts';
import type { GroupSeasons } from '@padelaso/domain/season-lifecycle';
import { normalizeInviteCode, normalizePlayerInviteToken, type MatchInviteLink } from '@padelaso/domain/invites';
import { cleanPlayerName, playerNameProblem, playerWithName, type TypedPlayer } from '@padelaso/domain/players';
import { PLAYED_EARLY_MS, RECORDED_EARLIER_MS, RESULT_WINDOW_DAYS, scheduledMatchState, withoutRecorded, type ScheduledMatchState } from '@padelaso/domain/scheduled-matches';
import type { Group, MatchVote, ScheduledMatch, VoteType } from '@padelaso/domain/types';
import { WRAPPED_SNAPSHOT_VERSION, type WrappedSnapshot } from '@padelaso/domain/wrapped';

/**
 * Every match of a group, newest recorded first. The caller supplies an
 * authenticated client; RLS remains authoritative.
 */
export async function listMatches(client: SupabaseClient, groupId: string) {
  return readAllMatches((from, to) => client.from('matches').select('*', { count: 'exact' })
    .eq('group_id', groupId).order('created_at', { ascending: false })
    .order('id', { ascending: false }).range(from, to));
}

type Page = PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown; count: number | null }>;

/**
 * Pages a stably ordered query until PostgREST's exact count is reached, so
 * the API's max_rows cap can never silently truncate a group's rows. With
 * `key`, a row already read is skipped: a row inserted ahead of the offset
 * between two pages shifts the next page down by one.
 */
async function readAll<T>(page: (from: number, to: number) => Page, map: (row: Record<string, unknown>) => T,
  key?: (row: Record<string, unknown>) => unknown) {
  const rows: T[] = [];
  const seen = new Set<unknown>();
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const { data, error, count } = await page(offset, offset + 999);
    if (error) throw error;
    total = count ?? 0;
    if (!data?.length) break;
    offset += data.length;
    for (const row of data) {
      if (key) {
        if (seen.has(key(row))) continue;
        seen.add(key(row));
      }
      rows.push(map(row));
    }
  }
  return rows;
}

const readAllMatches = (page: (from: number, to: number) => Page) => readAll(page, mapMatch, (row) => row.id);

/** Every match event of a group (oldest first), past the API's max_rows cap (MAR-248). */
export function listGroupMatchEvents(client: SupabaseClient, groupId: string) {
  return readAll((from, to) => client.from('match_events').select(MATCH_EVENTS_GROUP_SELECT, { count: 'exact' })
    .eq('matches.group_id', groupId).order('created_at').order('id').range(from, to), mapMatchEvent, (row) => row.id);
}

/** Every MVP and award vote of a group (oldest first), past the API's max_rows cap (MAR-248). */
export function listGroupMatchVotes(client: SupabaseClient, groupId: string) {
  return readAll((from, to) => client.from('match_votes').select(MATCH_VOTES_GROUP_SELECT, { count: 'exact' })
    .eq('matches.group_id', groupId).order('created_at').order('id').range(from, to), mapMatchVote, (row) => row.id);
}

/** Every match a player played, newest recorded first, past the API's max_rows cap (MAR-488). */
export function listPlayerMatches(client: SupabaseClient, playerId: string) {
  const id = uuid.parse(playerId);
  return readAllMatches((from, to) => client.from('matches').select('*', { count: 'exact' })
    .or(`team1.cs.{${id}},team2.cs.{${id}}`).order('created_at', { ascending: false })
    .order('id', { ascending: false }).range(from, to));
}

/** Every match event of a player (oldest first), past the API's max_rows cap (MAR-488). */
export function listPlayerMatchEvents(client: SupabaseClient, playerId: string) {
  return readAll((from, to) => client.from('match_events').select('*', { count: 'exact' })
    .eq('player_id', uuid.parse(playerId)).order('created_at').order('id').range(from, to), mapMatchEvent, (row) => row.id);
}

/** Legacy RPC: NOT idempotent. Never automatically retry after an unknown outcome. */
export async function incrementMatchScore(client: SupabaseClient, matchId: string,
  team: 1 | 2, delta: number, newSet = false) {
  z.string().min(1).parse(matchId);
  z.union([z.literal(1), z.literal(2)]).parse(team);
  z.number().int().safe().parse(delta);
  const { data, error } = await client.rpc('increment_match_score', {
    p_match_id: matchId, p_team: team, p_delta: delta, p_new_set: newSet,
  });
  if (error) throw error;
  return scoreSchema.parse(data);
}

/** Display fields only: invite codes and account IDs never leave these reads. */
export interface GroupSummary {
  id: string;
  name: string;
  emoji: string;
}

export interface PlayerSummary {
  id: string;
  name: string;
  emoji: string;
  userId: string | null;
}

const uuid = z.uuid();

/** Whether `value` is an ID these queries accept (the same check they run). */
export const isUuid = (value: string) => uuid.safeParse(value).success;
const MATCH_ORDER = [
  ['date', { ascending: false }],
  ['created_at', { ascending: false }],
  ['id', { ascending: false }],
] as const;

/** RLS limits this to groups the caller belongs to. */
export async function listMemberGroups(client: SupabaseClient): Promise<GroupSummary[]> {
  const { data, error } = await client.from('groups').select('id,name,emoji')
    .order('name').order('id');
  if (error) throw error;
  return (data ?? []) as GroupSummary[];
}

/**
 * The caller's groups that nobody else belongs to (MAR-409): deleting the
 * account deletes them, with their matches. RLS shows members only their
 * groups' memberships.
 */
export async function listGroupsOnlyMine(client: SupabaseClient, userId: string): Promise<GroupSummary[]> {
  const { data, error } = await client.from('groups').select('id,name,emoji,group_members(user_id)')
    .order('name').order('id');
  if (error) throw error;
  const me = uuid.parse(userId);
  return (data ?? [])
    .filter((row) => {
      const members = (row.group_members ?? []) as { user_id: string }[];
      return members.length > 0 && members.every((member) => member.user_id === me);
    })
    .map((row) => ({ id: row.id as string, name: row.name as string, emoji: row.emoji as string }));
}

/** Null when the group does not exist or the caller is not a member (indistinguishable by design). */
export async function getMemberGroup(client: SupabaseClient, groupId: string): Promise<GroupSummary | null> {
  const { data, error } = await client.from('groups').select('id,name,emoji')
    .eq('id', uuid.parse(groupId)).maybeSingle();
  if (error) throw error;
  return (data as GroupSummary | null) ?? null;
}

/**
 * A group the caller belongs to, with its season settings read from the group
 * row itself: unlike getGroupSeasons it never runs the season rollover, so it
 * works when that fails. Null for a group that doesn't exist or isn't theirs.
 */
export async function getMemberGroupSettings(
  client: SupabaseClient,
  groupId: string,
): Promise<(GroupSummary & { timezone: string; seasonsEnabled: boolean }) | null> {
  const { data, error } = await client.from('groups').select('id,name,emoji,timezone,seasons_enabled')
    .eq('id', uuid.parse(groupId)).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id as string,
    name: data.name as string,
    emoji: data.emoji as string,
    timezone: data.timezone as string,
    seasonsEnabled: data.seasons_enabled !== false,
  };
}

/** A group's player; who created it decides, with its linked account, who may edit it. */
export interface GroupPlayer extends PlayerSummary {
  createdBy: string | null;
}

const PLAYER_COLUMNS = 'id,name,emoji,user_id,created_by';

const groupPlayer = (row: Record<string, unknown>): GroupPlayer => ({
  id: row.id as string,
  name: row.name as string,
  emoji: row.emoji as string,
  userId: (row.user_id as string | null) ?? null,
  createdBy: (row.created_by as string | null) ?? null,
});

/** A group's players, by name, with who created each one. Empty for a group the caller doesn't belong to. */
export async function listGroupPlayers(client: SupabaseClient, groupId: string): Promise<GroupPlayer[]> {
  const { data, error } = await client.from('players').select(PLAYER_COLUMNS)
    .eq('group_id', uuid.parse(groupId)).order('name').order('id');
  if (error) throw error;
  return (data ?? []).map(groupPlayer);
}

/**
 * Adds a player to the group, created by the caller and linked to no account.
 * A caller who doesn't belong to the group gets an isGroupPermissionError; a
 * name another player in the group has, an isDuplicatePlayerNameError.
 */
export async function createGroupPlayer(client: SupabaseClient,
  { groupId, userId, name, emoji }: { groupId: string; userId: string; name: string; emoji: string },
): Promise<GroupPlayer> {
  const { data, error } = await client.from('players')
    .insert({ name, emoji, created_by: uuid.parse(userId), group_id: uuid.parse(groupId) })
    .select(PLAYER_COLUMNS).single();
  if (error) throw error;
  return groupPlayer(data);
}

/**
 * Saves the players typed into the match form, all or none, just before their
 * match (MAR-547). Returns the saved ID for each player ID the form used: a
 * name someone else added meanwhile is that player. Safe to repeat, so when the
 * match then fails, saving it again reuses the players instead of adding them twice.
 */
export async function saveTypedPlayers(client: SupabaseClient,
  { groupId, userId, typed }: { groupId: string; userId: string; typed: readonly TypedPlayer[] },
): Promise<(playerId: string) => string> {
  if (!typed.length) return (playerId) => playerId;
  const current = await listGroupPlayers(client, groupId);
  const savedIds = new Map(typed.map((player) => [player.id,
    (current.find(({ id }) => id === player.id) ?? playerWithName(player.name, current))?.id]));
  const missing = typed.filter((player) => !savedIds.get(player.id));
  if (missing.length) {
    const { error } = await client.from('players').insert(missing.map(({ id, name, emoji }) => (
      { id: uuid.parse(id), name, emoji, created_by: uuid.parse(userId), group_id: uuid.parse(groupId) })));
    if (error) throw error;
  }
  return (playerId) => savedIds.get(playerId) ?? playerId;
}

/**
 * Renames a player or changes its avatar. The database lets its creator, the
 * account linked to it, or any member while no account is linked; anyone else
 * (or a player deleted meanwhile) gets an isGroupPermissionError. A name
 * another player in the group has gets an isDuplicatePlayerNameError.
 */
export async function updateGroupPlayer(client: SupabaseClient, playerId: string,
  details: { name?: string; emoji?: string }): Promise<GroupPlayer> {
  const { data, error } = await client.from('players').update(details)
    .eq('id', uuid.parse(playerId)).select(PLAYER_COLUMNS);
  if (error) throw error;
  // RLS skips the row instead of failing.
  if (!data?.length) throw refused('You can\'t edit this player');
  return groupPlayer(data[0]);
}

/** Why a player wasn't saved; each is a message in the `players` catalog. */
export type PlayerSaveFailure = 'nameRequired' | 'nameTooLong' | 'duplicateName' | 'createFailed' | 'saveFailed'
  | 'notMember' | 'notAllowed';

const NAME_FAILURES = { required: 'nameRequired', tooLong: 'nameTooLong', duplicate: 'duplicateName' } as const;
/** A save the database refused (not a member, not allowed to edit this player), or any other failure. */
const CREATE_FAILURES = { refused: 'notMember', other: 'createFailed' } as const;
const EDIT_FAILURES = { refused: 'notAllowed', other: 'saveFailed' } as const;

/**
 * Adds a player to the group, or renames `player` and changes its avatar, with
 * the name rules the web and the phone share (MAR-415). Returns null once
 * saved, or why it wasn't; it never throws.
 */
export async function saveGroupPlayer(client: SupabaseClient,
  { groupId, userId, player, name, emoji }: {
    groupId: string; userId: string; player?: Pick<GroupPlayer, 'id' | 'name' | 'emoji'>; name: string; emoji: string;
  }): Promise<PlayerSaveFailure | null> {
  const cleanName = cleanPlayerName(name);
  // An old name with extra spaces isn't a change, so an avatar edit leaves it alone.
  const nameChanged = !player || cleanName !== cleanPlayerName(player.name);
  // Empty or too long before any request; duplicates against the latest players below.
  const problem = nameChanged ? playerNameProblem(name, [], player?.id) : null;
  if (problem) return NAME_FAILURES[problem];
  const failures = player ? EDIT_FAILURES : CREATE_FAILURES;
  try {
    if (nameChanged) {
      // Checked against the players as they are now, not as they were when the
      // form opened; the database still refuses a name saved meanwhile.
      const latest = playerNameProblem(name, await listGroupPlayers(client, groupId), player?.id);
      if (latest) return NAME_FAILURES[latest];
    }
    if (player) {
      // Only what changed, so a new avatar doesn't undo a rename someone saved meanwhile.
      const changes = { ...(nameChanged ? { name: cleanName } : {}), ...(emoji !== player.emoji ? { emoji } : {}) };
      if (Object.keys(changes).length) await updateGroupPlayer(client, player.id, changes);
    } else await createGroupPlayer(client, { groupId, userId, name: cleanName, emoji });
    return null;
  } catch (cause) {
    return isDuplicatePlayerNameError(cause) ? 'duplicateName'
      : isGroupPermissionError(cause) ? failures.refused : failures.other;
  }
}

function groupMatches(client: SupabaseClient, groupId: string, playerId: string | undefined,
  count?: 'exact') {
  let query = client.from('matches').select('*', count ? { count } : undefined)
    .eq('group_id', uuid.parse(groupId));
  if (playerId) {
    const id = uuid.parse(playerId);
    query = query.or(`team1.cs.{${id}},team2.cs.{${id}}`);
  }
  for (const [column, options] of MATCH_ORDER) query = query.order(column, options);
  return query;
}

/** One page of a group's matches, newest first, optionally only those a player played. */
export async function listGroupMatchesPage(client: SupabaseClient, groupId: string,
  { playerId, limit, offset }: { playerId?: string; limit: number; offset: number }) {
  // Fetch one extra row to learn whether another page exists without counting.
  const { data, error } = await groupMatches(client, groupId, playerId)
    .range(offset, offset + limit);
  if (error) throw error;
  const rows = data ?? [];
  return { matches: rows.slice(0, limit).map(mapMatch), hasMore: rows.length > limit };
}

/** Every match of a group (or of one player in it), newest played first. */
export async function listAllGroupMatches(client: SupabaseClient, groupId: string,
  { playerId }: { playerId?: string } = {}) {
  return readAllMatches((from, to) => groupMatches(client, groupId, playerId, 'exact').range(from, to));
}

const ratingEventRow = z.object({
  match_id: z.string(), player_id: z.string(), sequence: z.number().int(),
  team: z.union([z.literal(1), z.literal(2)]), result: z.enum(['win', 'draw', 'loss']),
  actual: z.coerce.number().pipe(z.union([z.literal(1), z.literal(0.5), z.literal(0)])),
  played_at: z.string(), team_rating: z.number(), opponent_rating: z.number(), expected: z.number(),
  k: z.number().int(), provisional: z.boolean(), match_number: z.number().int(),
  rating_before: z.number(), rating_after: z.number(),
});

/**
 * ISO with milliseconds, like the replay engine: Postgres sends microseconds,
 * which not every runtime parses (Hermes), and the engine drops them.
 */
const toMillisecondIso = (value: string) => new Date(value.replace(/(\.\d{3})\d+/, '$1')).toISOString();

/**
 * The group's current Elo ratings and full rating history (MAR-235), read from
 * the stored projection the database keeps current on every match change
 * (MAR-253, MAR-254), so no client replays the history. Numbers equal
 * computeGroupElo on the group's matches; within a match, players are listed
 * team 1 then team 2, each by player id. One request reads the whole history
 * from one snapshot, so a write during the read can't mix two replays
 * (MAR-262). RLS limits it to members' groups.
 */
export async function getGroupElo(client: SupabaseClient, groupId: string): Promise<GroupElo> {
  const id = uuid.parse(groupId);
  const { data, error } = await client.rpc('get_group_rating_events', { p_group_id: id });
  if (error) throw error;
  const rows = z.array(ratingEventRow).parse(data);
  return toGroupElo(id, rows);
}

const latestRatingRow = z.object({
  player_id: z.string(), rating: z.number(), matches: z.number().int(), last_match_id: z.string(),
});

/**
 * The group's rating table as it stood before `before` (ISO), like
 * ratingsBefore(getGroupElo(…).events, before), from one row per player
 * instead of the whole history (MAR-266), plus the unrounded rating the
 * match's Elo changes start from (MAR-555). Members only (RLS).
 */
export async function getGroupRatingsBefore(client: SupabaseClient, groupId: string,
  before: string): Promise<PreMatchRating[]> {
  const { data, error } = await client.rpc('get_group_ratings_before', {
    p_group_id: uuid.parse(groupId), p_before: before,
  });
  if (error) throw error;
  const players = new Map(z.array(latestRatingRow).parse(data).map((row) => [row.player_id,
    { rating: row.rating, matches: row.matches, lastMatchId: row.last_match_id }]));
  return ratingTable(players).map((row) => ({ ...row, exactRating: players.get(row.playerId)!.rating }));
}

/** Rating event rows, in getGroupElo's order, as the group's Elo. */
function toGroupElo(groupId: string, rows: z.infer<typeof ratingEventRow>[]): GroupElo {
  const players = new Map<string, PlayerRatingState>();
  const events = rows.map((row): RatingEvent => {
    players.set(row.player_id, { rating: row.rating_after, matches: row.match_number, lastMatchId: row.match_id });
    return {
      matchId: row.match_id,
      playerId: row.player_id,
      playedAt: toMillisecondIso(row.played_at),
      sequence: row.sequence,
      team: row.team,
      result: row.result,
      actual: row.actual,
      teamRating: roundRating(row.team_rating),
      opponentRating: roundRating(row.opponent_rating),
      expected: roundRating(row.expected, 4),
      k: row.k,
      provisional: row.provisional,
      matchNumber: row.match_number,
      ratingBefore: roundRating(row.rating_before),
      ratingAfter: roundRating(row.rating_after),
      delta: roundRating(row.rating_after - row.rating_before),
    };
  });
  return { groupId, ratings: ratingTable(players), events };
}

const seasonStandingRow = z.object({
  year: z.number().int(), quarter: z.number().int().min(1).max(4), player_id: z.string(),
  rank: z.number().int().min(1), matches: z.number().int().min(1), wins: z.number().int(),
  draws: z.number().int(), losses: z.number().int(), points: z.number().int(),
  games_for: z.number().int(), games_against: z.number().int(),
});

/**
 * Every quarter's season table with at least one standing, oldest first,
 * read from the stored projection (MAR-253, MAR-254). Standings and leaders
 * equal computeSeasons on the group's matches; the per-match timeline is not
 * stored. One request reads every quarter from one snapshot (MAR-262).
 * Members only (RLS); check getGroupSeasons' seasonsEnabled to show it.
 */
export async function getGroupSeasonStandings(client: SupabaseClient,
  groupId: string): Promise<SeasonStandingsTable[]> {
  const { data, error } = await client.rpc('get_group_season_standings', { p_group_id: uuid.parse(groupId) });
  if (error) throw error;
  const rows = z.array(seasonStandingRow).parse(data);

  return toSeasonStandings(rows);
}

/** Standing rows, in getGroupSeasonStandings' order, as one table per quarter. */
function toSeasonStandings(rows: z.infer<typeof seasonStandingRow>[]): SeasonStandingsTable[] {
  const seasons = new Map<string, { tally: SeasonTally; rank: number }[]>();
  for (const row of rows) {
    const season = `${row.year}-Q${row.quarter}`;
    let ranked = seasons.get(season);
    if (!ranked) seasons.set(season, (ranked = []));
    ranked.push({ rank: row.rank, tally: {
      playerId: row.player_id, matches: row.matches, wins: row.wins, draws: row.draws,
      losses: row.losses, points: row.points, gamesFor: row.games_for, gamesAgainst: row.games_against,
    } });
  }
  return [...seasons].map(([season, ranked]) => standingsTable(season, ranked));
}

/**
 * An older app can read an award added after its release (MAR-784). The
 * schemas take any award name, and this leaves out the ones it can't show.
 */
const isKnownAward = ({ award }: { award: string }) => SEASON_AWARD_TYPES.includes(award as SeasonAwardType);

const seasonAwardRow = z.object({
  year: z.number().int(), quarter: z.number().int().min(1).max(4), award: z.string(),
  player_id: z.string(), week_start: z.string().nullable(), evidence: z.record(z.string(), z.unknown()),
  granted_at: z.string(),
});
const SEASON_AWARD_COLUMNS = Object.keys(seasonAwardRow.shape).join(',');

/** A stored award and when its holder first got it (ISO, milliseconds). */
export type StoredSeasonAward = SeasonAward & { grantedAt: string };

/**
 * Every quarter's awards, oldest first, read from the stored projection the
 * database keeps current on every match change (MAR-239). The awards equal
 * computeSeasonAwards on the group's matches and Elo; within a quarter they
 * are in compareSeasonAwards order. A quarter shows as "retroactive" when its
 * awards were granted after it ended. Members only (RLS); check
 * getGroupSeasons' seasonsEnabled to show them.
 */
export async function getGroupSeasonAwards(client: SupabaseClient,
  groupId: string): Promise<SeasonAwards> {
  const rows = await readAll((from, to) => client.from('group_season_awards')
    .select(SEASON_AWARD_COLUMNS, { count: 'exact' }).eq('group_id', uuid.parse(groupId))
    .order('year').order('quarter').order('award').order('player_id').order('week_start').range(from, to)
    .overrideTypes<Record<string, unknown>[], { merge: false }>(), (row) => seasonAwardRow.parse(row));

  return toSeasonAwards(rows);
}

type SeasonAwards = { season: string; awards: StoredSeasonAward[] }[];

/** Award rows as each quarter's awards, oldest quarter first, in compareSeasonAwards order. */
function toSeasonAwards(rows: z.infer<typeof seasonAwardRow>[]): SeasonAwards {
  const seasons = new Map<string, StoredSeasonAward[]>();
  for (const row of rows.filter(isKnownAward)) {
    const season = seasonKeyOf(row);
    let awards = seasons.get(season);
    if (!awards) seasons.set(season, (awards = []));
    // The database writes the evidence for its award (season-awards.ts keys).
    awards.push({ award: row.award, playerId: row.player_id, weekStart: row.week_start,
      evidence: row.evidence, grantedAt: toMillisecondIso(row.granted_at) } as StoredSeasonAward);
  }
  return [...seasons].map(([season, awards]) => ({ season, awards: awards.sort(compareSeasonAwards) }));
}

const seasonSnapshotRow = z.object({
  year: z.number().int(), quarter: z.number().int().min(1).max(4), version: z.number().int().min(1),
  kind: z.enum(['closure', 'retroactive', 'correction']), correction_id: z.string().nullable(),
  rule_version: z.number().int(), taken_at: z.string(),
  standings: z.array(z.object({
    playerId: z.string(), rank: z.number().int().min(1), matches: z.number().int().min(1),
    wins: z.number().int(), draws: z.number().int(), losses: z.number().int(), points: z.number().int(),
    gamesFor: z.number().int(), gamesAgainst: z.number().int(),
  })),
  awards: z.array(z.object({
    award: z.string(), playerId: z.string(), weekStart: z.string().nullable(),
    evidence: z.record(z.string(), z.unknown()), grantedAt: z.string(),
  })),
});
const SEASON_SNAPSHOT_COLUMNS = Object.keys(seasonSnapshotRow.shape).join(',');

/**
 * A closed season as it was snapshotted (MAR-240). Version 1 is the closure:
 * `closure` on time, `retroactive` for a backfilled season or one that closed
 * while seasons were disabled. Each later version (`correction`) follows the
 * correction record `correctionId` (group_season_corrections) and holds the
 * corrected result; earlier versions never change.
 */
export type SeasonSnapshot = {
  season: string;
  version: number;
  kind: 'closure' | 'retroactive' | 'correction';
  correctionId: string | null;
  ruleVersion: number;
  takenAt: string;
  standings: SeasonStandingsTable;
  /** Champion award holders, by player id; empty when nobody met the minimum. */
  champions: string[];
  /** Podium award holders by rank, then player id (ties share a rank). */
  podium: { playerId: string; rank: number; points: number }[];
  awards: StoredSeasonAward[];
};

/**
 * Every snapshot of the group's closed seasons, oldest season first, versions
 * in order: the latest version of a season is its current result. A closed
 * season without one belongs to a group with seasons disabled, or has not
 * been read since it closed (getGroupSeasons closes what is due). Members
 * only (RLS); check getGroupSeasons' seasonsEnabled to show them.
 */
export async function getGroupSeasonSnapshots(client: SupabaseClient, groupId: string): Promise<SeasonSnapshot[]> {
  const rows = await readAll((from, to) => client.from('group_season_snapshots')
    .select(SEASON_SNAPSHOT_COLUMNS, { count: 'exact' }).eq('group_id', uuid.parse(groupId))
    .order('year').order('quarter').order('version').range(from, to)
    .overrideTypes<Record<string, unknown>[], { merge: false }>(), (row) => seasonSnapshotRow.parse(row));

  return rows.map((row) => {
    const season = seasonKeyOf(row);
    const holders = (award: SeasonAward['award']) => row.awards.filter((a) => a.award === award)
      .map((a) => ({ playerId: a.playerId, rank: Number(a.evidence.rank), points: Number(a.evidence.points) }))
      .sort((a, b) => a.rank - b.rank || (a.playerId < b.playerId ? -1 : 1));
    return {
      season,
      version: row.version,
      kind: row.kind,
      correctionId: row.correction_id,
      ruleVersion: row.rule_version,
      takenAt: toMillisecondIso(row.taken_at),
      // Stored by rank, then player id, as standingsTable expects.
      standings: standingsTable(season, row.standings.map(({ rank, ...tally }) => ({ rank, tally }))),
      champions: holders('champion').map((h) => h.playerId),
      podium: holders('podium'),
      awards: row.awards.filter(isKnownAward).map((award) => ({ ...award, grantedAt: toMillisecondIso(award.grantedAt) }) as StoredSeasonAward)
        .sort(compareSeasonAwards),
    };
  });
}

// ---------- Recording a match ----------

/** The create_match request. IDs only: callers resolve names first. */
export interface CreateMatchRequest {
  groupId: string;
  team1: string[];
  team2: string[];
  sets: { team1Score: number; team2Score: number }[];
  /** ISO 8601 with a UTC offset. Omit for "now". */
  date?: string;
  courtNumber?: number;
  events?: { playerId: string; type: string }[];
  /** Optional per-user retry key; see the create_match migration. */
  idempotencyKey?: string;
}

const savedMatch = z.object({
  status: z.enum(['created', 'replayed', 'duplicate']),
  match: z.object({
    id: uuid, groupId: uuid, date: z.iso.datetime(), createdAt: z.iso.datetime(),
    courtNumber: z.number().int().nullable(),
    team1: z.array(z.string()), team2: z.array(z.string()), sets: scoreSchema,
  }),
  events: z.array(z.object({ id: uuid, playerId: uuid, type: z.string() })),
});

const rejectedMatch = z.object({
  status: z.literal('rejected'),
  code: z.enum([
    'AUTH_REQUIRED', 'INVALID_REQUEST', 'GROUP_NOT_FOUND', 'INVALID_TEAMS', 'PLAYER_NOT_IN_GROUP',
    'INVALID_SETS', 'INVALID_DATE', 'INVALID_EVENTS', 'IDEMPOTENCY_KEY_REUSED', 'BUSY',
  ]),
  message: z.string(),
  playerIds: z.array(z.string()).optional(),
});

export const createMatchResultSchema = z.union([savedMatch, rejectedMatch]);
export type CreateMatchResult = z.infer<typeof createMatchResultSchema>;

/**
 * Records a finished match and its events atomically as the client's user.
 * Safe to retry: the same idempotency key, or an identical match moments later,
 * returns the saved match instead of creating another.
 */
export async function createMatchRecord(client: SupabaseClient, request: CreateMatchRequest): Promise<CreateMatchResult> {
  const { data, error } = await client.rpc('create_match', { p_request: request });
  if (error) throw error;
  return createMatchResultSchema.parse(data);
}

// ---------- Reading one match for edits ----------

const matchDetail = savedMatch.extend({
  status: z.literal('found'),
  /** Changes with every change to the match or its events, whoever makes it. */
  version: z.number().int().nonnegative(),
});

const missingMatch = z.object({
  status: z.literal('rejected'),
  code: z.enum(['AUTH_REQUIRED', 'MATCH_NOT_FOUND']),
  message: z.string(),
});

export const matchDetailResultSchema = z.union([matchDetail, missingMatch]);
export type MatchDetailResult = z.infer<typeof matchDetailResultSchema>;

/**
 * One match of a group with its events' IDs and its version, as the caller.
 * MATCH_NOT_FOUND covers missing matches, other groups' matches and groups the
 * caller isn't in alike.
 */
export async function getMatchDetail(client: SupabaseClient, groupId: string,
  matchId: string): Promise<MatchDetailResult> {
  const { data, error } = await client.rpc('get_match_detail', {
    p_group_id: uuid.parse(groupId), p_match_id: uuid.parse(matchId),
  });
  if (error) throw error;
  return matchDetailResultSchema.parse(data);
}

// ---------- Event and vote facts for group stats ----------

const groupEventStats = z.object({
  status: z.literal('found'),
  events: z.array(z.object({ matchId: z.string(), playerId: uuid, type: z.string() })),
  /** Never who voted. vote_type has no check constraint, so any text may come back. */
  votes: z.array(z.object({ matchId: z.string(), voteType: z.string(), votedForPlayerId: uuid })),
});

const missingGroup = z.object({
  status: z.literal('rejected'),
  code: z.enum(['AUTH_REQUIRED', 'GROUP_NOT_FOUND']),
  message: z.string(),
});

export const groupEventStatsResultSchema = z.union([groupEventStats, missingGroup]);
export type GroupEventStatsResult = z.infer<typeof groupEventStatsResultSchema>;

/**
 * Every event and vote of a group, as the caller, with only the fields event
 * and MVP stats need. GROUP_NOT_FOUND covers missing groups and groups the
 * caller isn't in alike.
 */
export async function getGroupEventStats(client: SupabaseClient, groupId: string): Promise<GroupEventStatsResult> {
  const { data, error } = await client.rpc('get_group_event_stats', { p_group_id: uuid.parse(groupId) });
  if (error) throw error;
  return groupEventStatsResultSchema.parse(data);
}

// ---------- Seasons, Elo and awards in one read (MAR-245) ----------

const groupCompetitionRows = z.object({
  status: z.literal('found'),
  seasons: groupSeasonsSchema,
  ratingEvents: z.array(ratingEventRow),
  standings: z.array(seasonStandingRow),
  awards: z.array(seasonAwardRow),
});

/** The group's seasons, Elo, season standings and awards, as the apps read them separately. */
export interface GroupCompetition {
  seasons: GroupSeasons;
  elo: GroupElo;
  standings: SeasonStandingsTable[];
  awards: SeasonAwards;
}

export type GroupCompetitionResult = ({ status: 'found' } & GroupCompetition) | z.infer<typeof missingGroup>;

/**
 * What getGroupSeasons, getGroupElo, getGroupSeasonStandings and
 * getGroupSeasonAwards return, in one call through public.get_group_competition,
 * which checks membership itself: OAuth client tokens (MCP) can't read the
 * projection tables directly. GROUP_NOT_FOUND covers missing groups and groups
 * the caller isn't in alike. Like getGroupSeasons, it closes any season that
 * is due first.
 */
export async function getGroupCompetition(client: SupabaseClient, groupId: string): Promise<GroupCompetitionResult> {
  const id = uuid.parse(groupId);
  const { data, error } = await client.rpc('get_group_competition', { p_group_id: id });
  if (error) throw error;
  const result = z.union([groupCompetitionRows, missingGroup]).parse(data);
  if (result.status === 'rejected') return result;
  return {
    status: 'found',
    seasons: result.seasons,
    elo: toGroupElo(id, result.ratingEvents),
    standings: toSeasonStandings(result.standings),
    awards: toSeasonAwards(result.awards),
  };
}

// ---------- Adding events to a match ----------

/** The add_match_events request. IDs only: callers resolve names first. */
export interface AddMatchEventsRequest {
  groupId: string;
  matchId: string;
  events: { playerId: string; type: string }[];
  /** Required per-user retry key; see the add_match_events migration. */
  idempotencyKey: string;
}

const addedEvents = matchDetail.extend({
  status: z.enum(['added', 'replayed']),
  /** The events this request added, in order. */
  addedEventIds: z.array(uuid),
});

const rejectedEvents = z.object({
  status: z.literal('rejected'),
  code: z.enum([
    'AUTH_REQUIRED', 'INVALID_REQUEST', 'MATCH_NOT_FOUND', 'INVALID_EVENTS', 'TOO_MANY_EVENTS',
    'IDEMPOTENCY_KEY_REUSED', 'BUSY',
  ]),
  message: z.string(),
  playerIds: z.array(z.string()).optional(),
});

export const addMatchEventsResultSchema = z.union([addedEvents, rejectedEvents]);
export type AddMatchEventsResult = z.infer<typeof addMatchEventsResultSchema>;

/**
 * Appends events to an existing match atomically as the client's user, and
 * returns the match as get_match_detail does. Safe to retry with the same
 * idempotency key: the retry replays the saved result instead of adding again.
 */
export async function addMatchEvents(client: SupabaseClient,
  request: AddMatchEventsRequest): Promise<AddMatchEventsResult> {
  const { data, error } = await client.rpc('add_match_events', { p_request: request });
  if (error) throw error;
  return addMatchEventsResultSchema.parse(data);
}

// ---------- Removing one event from a match ----------

/** The remove_match_event request. IDs and the version come from get_match_detail. */
export interface RemoveMatchEventRequest {
  groupId: string;
  matchId: string;
  eventId: string;
  /** The version the caller read; a stale one is refused. */
  expectedVersion: number;
}

const removedEvent = matchDetail.extend({
  status: z.enum(['removed', 'already_removed']),
  /** The event this request removed, or an earlier identical request did. */
  removedEvent: z.object({ id: uuid, playerId: uuid, type: z.string() }),
});

const rejectedRemoval = z.object({
  status: z.literal('rejected'),
  code: z.enum([
    'AUTH_REQUIRED', 'INVALID_REQUEST', 'MATCH_NOT_FOUND', 'EVENT_NOT_FOUND', 'STALE_VERSION', 'BUSY',
  ]),
  message: z.string(),
});

export const removeMatchEventResultSchema = z.union([removedEvent, rejectedRemoval]);
export type RemoveMatchEventResult = z.infer<typeof removeMatchEventResultSchema>;

/**
 * Removes exactly one event of a match as the client's user, when the match is
 * still at the expected version, and returns the match as get_match_detail
 * does. Safe to retry: once removed, the same request reports already_removed.
 */
export async function removeMatchEvent(client: SupabaseClient,
  request: RemoveMatchEventRequest): Promise<RemoveMatchEventResult> {
  const { data, error } = await client.rpc('remove_match_event', { p_request: request });
  if (error) throw error;
  return removeMatchEventResultSchema.parse(data);
}

// ---------- Correcting a match ----------

/**
 * The update_match request: a partial patch. Fields left out stay as they are;
 * events are never touched. Teams change together.
 */
export interface UpdateMatchRequest {
  groupId: string;
  matchId: string;
  /** The version get_match_detail returned; a stale one is refused. */
  expectedVersion: number;
  patch: {
    team1?: string[];
    team2?: string[];
    sets?: { team1Score: number; team2Score: number }[];
    /** ISO 8601 with a UTC offset. */
    date?: string;
    /** null clears the court. */
    courtNumber?: number | null;
  };
  /** Required per-user retry key; see the update_match migration. */
  idempotencyKey: string;
}

const MATCH_FIELDS = ['team1', 'team2', 'sets', 'date', 'courtNumber'] as const;
export type MatchField = (typeof MATCH_FIELDS)[number];

const updatedMatch = matchDetail.extend({
  status: z.enum(['updated', 'unchanged', 'replayed']),
  /** The fields this request changed. */
  changed: z.array(z.enum(MATCH_FIELDS)),
});

const rejectedUpdate = z.object({
  status: z.literal('rejected'),
  code: z.enum([
    'AUTH_REQUIRED', 'INVALID_REQUEST', 'MATCH_NOT_FOUND', 'INVALID_TEAMS', 'PLAYER_NOT_IN_GROUP',
    'PLAYER_HAS_EVENTS', 'INVALID_SETS', 'INVALID_DATE', 'STALE_VERSION', 'IDEMPOTENCY_KEY_REUSED', 'BUSY',
  ]),
  message: z.string(),
  playerIds: z.array(z.string()).optional(),
  /** With STALE_VERSION: the match's current version. */
  version: z.number().int().nonnegative().optional(),
});

export const updateMatchResultSchema = z.union([updatedMatch, rejectedUpdate]);
export type UpdateMatchResult = z.infer<typeof updateMatchResultSchema>;

/**
 * Corrects a match's teams, sets, date or court atomically as the client's
 * user, and returns the match as get_match_detail does. Safe to retry with the
 * same idempotency key: the retry replays instead of being refused as stale.
 */
export async function updateMatch(client: SupabaseClient,
  request: UpdateMatchRequest): Promise<UpdateMatchResult> {
  const { data, error } = await client.rpc('update_match', { p_request: request });
  if (error) throw error;
  return updateMatchResultSchema.parse(data);
}

/**
 * Deletes a match and, through the foreign key, its events, as the web's
 * delete does. Any member of the match's group may (RLS). A match already
 * gone deletes nothing and is not an error, so a retry is safe.
 */
export async function deleteMatch(client: SupabaseClient, matchId: string): Promise<void> {
  const { error } = await client.from('matches').delete().eq('id', uuid.parse(matchId));
  if (error) throw error;
}

// ---------- Match votes ----------

/** The MVP and award votes of one match. RLS shows them to the group's members only. */
export async function listMatchVotes(client: SupabaseClient, matchId: string): Promise<MatchVote[]> {
  const { data, error } = await client.from('match_votes').select('*').eq('match_id', uuid.parse(matchId));
  if (error) throw error;
  return data.map(mapMatchVote);
}

/**
 * Casts the voter's vote in one category, or changes it: one vote per voter,
 * match and category (match_votes_unique). RLS lets a user vote only as their
 * own linked player, in a match they played, for one of its players.
 */
export async function castMatchVote(
  client: SupabaseClient,
  vote: { matchId: string; voterPlayerId: string; votedForPlayerId: string; voteType: VoteType },
): Promise<void> {
  const { error } = await client.from('match_votes').upsert(
    {
      match_id: uuid.parse(vote.matchId),
      voter_player_id: uuid.parse(vote.voterPlayerId),
      voted_for_player_id: uuid.parse(vote.votedForPlayerId),
      vote_type: vote.voteType,
    },
    { onConflict: 'match_id,voter_player_id,vote_type' },
  );
  if (error) throw error;
}

/** Takes back the voter's vote in one category. No vote to take back is not an error. */
export async function removeMatchVote(
  client: SupabaseClient,
  vote: { matchId: string; voterPlayerId: string; voteType: VoteType },
): Promise<void> {
  const { error } = await client
    .from('match_votes')
    .delete()
    .eq('match_id', uuid.parse(vote.matchId))
    .eq('voter_player_id', uuid.parse(vote.voterPlayerId))
    .eq('vote_type', vote.voteType);
  if (error) throw error;
}

// ---------- Group seasons (MAR-233) ----------

/**
 * The group's seasons, oldest first, brought up to date first (rollover is
 * idempotent, so this is safe to retry). Members only. Seasons are returned
 * even when the group has them disabled: check seasonsEnabled and hide them.
 */
export async function getGroupSeasons(client: SupabaseClient, groupId: string): Promise<GroupSeasons> {
  const { data, error } = await client.rpc('get_group_seasons', { p_group_id: uuid.parse(groupId) });
  if (error) throw error;
  return groupSeasonsSchema.parse(data);
}

/**
 * Each season's challenge (MAR-778), oldest first. The current season's goal is
 * worked out from the group's matches and stored the first time a member reads
 * it; if two do at once, both get the one stored first. Seasons that ended
 * before challenges existed have none. `seasons` comes from getGroupSeasons:
 * none are read or stored while the group has them disabled. Members only (RLS).
 */
export async function getSeasonChallenges(client: SupabaseClient, seasons: GroupSeasons): Promise<SeasonChallenge[]> {
  if (!seasons.seasonsEnabled) return [];
  const { groupId } = seasons;
  const read = async (): Promise<SeasonChallenge[]> => {
    const { data, error } = await client.from('group_season_challenges').select('year,quarter,goal')
      .eq('group_id', groupId).order('year').order('quarter');
    if (error) throw error;
    return z.array(seasonChallengeRow).parse(data).map((row) => ({ season: seasonKeyOf(row), goal: row.goal }));
  };
  const stored = await read();
  const current = seasons.seasons.find((season) => season.status === 'active');
  if (!current) return stored;
  const season = seasonKeyOf(current);
  if (stored.some((challenge) => challenge.season === season)) return stored;

  const goal = seasonChallengeGoal(await listMatches(client, groupId), { timeZone: current.timezone, season });
  const { error } = await client.from('group_season_challenges').upsert(
    { group_id: groupId, year: current.year, quarter: current.quarter, goal },
    { onConflict: 'group_id,year,quarter', ignoreDuplicates: true },
  );
  if (error) throw error;
  return read();
}

const seasonChallengeRow = z.object({
  year: z.number().int(), quarter: z.number().int().min(1).max(4), goal: z.number().int().min(1),
});

/** Admins only (RLS). Disabling hides seasons and pauses awards; nothing is deleted. */
export async function setGroupSeasonsEnabled(client: SupabaseClient, groupId: string, enabled: boolean) {
  const { data, error } = await client.from('groups').update({ seasons_enabled: enabled })
    .eq('id', uuid.parse(groupId)).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Only group admins can change seasons');
}

/**
 * Ends live scoring so the match counts for seasons, and stops the caller's
 * Shortcut token pointing at it. Safe to retry: a finished match keeps its
 * first finish time, which is returned.
 */
export async function finishMatch(client: SupabaseClient, matchId: string): Promise<string> {
  const { data, error } = await client.rpc('finish_match', { p_match_id: uuid.parse(matchId) });
  if (error) throw error;
  return z.string().min(1).parse(data);
}

/**
 * One «Crear grupo» and its retries. They share a key, so a retry after a lost
 * reply gets the group the first try made. Start a new one only after a
 * creation succeeds.
 */
export interface GroupCreation {
  key: string;
}

// WebCrypto: browsers and Node have it; the phone app installs it at startup.
declare const crypto: { randomUUID(): string };

export function newGroupCreation(): GroupCreation {
  return { key: crypto.randomUUID() };
}

/**
 * Creates a group with the caller as its admin, in one transaction (RLS lets
 * only members read a group, so a plain insert couldn't return it). Seasons
 * follow `timezone`; the database falls back to Europe/Madrid for an unknown one.
 * The database makes the invite code. A retry of the same creation returns the
 * group an earlier try already made.
 *
 * With `player`, the same transaction makes the creator's player, linked to
 * their account (MAR-541); a retry never makes a second one.
 */
export async function createGroup(client: SupabaseClient,
  group: { name: string; emoji: string; timezone: string; player?: { name: string; emoji: string } },
  creation: GroupCreation = newGroupCreation()): Promise<Group> {
  const fields = {
    group_name: group.name,
    group_emoji: group.emoji,
    group_timezone: group.timezone,
    group_creation_key: creation.key,
  };
  const { data, error } = group.player
    ? await client.rpc('create_group_with_player', {
      ...fields, player_name: cleanPlayerName(group.player.name), player_emoji: group.player.emoji,
    })
    : await client.rpc('create_group', fields);
  if (error) throw error;
  return mapGroup(data as Record<string, unknown>);
}

/**
 * Joins the caller to the group with this invite code, as a member (never an
 * admin), or returns it when they already belong. Null for a malformed or
 * unknown code; any other failure (network, expired session) throws.
 */
export async function joinGroupByCode(client: SupabaseClient, rawCode: string): Promise<Group | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return null;
  const { data, error } = await client.rpc('join_group_by_code', { code });
  // After 10 wrong codes in an hour this is a "PT429" error (see inviteCodeFailure).
  if (error) throw error;
  // An unknown code is null, not an error, so the database can count it.
  return data ? mapGroup(data as Record<string, unknown>) : null;
}

/** What an invite link shows before joining: never the group's id, members or players. */
export interface GroupInvitePreview {
  name: string;
  emoji: string;
  memberCount: number;
}

const invitePreviewRows = z.array(z.object({
  name: z.string(),
  emoji: z.string(),
  member_count: z.number().int().nonnegative(),
})).max(1);

/**
 * The group an invite code belongs to, or null for an unknown code. Never
 * joins anyone. Wrong codes are counted, and after 10 in an hour every code
 * is refused with a "PT429" error (see inviteCodeFailure): per account for a
 * signed-in client, or per `visitor` (their IP address) for the web server's
 * service-role client, the only one allowed to name a visitor.
 */
export async function getGroupInvitePreview(client: SupabaseClient, rawCode: string, visitor: string | null = null): Promise<GroupInvitePreview | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return null;
  const { data, error } = await client.rpc('get_group_invite_preview', { code, visitor });
  if (error) throw error;
  const [row] = invitePreviewRows.parse(data);
  return row ? { name: row.name, emoji: row.emoji, memberCount: row.member_count } : null;
}

export type GroupRole = 'admin' | 'member';

export interface GroupMember {
  userId: string;
  role: GroupRole;
}

/** What a group's settings show its members: the invite code, and who belongs, longest-standing first. */
export interface GroupMembership {
  group: GroupSummary & { inviteCode: string };
  members: GroupMember[];
}

const membershipRows = z.array(z.object({
  user_id: z.string(),
  role: z.string(),
})).transform((rows) => rows.map((row): GroupMember => ({
  userId: row.user_id,
  // Only 'admin' grants anything in the database; any other value is a plain member.
  role: row.role === 'admin' ? 'admin' : 'member',
})));

/**
 * A group's settings for one of its members (MAR-375). Null for a group that
 * doesn't exist or that the caller doesn't belong to (RLS hides both).
 */
export async function getGroupMembership(client: SupabaseClient, groupId: string): Promise<GroupMembership | null> {
  const id = uuid.parse(groupId);
  const [group, members] = await Promise.all([
    client.from('groups').select('id,name,emoji,invite_code').eq('id', id).maybeSingle(),
    client.from('group_members').select('user_id,role').eq('group_id', id)
      .order('joined_at').order('user_id'),
  ]);
  if (group.error) throw group.error;
  if (members.error) throw members.error;
  if (!group.data) return null;
  return {
    group: {
      id: group.data.id as string,
      name: group.data.name as string,
      emoji: group.data.emoji as string,
      inviteCode: group.data.invite_code as string,
    },
    members: membershipRows.parse(members.data),
  };
}

/** Thrown when RLS skips a change instead of failing it: the caller isn't allowed to make it. */
function refused(message: string) {
  return Object.assign(new Error(message), { code: '42501' });
}
const notAdmin = () => refused('Only group admins can change the group');

/**
 * Whether a group or player change failed because the caller isn't allowed to
 * make it (not an admin, no longer a member), as opposed to a network or
 * server failure.
 */
export function isGroupPermissionError(error: unknown): boolean {
  return hasCode(error, '42501');
}

const hasCode = (error: unknown, code: string) => (error as { code?: unknown } | null)?.code === code;

/** Renames a group or changes its icon. Admins only: anyone else gets an isGroupPermissionError. */
export async function updateGroupDetails(client: SupabaseClient, groupId: string,
  details: { name: string; emoji: string }): Promise<GroupSummary> {
  const { data, error } = await client.from('groups').update(details)
    .eq('id', uuid.parse(groupId)).select('id,name,emoji');
  if (error) throw error;
  // RLS skips the row for a non-admin instead of failing.
  if (!data?.length) throw notAdmin();
  return data[0] as GroupSummary;
}

/** A new invite code for the group; the old one stops working. Admins only (isGroupPermissionError otherwise). */
export async function regenerateGroupInviteCode(client: SupabaseClient, groupId: string): Promise<string> {
  const { data, error } = await client.rpc('regenerate_group_invite_code', { target_group_id: uuid.parse(groupId) });
  if (error) throw error;
  return z.string().min(1).parse(data);
}

/** Whether a member change failed because it would leave the group without an admin. */
export function isLastAdminError(error: unknown): boolean {
  return hasCode(error, 'PA001');
}

/**
 * Makes a member an admin, or an admin a plain member (MAR-396). Admins only
 * (isGroupPermissionError otherwise); demoting the last admin fails with
 * isLastAdminError.
 */
export async function setGroupMemberRole(client: SupabaseClient, groupId: string, userId: string, role: GroupRole): Promise<void> {
  const { error } = await client.rpc('set_group_member_role', {
    target_group_id: uuid.parse(groupId),
    target_user_id: uuid.parse(userId),
    new_role: role,
  });
  if (error) throw error;
}

/**
 * Takes someone else out of the group (MAR-396). Their players, matches and
 * stats stay; they can come back with the invite code. Admins only
 * (isGroupPermissionError otherwise); removing the last admin fails with
 * isLastAdminError. Safe to retry.
 */
export async function removeGroupMember(client: SupabaseClient, groupId: string, userId: string): Promise<void> {
  const { error } = await client.rpc('remove_group_member', {
    target_group_id: uuid.parse(groupId),
    target_user_id: uuid.parse(userId),
  });
  if (error) throw error;
}

/**
 * Takes the caller out of the group. Their players, matches and stats stay;
 * they can come back with the invite code. If they were its last admin, the
 * longest-standing member becomes admin. Safe to retry.
 */
export async function leaveGroup(client: SupabaseClient, groupId: string, userId: string): Promise<void> {
  const { error } = await client.from('group_members').delete()
    .eq('group_id', uuid.parse(groupId)).eq('user_id', uuid.parse(userId));
  if (error) throw error;
}

/**
 * Deletes the group with all its players, matches and events (MAR-397).
 * Admins only: anyone else gets an isGroupPermissionError, and nothing changes.
 */
export async function deleteGroup(client: SupabaseClient, groupId: string): Promise<void> {
  const { data, error } = await client.from('groups').delete()
    .eq('id', uuid.parse(groupId)).select('id');
  if (error) throw error;
  // RLS skips the row for a non-admin instead of failing.
  if (!data?.length) throw notAdmin();
}

/**
 * A personal invite for a player no account has (MAR-309): the token and the
 * group's current code, for the invite link. Any member of the player's group may make one; sending
 * it twice gives the same token while the group's code stays the same.
 */
export async function createPlayerInvite(client: SupabaseClient, playerId: string): Promise<{ token: string; inviteCode: string }> {
  const { data, error } = await client.rpc('create_player_invite', { target_player_id: playerId });
  if (error) throw error;
  const row = z.object({ token: z.string(), invite_code: z.string() }).parse(data);
  return { token: row.token, inviteCode: row.invite_code };
}

/**
 * The join links sent with a match's image (MAR-548): a personal one for each
 * of `players`, or the group's link alone when any can't be made, such as a
 * friend who got an account meanwhile. `urlFor` builds the app's join URL.
 */
export async function createMatchInviteLinks(
  client: SupabaseClient,
  groupInviteCode: string,
  players: readonly Pick<PlayerSummary, "id" | "name">[],
  urlFor: (inviteCode: string, token?: string) => string,
): Promise<MatchInviteLink[]> {
  try {
    return await Promise.all(
      players.map(async (player) => {
        const { token, inviteCode } = await createPlayerInvite(client, player.id);
        return { playerName: player.name, url: urlFor(inviteCode, token) };
      }),
    );
  } catch {
    return [{ playerName: null, url: urlFor(groupInviteCode) }];
  }
}

/** Who a personal invite is for and who sent it (inviterName null when unknown). */
export interface PlayerInvite {
  playerName: string;
  inviterName: string | null;
}

const playerInviteRows = z.array(z.object({
  player_name: z.string(),
  inviter_name: z.string().nullable(),
})).max(1);

/**
 * The personal invite behind a link, or null when it no longer links anyone
 * (used, player linked or deleted, code regenerated): then the link is a plain
 * group invite. Signed-in callers read with their own client; signed-out
 * visitors through the web server's service-role client.
 */
export async function getPlayerInvite(client: SupabaseClient, rawCode: string, rawToken: string): Promise<PlayerInvite | null> {
  const code = normalizeInviteCode(rawCode);
  const token = normalizePlayerInviteToken(rawToken);
  if (!code || !token) return null;
  const { data, error } = await client.rpc('get_player_invite', { code, token });
  if (error) throw error;
  const [row] = playerInviteRows.parse(data);
  return row ? { playerName: row.player_name, inviterName: row.inviter_name } : null;
}

/** Whether the user already has a player in the group: a personal invite then links nothing (MAR-641). */
export async function hasPlayerInGroup(client: SupabaseClient, groupId: string, userId: string): Promise<boolean> {
  const { data, error } = await client.from('players').select('id')
    .eq('group_id', uuid.parse(groupId)).eq('user_id', uuid.parse(userId)).maybeSingle();
  if (error) throw error;
  return data !== null;
}

/**
 * Joins like joinGroupByCode, and links the invite's player to the caller
 * when the token still links and they have no player in the group yet.
 * linkedPlayerId is null when it fell back to a plain join. Null for an
 * unknown code.
 */
export async function joinGroupByPlayerInvite(client: SupabaseClient, rawCode: string, rawToken: string): Promise<{ group: Group; linkedPlayerId: string | null } | null> {
  const code = normalizeInviteCode(rawCode);
  const token = normalizePlayerInviteToken(rawToken);
  if (!code) return null;
  if (!token) {
    const group = await joinGroupByCode(client, code);
    return group && { group, linkedPlayerId: null };
  }
  const { data, error } = await client.rpc('join_group_by_player_invite', { code, token });
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return { group: mapGroup(row), linkedPlayerId: (row.linked_player_id as string | null) ?? null };
}

/**
 * The signed-in user's language (MAR-317): a supported code, or null for
 * Automático. Accounts that never chose one have no row and read as null, and
 * so does a code this build doesn't know yet (a language added later), so
 * an older app falls back to Automático instead of failing.
 *
 * One request, and RLS returns only the caller's own row: pass the user's
 * client, never a service-role one (it would see every row and throw).
 */
export async function getMyLocalePreference(client: SupabaseClient): Promise<LocalePreference> {
  return readLocalePreference(await client.from('user_preferences').select('locale').maybeSingle());
}

/**
 * Another user's saved language, `null` for Automático, for server code that
 * answers on their behalf (the Shortcut API). Needs a service-role client:
 * users can only read their own setting.
 */
export async function getUserLocalePreference(client: SupabaseClient, userId: string): Promise<LocalePreference> {
  return readLocalePreference(
    await client.from('user_preferences').select('locale').eq('user_id', userId).maybeSingle());
}

/** No row, a null locale and a code this build doesn't know all read as Automático. */
function readLocalePreference({ data, error }: { data: { locale: unknown } | null; error: unknown }): LocalePreference {
  if (error) throw error;
  const locale = localePreferenceSchema.safeParse(data?.locale ?? null);
  return locale.success ? locale.data : null;
}

/**
 * Saves the signed-in user's language; `null` sets it back to Automático.
 * Idempotent, so safe to retry. Unsupported codes throw before any request.
 */
export async function setMyLocalePreference(client: SupabaseClient, locale: LocalePreference): Promise<void> {
  // user_id defaults to auth.uid() in the database, so this lands on the caller's own row.
  const { error } = await client.from('user_preferences')
    .upsert({ locale: localePreferenceSchema.parse(locale) }, { onConflict: 'user_id' });
  if (error) throw error;
}

/** Stores the phone in the caller's account and session, or updates it (MAR-817). Safe to repeat. */
export async function registerNotificationDevice(
  client: SupabaseClient,
  device: { token: string; platform: 'ios' | 'android'; locale: Locale },
): Promise<void> {
  const { error } = await client.rpc('register_notification_device', device);
  if (error) throw error;
}

/**
 * Whether the group was handed to the caller when its only admin deleted their
 * account, and they haven't closed the notice about it yet (MAR-423).
 */
export async function hasAdminHandoverNotice(client: SupabaseClient, groupId: string): Promise<boolean> {
  const { data, error } = await client.rpc('has_admin_handover_notice', { p_group_id: groupId });
  if (error) throw error;
  return data === true;
}

/** Closes that notice for good, on every device. Safe to repeat. */
export async function dismissAdminHandoverNotice(client: SupabaseClient, groupId: string): Promise<void> {
  const { error } = await client.rpc('dismiss_admin_handover_notice', { p_group_id: groupId });
  if (error) throw error;
}

/** The kinds the caller turned off in the group; the rest are on. RLS returns only their own rows. */
export async function listNotificationMutes(client: SupabaseClient, groupId: string): Promise<NotificationKind[]> {
  const { data, error } = await client.from('notification_mutes').select('kind').eq('group_id', groupId);
  if (error) throw error;
  return data.map((row) => row.kind as NotificationKind);
}

/** Turns a kind off or back on for the caller in the group. Safe to repeat. */
export async function setNotificationMuted(
  client: SupabaseClient,
  groupId: string,
  kind: NotificationKind,
  muted: boolean,
): Promise<void> {
  const mutes = client.from('notification_mutes');
  // user_id defaults to auth.uid(), and RLS limits the delete to the caller's rows.
  const { error } = muted
    ? await mutes.insert({ group_id: groupId, kind })
    : await mutes.delete().eq('group_id', groupId).eq('kind', kind);
  // Already off, from another phone.
  if (error && !(muted && error.code === '23505')) throw error;
}

/**
 * How linking a player to an account ended (MAR-307). `taken`: someone else
 * linked it first, or it is gone. `already_linked`: the caller already has a
 * player in that group (one per member, enforced by a unique index).
 */
export type LinkPlayerResult =
  | { status: 'linked'; playerId: string }
  | { status: 'taken' }
  | { status: 'already_linked'; /** Their player, unless it's gone since. */ playerId?: string };

const UNIQUE_VIOLATION = '23505';

/**
 * Whether a player save failed because another live player in the group has
 * the same name, ignoring spaces, accents and capitals (MAR-430). The apps
 * check names first; this is the database refusing the second of two saves
 * made at the same moment.
 */
export function isDuplicatePlayerNameError(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === UNIQUE_VIOLATION && typeof message === 'string' && message.includes('players_group_name_key');
}

/**
 * Links an unlinked player to the signed-in user. The update only matches
 * while no account is linked, so of two members racing for the same player
 * exactly one wins, and a creator can't take a player someone already linked.
 */
export async function linkPlayer(client: SupabaseClient, playerId: string, userId: string): Promise<LinkPlayerResult> {
  const { data, error } = await client.from('players')
    .update({ user_id: userId })
    .eq('id', playerId)
    // Matching the caller's own link too makes a retry (after the profile write failed) succeed.
    .or(`user_id.is.null,user_id.eq.${userId}`)
    .select('id');
  if (error?.code === UNIQUE_VIOLATION) {
    const { data: wanted, error: wantedError } = await client.from('players')
      .select('group_id').eq('id', playerId).single();
    if (wantedError) throw wantedError;
    return { status: 'already_linked', playerId: await ownPlayerId(client, wanted.group_id, userId) };
  }
  if (error) throw error;
  if (!data?.length) return { status: 'taken' };
  await setProfilePlayer(client, userId, playerId);
  return { status: 'linked', playerId };
}

/** The player linked to the user in the group, if any. */
async function ownPlayerId(client: SupabaseClient, groupId: string, userId: string): Promise<string | undefined> {
  const { data, error } = await client.from('players')
    .select('id').eq('group_id', groupId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data?.id;
}

/** Creates a player in the group already linked to the signed-in user, in one insert. */
export async function createLinkedPlayer(client: SupabaseClient,
  { name, emoji, userId, groupId }: { name: string; emoji: string; userId: string; groupId: string },
): Promise<LinkPlayerResult> {
  const { data, error } = await client.from('players')
    .insert({ name, emoji, created_by: userId, group_id: groupId, user_id: userId })
    .select('id')
    .single();
  if (error?.code === UNIQUE_VIOLATION) {
    // A retry after the profile write failed: point the profile at the player made then.
    const own = await ownPlayerId(client, groupId, userId);
    if (own) await setProfilePlayer(client, userId, own);
    // Not a retry: another player in the group already has this name.
    else if (isDuplicatePlayerNameError(error)) throw error;
    return { status: 'already_linked', playerId: own };
  }
  if (error) throw error;
  await setProfilePlayer(client, userId, data.id);
  return { status: 'linked', playerId: data.id };
}

/**
 * Unlinks the signed-in user's own player; its matches and stats stay. Only
 * the linked account may (a trigger refuses anyone else).
 */
export async function unlinkPlayer(client: SupabaseClient, playerId: string, userId: string): Promise<void> {
  const { error } = await client.from('players').update({ user_id: null }).eq('id', playerId);
  if (error) throw error;
  // The profile may point to the user's player in another group: leave that one.
  const { error: profileError } = await client.from('profiles').update({ player_id: null })
    .eq('id', userId).eq('player_id', playerId);
  if (profileError) throw profileError;
}

/**
 * Deletes a player and its events and votes; its matches stay, with a deleted
 * player in its place. The database decides who may.
 */
export async function deletePlayer(client: SupabaseClient, playerId: string): Promise<void> {
  const { data, error } = await client.rpc('delete_player_atomic', { p_player_id: playerId });
  if (error) throw error;
  if ((data as Record<string, unknown> | null)?.player_id !== playerId)
    throw new Error('Player deletion returned an invalid result');
}

async function setProfilePlayer(client: SupabaseClient, userId: string, playerId: string) {
  const { error } = await client.from('profiles').update({ player_id: playerId }).eq('id', userId);
  if (error) throw error;
}

// ---------- Wrapped choices (MAR-496) ----------

/**
 * Whether the signed-in user closed the Wrapped banner of `year` on Home.
 * Stored with the account, so it holds on every device. Pass the user's
 * client: RLS returns only their own rows.
 */
export async function isWrappedBannerDismissed(client: SupabaseClient, year: number): Promise<boolean> {
  const { data, error } = await client.from('wrapped_banner_dismissals').select('year').eq('year', year).maybeSingle();
  if (error) throw error;
  return data !== null;
}

/** Closes the Wrapped banner of `year` for the signed-in user, or shows it again. Idempotent. */
export async function setWrappedBannerDismissed(client: SupabaseClient, year: number, dismissed: boolean): Promise<void> {
  const { error } = dismissed
    // user_id defaults to auth.uid() in the database.
    ? await client.from('wrapped_banner_dismissals').upsert({ year }, { onConflict: 'user_id,year', ignoreDuplicates: true })
    : await client.from('wrapped_banner_dismissals').delete().eq('year', year);
  if (error) throw error;
}

/** The players of a group who asked not to be named in its Wrapped slides. Members only (RLS). */
export async function listWrappedOptOuts(client: SupabaseClient, groupId: string): Promise<string[]> {
  const { data, error } = await client.from('wrapped_opt_outs').select('player_id').eq('group_id', uuid.parse(groupId));
  if (error) throw error;
  return (data ?? []).map((row) => row.player_id as string);
}

/**
 * Opts the signed-in user's own player out of the group's Wrapped slides, or
 * back in. RLS refuses any other player. Idempotent.
 */
export async function setWrappedOptOut(client: SupabaseClient,
  { groupId, playerId, optedOut }: { groupId: string; playerId: string; optedOut: boolean }): Promise<void> {
  const row = { group_id: uuid.parse(groupId), player_id: uuid.parse(playerId) };
  const { error } = optedOut
    ? await client.from('wrapped_opt_outs').upsert(row, { onConflict: 'player_id', ignoreDuplicates: true })
    : await client.from('wrapped_opt_outs').delete().eq('player_id', row.player_id).eq('group_id', row.group_id);
  if (error) throw error;
}

// ---------- Wrapped snapshots (MAR-498) ----------

/**
 * A group's stored final Wrapped of `year`, or null before its first read.
 * Members only (RLS).
 */
export async function getWrappedSnapshot(client: SupabaseClient, groupId: string, year: number): Promise<WrappedSnapshot | null> {
  const { data, error } = await client.from('wrapped_snapshots').select('snapshot')
    .eq('group_id', uuid.parse(groupId)).eq('year', year).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const snapshot = data.snapshot as WrappedSnapshot;
  if (snapshot.version !== WRAPPED_SNAPSHOT_VERSION || snapshot.year !== year) {
    throw new Error(`Unreadable Wrapped snapshot for ${year}`);
  }
  return snapshot;
}

/**
 * Stores a group's final Wrapped of the snapshot's year, unless one is already
 * stored: the first one stays. Needs the service role (nobody writes it through
 * the API); pass only what a member of the group read through RLS.
 */
export async function storeWrappedSnapshot(admin: SupabaseClient, groupId: string, snapshot: WrappedSnapshot): Promise<void> {
  const { error } = await admin.from('wrapped_snapshots')
    .upsert({ group_id: uuid.parse(groupId), year: snapshot.year, snapshot }, { onConflict: 'group_id,year', ignoreDuplicates: true });
  if (error) throw error;
}

// ---------- Scheduled matches (MAR-795) ----------

/**
 * A group's scheduled matches without a result, soonest first, with who is in
 * and who is waiting: the ones to come and, for a week, the ones that started.
 * Leaves out cancelled ones, and ones whose match was recorded without naming
 * them (MAR-803), even shortly before the agreed time (MAR-814). Members only (RLS).
 */
export async function listUpcomingMatches(client: SupabaseClient, groupId: string, now = new Date()): Promise<ScheduledMatch[]> {
  const { data, error } = await client.from('scheduled_matches')
    .select('id,group_id,created_by,starts_at,place,court_number,spots,places:scheduled_match_places(player_id,place,waiting),result:matches(id)')
    .eq('group_id', uuid.parse(groupId)).is('cancelled_at', null).is('result', null)
    .gt('starts_at', new Date(now.getTime() - RESULT_WINDOW_DAYS * 86_400_000).toISOString())
    .order('starts_at').order('id').order('place', { referencedTable: 'places' });
  if (error) throw error;
  const scheduled = z.array(scheduledMatchRow).parse(data).map((row) => {
    const players = row.places.filter((entry) => !entry.waiting).map((entry) => entry.player_id);
    return {
      id: row.id, groupId: row.group_id, createdBy: row.created_by, startsAt: row.starts_at,
      place: row.place, courtNumber: row.court_number, spots: row.spots,
      players,
      waiting: row.places.filter((entry) => entry.waiting).map((entry) => entry.player_id),
      spotsLeft: row.spots - players.length,
    };
  });

  const playable = scheduled.filter((match) => Date.parse(match.startsAt) - PLAYED_EARLY_MS <= now.getTime());
  if (!playable.length) return scheduled;
  const recorded = await client.from('matches').select('date,team1,team2,finishedAt:finished_at')
    .eq('group_id', groupId).is('scheduled_match_id', null)
    .gte('date', new Date(Date.parse(playable[0].startsAt) - RECORDED_EARLIER_MS).toISOString());
  if (recorded.error) throw recorded.error;
  return [...withoutRecorded(playable, recorded.data), ...scheduled.slice(playable.length)];
}

const scheduledMatchRow = z.object({
  id: z.string(), group_id: z.string(), created_by: z.string().nullable(), starts_at: z.string(),
  place: z.string().nullable(), court_number: z.number().int().nullable(), spots: z.number().int(),
  places: z.array(z.object({ player_id: z.string(), waiting: z.boolean() })),
});

export interface ScheduledMatchDetails {
  /** ISO, with its offset. */
  startsAt: string;
  place: string | null;
  courtNumber: number | null;
  spots: number;
}

/** Proposes a match in the group, or edits `id` (its proposer and the group's admins). */
export async function saveScheduledMatch(client: SupabaseClient,
  { groupId, id, details }: { groupId: string; id?: string; details: ScheduledMatchDetails }): Promise<void> {
  const row = {
    starts_at: details.startsAt, place: details.place?.trim() || null,
    court_number: details.courtNumber, spots: details.spots,
  };
  if (!id) {
    const { error } = await client.from('scheduled_matches').insert({ group_id: uuid.parse(groupId), ...row });
    if (error) throw error;
    return;
  }
  const { data, error } = await client.from('scheduled_matches').update(row)
    .eq('id', uuid.parse(id)).is('cancelled_at', null).select('id');
  if (error) throw error;
  // RLS skips the row instead of failing.
  if (!data?.length) throw new Error('The scheduled match was cancelled or you can\'t edit it');
}

/** Cancels a scheduled match for everyone (its proposer and the group's admins). Safe to repeat. */
export async function cancelScheduledMatch(client: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await client.from('scheduled_matches').update({ cancelled_at: new Date().toISOString() })
    .eq('id', uuid.parse(id)).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('You can\'t cancel this scheduled match');
}

/** Signs the player up: a spot, or the waiting list when it's full. Repeating it keeps their place. */
export async function signUpForMatch(client: SupabaseClient, scheduledMatchId: string, playerId: string): Promise<void> {
  const { error } = await client.from('scheduled_match_signups').upsert(
    { scheduled_match_id: uuid.parse(scheduledMatchId), player_id: uuid.parse(playerId) },
    { onConflict: 'scheduled_match_id,player_id', ignoreDuplicates: true },
  );
  if (error) throw error;
}

/** Takes the player off the match; the first one waiting gets the spot. */
export async function dropOutOfMatch(client: SupabaseClient, scheduledMatchId: string, playerId: string): Promise<void> {
  const { error } = await client.from('scheduled_match_signups').delete()
    .eq('scheduled_match_id', uuid.parse(scheduledMatchId)).eq('player_id', uuid.parse(playerId));
  if (error) throw error;
}

/** A scheduled match's result; `id` is made by the client, so sending it again never records it twice. */
export interface ScheduledMatchResult {
  id: string;
  groupId: string;
  userId: string;
  scheduled: Pick<ScheduledMatch, 'id' | 'startsAt' | 'courtNumber'>;
  team1: string[];
  team2: string[];
  sets: { team1Score: number; team2Score: number }[];
}

/**
 * Records a scheduled match's result, with its date and court (MAR-797).
 * ALREADY_RECORDED: someone else saved it first.
 */
export async function recordScheduledMatch(client: SupabaseClient, result: ScheduledMatchResult):
  Promise<{ status: 'created'; match: { id: string } } | { status: 'rejected'; code: 'ALREADY_RECORDED' }> {
  const id = uuid.parse(result.id);
  const { error } = await client.from('matches').insert({
    id, group_id: uuid.parse(result.groupId), created_by: result.userId,
    team1: result.team1, team2: result.team2, sets: result.sets,
    date: result.scheduled.startsAt, court_number: result.scheduled.courtNumber, scheduled_match_id: result.scheduled.id,
  });
  if (!error) return { status: 'created', match: { id } };
  if (error.code !== '23505') throw error;
  // A retry whose first try was saved but never answered.
  const own = await client.from('matches').select('id').eq('id', id).maybeSingle();
  if (own.error) throw own.error;
  if (own.data) return { status: 'created', match: { id } };
  if (error.message.includes('matches_scheduled_match_id_key')) return { status: 'rejected', code: 'ALREADY_RECORDED' };
  throw error;
}

/** What a scheduled match's link shows before joining (MAR-798): never the group's id or who is in. */
export interface ScheduledMatchInvite {
  group: { name: string; emoji: string; timezone: string };
  startsAt: string;
  place: string | null;
  courtNumber: number | null;
  spotsLeft: number;
  state: ScheduledMatchState;
}

const scheduledMatchInviteRows = z.array(z.object({
  group_name: z.string(), group_emoji: z.string(), group_timezone: z.string(),
  starts_at: z.string(), place: z.string().nullable(), court_number: z.number().int().nullable(),
  spots_left: z.number().int(), cancelled: z.boolean(),
})).max(1);

/**
 * The match behind a link, or null for a wrong code or match. Wrong links
 * count as wrong invite codes; `visitor` is as in getGroupInvitePreview.
 */
export async function getScheduledMatchInvite(client: SupabaseClient, rawCode: string, matchId: string, visitor: string | null = null): Promise<ScheduledMatchInvite | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code || !uuid.safeParse(matchId).success) return null;
  const { data, error } = await client.rpc('get_scheduled_match_invite', { code, match_id: matchId, visitor });
  if (error) throw error;
  const [row] = scheduledMatchInviteRows.parse(data);
  return row ? {
    group: { name: row.group_name, emoji: row.group_emoji, timezone: row.group_timezone },
    startsAt: row.starts_at, place: row.place, courtNumber: row.court_number,
    // An edit can leave fewer spots than players.
    spotsLeft: Math.max(0, row.spots_left),
    state: scheduledMatchState({ startsAt: row.starts_at, cancelled: row.cancelled }),
  } : null;
}

/** The match's group and state for one of its members, or null for anyone else (RLS). */
export async function getScheduledMatchAsMember(client: SupabaseClient, matchId: string): Promise<{ groupId: string; state: ScheduledMatchState } | null> {
  if (!uuid.safeParse(matchId).success) return null;
  const { data, error } = await client.from('scheduled_matches').select('group_id,starts_at,cancelled_at').eq('id', matchId).maybeSingle();
  if (error) throw error;
  return data && {
    groupId: data.group_id as string,
    state: scheduledMatchState({ startsAt: data.starts_at as string, cancelled: data.cancelled_at !== null }),
  };
}

/**
 * How joining from a match's link went. `spot`: they are in; one is free but
 * the app has to ask who they are first (`playerId` is null); none is left; or
 * the match was cancelled or started.
 */
export interface ScheduledMatchJoin {
  group: Group;
  playerId: string | null;
  spot: 'taken' | 'free' | 'full' | 'closed';
}

/**
 * Joins like joinGroupByCode and takes a spot in the match. `player` is the one
 * made for someone new; without a name, the app asks who they are. Null for an unknown code.
 */
export async function joinGroupByScheduledMatch(client: SupabaseClient, rawCode: string, matchId: string,
  player: { name: string | null; emoji: string }): Promise<ScheduledMatchJoin | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return null;
  const { data, error } = await client.rpc('join_group_by_scheduled_match', {
    code, match_id: uuid.parse(matchId), player_name: player.name, player_emoji: player.emoji,
  });
  if (error) throw error;
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return { group: mapGroup(row), playerId: row.player_id as string | null, spot: row.spot as ScheduledMatchJoin['spot'] };
}
