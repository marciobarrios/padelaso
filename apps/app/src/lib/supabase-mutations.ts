import { cancelScheduledMatch as cancelScheduledMatchQuery, dropOutOfMatch as dropOutOfMatchQuery, saveScheduledMatch as saveScheduledMatchQuery, signUpForMatch as signUpForMatchQuery, castMatchVote as castVote, removeMatchVote as removeVote, createGroup as createGroupQuery, getMatchDetail, updateMatch as updateMatchQuery, type UpdateMatchRequest, createLinkedPlayer, type GroupCreation, joinGroupByCode as joinGroupByCodeQuery, joinGroupByPlayerInvite as joinGroupByPlayerInviteQuery, joinGroupByScheduledMatch as joinGroupByScheduledMatchQuery, createPlayerInvite as createPlayerInviteQuery, finishMatch as finishMatchQuery, incrementMatchScore as incrementScore, linkPlayer, unlinkPlayer, deletePlayer as deletePlayerQuery, removeGroupMember as removeGroupMemberQuery, saveGroupPlayer, saveTypedPlayers as saveTypedPlayersQuery, setGroupMemberRole as setGroupMemberRoleQuery, setGroupSeasonsEnabled, type GroupRole } from "@padelaso/data/queries";
import { cleanPlayerName, DEFAULT_PLAYER_EMOJI, playerNameProblem } from "@padelaso/domain/players";
import { deviceTimeZone } from "@padelaso/domain/season-lifecycle";
import { getBrowserClient } from "./supabase";
import { PlayerId, MatchId, MatchSet, MatchEventType, MatchEventId, GroupId, Group, ScheduledMatch, VoteType, ScoreToken } from "@padelaso/domain/types";

function supabase() {
  return getBrowserClient();
}

// ---------- Groups ----------

export async function createGroup(
  name: string,
  emoji: string,
  creation: GroupCreation,
  /** The creator's own player; none when they leave it for later. */
  player?: { name: string; emoji: string }
): Promise<Group> {
  // Seasons follow the creator's calendar.
  return createGroupQuery(supabase(), { name, emoji, timezone: deviceTimeZone(), player }, creation);
}

export async function joinGroupByCode(code: string): Promise<Group> {
  const group = await joinGroupByCodeQuery(supabase(), code);
  // inviteCodeFailure() reads this code as "unknown-code".
  if (!group) throw Object.assign(new Error("Unknown invite code"), { code: "P0002" });
  return group;
}

/** Joins with a personal invite; linkedPlayerId is null when it fell back to a plain join. */
export async function joinGroupByPlayerInvite(code: string, token: string) {
  const joined = await joinGroupByPlayerInviteQuery(supabase(), code, token);
  if (!joined) throw Object.assign(new Error("Unknown invite code"), { code: "P0002" });
  return joined;
}

/**
 * Joins from a scheduled match's link and takes a spot. Someone new gets a
 * player with their account's name; without a usable one, the app asks.
 */
export async function joinGroupByScheduledMatch(code: string, scheduledMatchId: string) {
  // From the session: just after signing in, useAuth's user has no metadata yet.
  const { data } = await supabase().auth.getSession();
  const accountName = String(data.session?.user.user_metadata?.full_name ?? "");
  const name = playerNameProblem(accountName, []) ? null : cleanPlayerName(accountName);
  const joined = await joinGroupByScheduledMatchQuery(supabase(), code, scheduledMatchId, { name, emoji: DEFAULT_PLAYER_EMOJI });
  if (!joined) throw Object.assign(new Error("Unknown invite code"), { code: "P0002" });
  return joined;
}

export function createPlayerInvite(playerId: PlayerId) {
  return createPlayerInviteQuery(supabase(), playerId);
}

export async function deleteGroup(groupId: GroupId) {
  const { error } = await supabase()
    .from("groups")
    .delete()
    .eq("id", groupId);
  if (error) throw error;
}

export async function leaveGroup(groupId: GroupId, userId: string) {
  const { error } = await supabase()
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", userId);
  if (error) throw error;
}

/** Admins only: makes a member admin or an admin a plain member. The group keeps at least one admin. */
export function setGroupMemberRole(groupId: GroupId, userId: string, role: GroupRole) {
  return setGroupMemberRoleQuery(supabase(), groupId, userId, role);
}

/** Admins only: takes someone else out of the group. Their players, matches and stats stay. */
export function removeGroupMember(groupId: GroupId, userId: string) {
  return removeGroupMemberQuery(supabase(), groupId, userId);
}

export async function updateGroup(
  groupId: GroupId,
  data: { name?: string; emoji?: string }
) {
  const { error } = await supabase()
    .from("groups")
    .update(data)
    .eq("id", groupId);
  if (error) throw error;
}

/** Admins only: turns quarterly seasons on or off. Nothing is deleted. */
export async function setSeasonsEnabled(groupId: GroupId, enabled: boolean) {
  await setGroupSeasonsEnabled(supabase(), groupId, enabled);
}

/** Admins only. The database makes the new code; the old one stops working. */
export async function regenerateInviteCode(groupId: GroupId): Promise<string> {
  const { data, error } = await supabase().rpc("regenerate_group_invite_code", {
    target_group_id: groupId,
  });
  if (error) throw error;
  return data as string;
}

// ---------- Players ----------

/** Adds a player or edits one with the rules the phone shares; null once saved, or why not. */
export function savePlayer(details: Parameters<typeof saveGroupPlayer>[1]) {
  return saveGroupPlayer(supabase(), details);
}

/** Saves the players typed into the match form; maps the form's player IDs to the saved ones. */
export function saveTypedPlayers(details: Parameters<typeof saveTypedPlayersQuery>[1]) {
  return saveTypedPlayersQuery(supabase(), details);
}

export function deletePlayer(playerId: PlayerId) {
  return deletePlayerQuery(supabase(), playerId);
}

// ---------- Matches ----------

export async function createMatch(
  team1: PlayerId[],
  team2: PlayerId[],
  sets: MatchSet[],
  userId: string,
  events: { id?: MatchEventId; playerId: PlayerId; type: MatchEventType }[] = [],
  groupId?: GroupId,
  { live = false, id, scheduled }: {
    live?: boolean;
    id?: MatchId;
    /** The scheduled match this is the result of. The database refuses a second one. */
    scheduled?: Pick<ScheduledMatch, "id" | "startsAt" | "courtNumber">;
  } = {}
) {
  const { data: match, error: matchError } = await supabase()
    .from("matches")
    .insert({
      // A client-made id lets the screen show the match before the insert lands.
      ...(id ? { id } : {}),
      team1,
      team2,
      sets,
      created_by: userId,
      ...(groupId ? { group_id: groupId } : {}),
      // Recordings are finished by the column default; live scoring is not
      // until someone finishes it.
      ...(live ? { finished_at: null } : {}),
      ...(scheduled ? { scheduled_match_id: scheduled.id, court_number: scheduled.courtNumber } : {}),
      // Live scoring starts now, whatever time was agreed.
      ...(scheduled && !live ? { date: scheduled.startsAt } : {}),
    })
    .select("id")
    .single();
  if (matchError) throw matchError;

  if (events.length > 0) {
    const { error: eventsError } = await supabase()
      .from("match_events")
      .insert(
        events.map((e) => ({
          ...(e.id ? { id: e.id } : {}),
          match_id: match.id,
          player_id: e.playerId,
          type: e.type,
          created_by: userId,
        }))
      );
    if (eventsError) throw eventsError;
  }

  return match.id as string;
}

/** The match with the version an edit must name, so a stale edit is refused (MAR-451). */
export async function getMatchForEdit(groupId: GroupId, matchId: MatchId) {
  return getMatchDetail(supabase(), groupId, matchId);
}

/** Corrects a match through update_match, which refuses it when the match changed since `request.expectedVersion`. */
export async function updateMatch(request: UpdateMatchRequest) {
  return updateMatchQuery(supabase(), request);
}

/** Ends live scoring so the match counts for the season, and unpoints the caller's Shortcut token. Safe to repeat. */
export async function finishMatch(matchId: MatchId) {
  return finishMatchQuery(supabase(), matchId);
}

// Atomic increment that row-locks the match in Postgres, so concurrent
// writes (pinned scorer + Apple Watch Shortcut) never step on each other.
// Returns the updated sets array from the server so callers can seed
// optimistic state without another round-trip.
export async function incrementMatchScore(
  matchId: MatchId,
  team: 1 | 2,
  delta: number,
  newSet = false
): Promise<MatchSet[]> {
  return incrementScore(supabase(), matchId, team, delta, newSet);
}

export async function deleteMatch(matchId: MatchId) {
  // match_events will cascade delete via FK
  const { error } = await supabase()
    .from("matches")
    .delete()
    .eq("id", matchId);
  if (error) throw error;
}

// ---------- Scheduled matches ----------

export function saveScheduledMatch(request: Parameters<typeof saveScheduledMatchQuery>[1]) {
  return saveScheduledMatchQuery(supabase(), request);
}

export function cancelScheduledMatch(id: string) {
  return cancelScheduledMatchQuery(supabase(), id);
}

export function signUpForMatch(scheduledMatchId: string, playerId: PlayerId) {
  return signUpForMatchQuery(supabase(), scheduledMatchId, playerId);
}

export function dropOutOfMatch(scheduledMatchId: string, playerId: PlayerId) {
  return dropOutOfMatchQuery(supabase(), scheduledMatchId, playerId);
}

// ---------- Match Events ----------

export async function addMatchEvent(
  matchId: MatchId,
  playerId: PlayerId,
  type: MatchEventType,
  userId: string,
  id?: MatchEventId
) {
  const { error } = await supabase().from("match_events").insert({
    ...(id ? { id } : {}),
    match_id: matchId,
    player_id: playerId,
    type,
    created_by: userId,
  });
  if (error) throw error;
}

export async function removeMatchEvent(eventId: MatchEventId) {
  const { error } = await supabase()
    .from("match_events")
    .delete()
    .eq("id", eventId);
  if (error) throw error;
}

// ---------- Match Votes ----------

export function castMatchVote(
  matchId: MatchId,
  voterPlayerId: PlayerId,
  votedForPlayerId: PlayerId,
  voteType: VoteType
) {
  return castVote(supabase(), { matchId, voterPlayerId, votedForPlayerId, voteType });
}

export function removeMatchVote(
  matchId: MatchId,
  voterPlayerId: PlayerId,
  voteType: VoteType
) {
  return removeVote(supabase(), { matchId, voterPlayerId, voteType });
}

// ---------- Score Tokens ----------

const TOKEN_COLUMNS =
  "token, current_match_id, created_at, rotated_at, last_used_at";

interface ScoreTokenRow {
  token: string;
  current_match_id: string | null;
  created_at: string;
  rotated_at: string | null;
  last_used_at: string | null;
}

function mapScoreToken(row: ScoreTokenRow): ScoreToken {
  return {
    token: row.token,
    currentMatchId: row.current_match_id,
    createdAt: row.created_at,
    rotatedAt: row.rotated_at,
    lastUsedAt: row.last_used_at,
  };
}

export async function createScoreToken(
  userId: string,
  matchId: MatchId
): Promise<ScoreToken> {
  const token = crypto.randomUUID();
  const { data, error } = await supabase()
    .from("score_tokens")
    .insert({
      token,
      created_by: userId,
      current_match_id: matchId,
    })
    .select(TOKEN_COLUMNS)
    .single();
  if (error) throw error;
  return mapScoreToken(data);
}

export async function rotateScoreToken(userId: string): Promise<ScoreToken> {
  const newToken = crypto.randomUUID();
  const { data, error } = await supabase()
    .from("score_tokens")
    .update({
      token: newToken,
      rotated_at: new Date().toISOString(),
      last_used_at: null,
      rate_window_started_at: null,
      rate_request_count: 0,
    })
    .eq("created_by", userId)
    .select(TOKEN_COLUMNS)
    .single();
  if (error) throw error;
  return mapScoreToken(data);
}

export async function revokeScoreToken(userId: string) {
  const { error } = await supabase()
    .from("score_tokens")
    .delete()
    .eq("created_by", userId);
  if (error) throw error;
}

export async function repointScoreToken(
  userId: string,
  matchId: MatchId
): Promise<ScoreToken | null> {
  const { data, error } = await supabase()
    .from("score_tokens")
    .update({ current_match_id: matchId })
    .eq("created_by", userId)
    .select(TOKEN_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  return data ? mapScoreToken(data) : null;
}

export async function fetchUserScoreToken(
  userId: string
): Promise<ScoreToken | null> {
  const { data } = await supabase()
    .from("score_tokens")
    .select(TOKEN_COLUMNS)
    .eq("created_by", userId)
    .maybeSingle();
  return data ? mapScoreToken(data) : null;
}

// ---------- Player-Account Linking ----------

export async function linkPlayerToUser(
  playerId: PlayerId,
  userId: string
) {
  const result = await linkPlayer(supabase(), playerId, userId);
  if (result.status !== "linked") {
    throw new Error(`Failed to link player: ${result.status}`);
  }
}

/** For «¿Quién eres?»: reports a lost race instead of throwing. */
export function claimPlayer(playerId: PlayerId, userId: string) {
  return linkPlayer(supabase(), playerId, userId);
}

export function createOwnPlayer(name: string, emoji: string, userId: string, groupId: GroupId) {
  return createLinkedPlayer(supabase(), { name, emoji, userId, groupId });
}

export function unlinkPlayerFromUser(playerId: PlayerId, userId: string) {
  return unlinkPlayer(supabase(), playerId, userId);
}
