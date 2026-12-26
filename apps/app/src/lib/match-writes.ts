"use client";

import type {
  GroupId,
  Match,
  MatchEvent,
  MatchEventId,
  MatchEventType,
  MatchId,
  MatchSet,
  MatchVote,
  Player,
  PlayerId,
  ScheduledMatch,
  VoteType,
} from "@padelaso/domain/types";
import { validateMatchTeams } from "@padelaso/domain/matches";
import { withSignUps } from "@padelaso/domain/scheduled-matches";
import type { TypedPlayer } from "@padelaso/domain/players";
import { keys } from "./supabase-hooks";
import { change, optimistic } from "./optimistic";
import {
  addMatchEvent,
  cancelScheduledMatch,
  castMatchVote,
  createMatch,
  deleteMatch,
  dropOutOfMatch,
  finishMatch,
  incrementMatchScore,
  removeMatchEvent,
  removeMatchVote,
  repointScoreToken,
  saveTypedPlayers,
  signUpForMatch,
} from "./supabase-mutations";
import { revalidateGroupData } from "./server-actions";

/*
 * Every match write the app makes, done optimistically (lib/optimistic): the
 * cached lists change first, the write follows, and a failure puts them back.
 * Ids are made here, so a new match or event can be shown, linked to and
 * removed before the database has it.
 */

/** Elo and season standings are replayed by the database on each match change. */
function projections(groupId: GroupId | undefined) {
  return groupId ? [keys.groupElo(groupId), keys.groupRatings(groupId), keys.competition(groupId)] : [];
}

/** The match on its own page and in its group's list. */
function editMatch(matchId: MatchId, groupId: GroupId | undefined, edit: (match: Match) => Match) {
  return [
    change<Match | undefined>(keys.match(matchId), (m) => (m ? edit(m) : m)),
    ...(groupId
      ? [change<Match[] | undefined>(keys.matches(groupId), (list) => list?.map((m) => (m.id === matchId ? edit(m) : m)))]
      : []),
  ];
}

/** A match recorded on its own, or deleted, can answer a scheduled one or free it (MAR-803). */
function upcoming(groupId: GroupId | undefined) {
  return groupId ? [keys.upcomingMatches(groupId)] : [];
}

function withoutUpcoming(groupId: GroupId, scheduledMatchId: string) {
  return change<ScheduledMatch[] | undefined>(keys.upcomingMatches(groupId), (list) =>
    list?.filter((match) => match.id !== scheduledMatchId));
}

/** Whether a match was refused because its scheduled match already has a result (MAR-797). */
function isScheduledMatchRecorded(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return code === "23505" && !!message?.includes("matches_scheduled_match_id_key");
}

function now() {
  return new Date().toISOString();
}

export function recordMatch({
  userId,
  groupId,
  team1,
  team2,
  sets,
  events,
  typed = [],
  live = false,
  scheduled,
  onError,
}: {
  userId: string;
  groupId?: GroupId;
  team1: PlayerId[];
  team2: PlayerId[];
  sets: MatchSet[];
  events: { playerId: PlayerId; type: MatchEventType }[];
  /** Players typed into the form, saved just before the match. */
  typed?: TypedPlayer[];
  live?: boolean;
  /** The scheduled match this is the result of: its date and court, and it leaves the upcoming list. */
  scheduled?: ScheduledMatch;
  /** `alreadyRecorded`: someone else saved the scheduled match's result first. */
  onError?: (alreadyRecorded: boolean) => void;
}): MatchId {
  const id = crypto.randomUUID();
  const at = now();
  const match: Match = {
    id,
    date: scheduled && !live ? scheduled.startsAt : at,
    courtNumber: scheduled?.courtNumber ?? undefined,
    team1,
    team2,
    sets,
    groupId: groupId ?? "",
    createdBy: userId,
    createdAt: at,
    finishedAt: live ? null : at,
    resultsCorrectedAt: null,
  };
  const newEvents: MatchEvent[] = events.map((e) => ({
    id: crypto.randomUUID(),
    matchId: id,
    playerId: e.playerId,
    type: e.type,
    createdBy: userId,
    createdAt: at,
  }));
  void optimistic({
    changes: [
      change(keys.match(id), () => match),
      change(keys.matchEvents(id), () => newEvents),
      change(keys.matchVotes(id), () => []),
      ...(groupId
        ? [
            change<Match[] | undefined>(keys.matches(groupId), (list) => list && [match, ...list]),
            change<MatchEvent[] | undefined>(keys.allMatchEvents(groupId), (list) => list && [...list, ...newEvents]),
            ...(typed.length
              ? [
                  change<Player[] | undefined>(keys.players(groupId), (list) =>
                    list && [
                      ...list,
                      ...typed
                        .filter(({ id }) => !list.some((player) => player.id === id))
                        .map((player) => ({ ...player, groupId, createdBy: userId, createdAt: at })),
                    ]),
                ]
              : []),
            ...(scheduled ? [withoutUpcoming(groupId, scheduled.id)] : []),
          ]
        : []),
    ],
    write: async () => {
      const savedId = groupId ? await saveTypedPlayers({ groupId, userId, typed }) : (playerId: PlayerId) => playerId;
      const teams = [team1.map(savedId), team2.map(savedId)] as const;
      // A typed name someone else added meanwhile may be a player already picked for this match.
      if (validateMatchTeams(...teams)) throw new Error("A match needs four different players");
      const savedEvents = newEvents.map((event) => ({ ...event, playerId: savedId(event.playerId) }));
      await createMatch(...teams, sets, userId, savedEvents, groupId, { live, id, scheduled });
      // A Shortcut token follows the newest live match; no-op without one.
      if (live) await repointScoreToken(userId, id);
    },
    revalidate: [...projections(groupId), ...upcoming(groupId)],
    onError: (error) => {
      const alreadyRecorded = isScheduledMatchRecorded(error);
      onError?.(alreadyRecorded);
      return alreadyRecorded ? "alreadyRecorded" : undefined;
    },
  });
  return id;
}

export function addEvent({
  matchId,
  groupId,
  playerId,
  type,
  userId,
}: {
  matchId: MatchId;
  groupId?: GroupId;
  playerId: PlayerId;
  type: MatchEventType;
  userId: string;
}) {
  const event: MatchEvent = {
    id: crypto.randomUUID(),
    matchId,
    playerId,
    type,
    createdBy: userId,
    createdAt: now(),
  };
  return optimistic({
    changes: [
      change<MatchEvent[] | undefined>(keys.matchEvents(matchId), (list) => [...(list ?? []), event]),
      ...(groupId
        ? [change<MatchEvent[] | undefined>(keys.allMatchEvents(groupId), (list) => list && [...list, event])]
        : []),
    ],
    write: () => addMatchEvent(matchId, playerId, type, userId, event.id),
  });
}

export function removeEvent({ matchId, groupId, eventId }: { matchId: MatchId; groupId?: GroupId; eventId: MatchEventId }) {
  const without = (list: MatchEvent[] | undefined) => list?.filter((e) => e.id !== eventId);
  return optimistic({
    changes: [
      change(keys.matchEvents(matchId), without),
      ...(groupId ? [change(keys.allMatchEvents(groupId), without)] : []),
    ],
    write: () => removeMatchEvent(eventId),
  });
}

export function finishLiveMatch({ matchId, groupId }: { matchId: MatchId; groupId?: GroupId }) {
  const at = now();
  return optimistic({
    changes: editMatch(matchId, groupId, (m) => ({ ...m, finishedAt: at })),
    write: () => finishMatch(matchId),
    revalidate: projections(groupId),
  });
}

export function removeMatch({ matchId, groupId }: { matchId: MatchId; groupId?: GroupId }) {
  return optimistic({
    changes: groupId
      ? [
          change<Match[] | undefined>(keys.matches(groupId), (list) => list?.filter((m) => m.id !== matchId)),
          change<MatchEvent[] | undefined>(keys.allMatchEvents(groupId), (list) => list?.filter((e) => e.matchId !== matchId)),
          change<MatchVote[] | undefined>(keys.allMatchVotes(groupId), (list) => list?.filter((v) => v.matchId !== matchId)),
        ]
      : [],
    write: async () => {
      await deleteMatch(matchId);
      await revalidateGroupData();
    },
    revalidate: [...projections(groupId), ...upcoming(groupId)],
  });
}

/**
 * One tap on the scorer: `delta` on the current set's score, or a new set.
 * Mirrors increment_match_score (no score under 0); a tap past its cap of 99
 * does nothing. Taps queue in order, and the server applies each as a delta,
 * so a Watch tap in between is never overwritten.
 */
export function adjustScore({
  match,
  team,
  delta,
  newSet = false,
}: {
  match: Match;
  team: 1 | 2;
  delta: number;
  newSet?: boolean;
}) {
  const field = team === 1 ? "team1Score" : "team2Score";
  const next = (sets: MatchSet[]) => {
    const all = [...(sets.length ? sets : [{ team1Score: 0, team2Score: 0 }]), ...(newSet ? [{ team1Score: 0, team2Score: 0 }] : [])];
    const last = all[all.length - 1];
    all[all.length - 1] = { ...last, [field]: Math.max(0, last[field] + delta) };
    return all;
  };
  const current = match.sets.length ? match.sets[match.sets.length - 1] : { team1Score: 0, team2Score: 0 };
  if (!newSet && current[field] + delta > 99) return Promise.resolve(false);
  return optimistic({
    changes: editMatch(match.id, match.groupId || undefined, (m) => ({ ...m, sets: next(m.sets) })),
    write: () => incrementMatchScore(match.id, team, delta, newSet),
  });
}

export function setVote({
  matchId,
  groupId,
  voterPlayerId,
  votedForPlayerId,
  voteType,
}: {
  matchId: MatchId;
  groupId?: GroupId;
  voterPlayerId: PlayerId;
  /** Null takes the vote back. */
  votedForPlayerId: PlayerId | null;
  voteType: VoteType;
}) {
  const vote: MatchVote | null = votedForPlayerId
    ? { id: crypto.randomUUID(), matchId, voterPlayerId, votedForPlayerId, voteType, createdAt: now() }
    : null;
  const replace = (list: MatchVote[] | undefined) =>
    list && [
      ...list.filter((v) => !(v.matchId === matchId && v.voterPlayerId === voterPlayerId && v.voteType === voteType)),
      ...(vote ? [vote] : []),
    ];
  return optimistic({
    changes: [
      change<MatchVote[] | undefined>(keys.matchVotes(matchId), (list) => replace(list ?? [])),
      ...(groupId ? [change(keys.allMatchVotes(groupId), replace)] : []),
    ],
    write: () =>
      votedForPlayerId
        ? castMatchVote(matchId, voterPlayerId, votedForPlayerId, voteType)
        : removeMatchVote(matchId, voterPlayerId, voteType),
  });
}

/** Signs the player up or drops them out, at once on screen; the database decides who has a spot. */
export function setSignUp({
  scheduledMatchId,
  groupId,
  playerId,
  signedUp,
}: {
  scheduledMatchId: string;
  groupId: GroupId;
  playerId: PlayerId;
  signedUp: boolean;
}) {
  return optimistic({
    changes: [
      change<ScheduledMatch[] | undefined>(keys.upcomingMatches(groupId), (list) =>
        list?.map((match) => {
          if (match.id !== scheduledMatchId) return match;
          const others = [...match.players, ...match.waiting].filter((id) => id !== playerId);
          return withSignUps(match, signedUp ? [...others, playerId] : others);
        })),
    ],
    write: () => (signedUp ? signUpForMatch : dropOutOfMatch)(scheduledMatchId, playerId),
  });
}

export function cancelUpcomingMatch({ scheduledMatchId, groupId }: { scheduledMatchId: string; groupId: GroupId }) {
  return optimistic({
    changes: [withoutUpcoming(groupId, scheduledMatchId)],
    write: () => cancelScheduledMatch(scheduledMatchId),
  });
}
