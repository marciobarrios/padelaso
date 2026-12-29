import { toolAudit } from "./audit";
import type { CallToolResult, McpServer, ServerContext } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  addMatchEvents,
  createMatchRecord,
  getGroupCompetition,
  getGroupEventStats,
  getMatchDetail,
  getMemberGroup,
  getMemberGroupSettings,
  listAllGroupMatches,
  listGroupMatchesPage,
  listGroupPlayers,
  listMemberGroups,
  removeMatchEvent,
  updateMatch,
  type AddMatchEventsResult,
  type GroupCompetition,
  type CreateMatchResult,
  type MatchField,
  type RemoveMatchEventResult,
  type PlayerSummary,
  type UpdateMatchRequest,
  type UpdateMatchResult,
} from "@padelaso/data/queries";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import {
  getSetWins,
  MAX_RECORDED_EVENTS,
  MAX_RECORDED_SETS,
  MAX_SET_SCORE,
  validateMatchDraft,
  validateMatchSets,
  validateMatchTeams,
} from "@padelaso/domain/matches";
import {
  calculatePlayerStats,
  canonicalPairKey as pairKey,
  filterEventsToMatches,
  getGroupResults,
  getCountedMatches,
  getEventLeaderboards,
  getEventRecords,
  getHeadToHeadStats,
  getMvpRankings,
  getPairRivalries,
  getPairStats,
  getPartnerStats,
  getPlayerVersusStats,
  getRecentForm,
  MIN_MATCHES_FOR_RATE,
  sortPairStats,
  type PairOrder,
} from "@padelaso/domain/stats";
import type { Match, MatchEventType, StatsEvent, StatsVote } from "@padelaso/domain/types";
import { ELO_CALIBRATION_MATCHES, ELO_INITIAL_RATING, playerRatingHistory, ratingHistoriesByPlayer, type GroupElo } from "@padelaso/domain/elo";
import { eloLeaderboard, shownElo, shownEloChange } from "@padelaso/domain/elo-display";
import { getLocalDate, getSeasonKey, SEASON_MIN_MATCHES, seasonKeyOf, type SeasonStanding, type SeasonStandingsTable } from "@padelaso/domain/seasons";
import { buildSeasonOptions, defaultSeasonId, type GroupSeason, type GroupSeasons } from "@padelaso/domain/season-lifecycle";
import { getSeasonAwardState, SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import { seasonName, seasonStatusLabel } from "@padelaso/domain/season-copy";
import { awardName } from "@padelaso/domain/season-recap";
import type { WriteMessage } from "@padelaso/i18n/message";
import { getMessageWriter, writeSpanish } from "@/i18n/translator";
import { createUserSupabaseClient } from "@/lib/supabase-user";
import { mcpUserFrom } from "./auth";
import { toolLocale } from "./locale";

/** Read tools only read the caller's own groups, so all share these hints. */
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * Adds a match and never changes or removes existing data. Not idempotent: an
 * identical call after the duplicate window records a second match. Clients
 * ask the user to confirm non-read-only tools.
 */
const RECORDS_MATCH = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

/**
 * Adds events to a match and never changes or removes existing data. With the
 * required idempotency_key, repeating a call adds nothing more.
 */
const ADDS_EVENTS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * Removes one event, so it is destructive. Repeating a call removes nothing
 * more: the retry reports already_removed.
 */
const REMOVES_EVENT = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * Overwrites a match's teams, score, date or court: destructive, so clients
 * confirm it. With the required idempotency_key, repeating a call changes
 * nothing more.
 */
const CORRECTS_MATCH = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const MAX_PARTNERS = 5;
const MAX_RESULTS = 10;
const MAX_PAIRS = 5;
const MAX_RIVALRIES = 5;
const MAX_EVENT_LEADERS = 3;
const MAX_MVPS = 5;
const ELO_CHANGES_PAGE = 5;

const GROUP_NOT_FOUND = "Group not found. Use list_groups to see your groups.";

/** An expected failure the model can act on; its message is shown as-is. */
class ToolInputError extends Error {}

interface Caller {
  client: SupabaseClient;
  userId: string;
  /** Origin of the product app, for links. */
  appOrigin: string;
  /** Writes the domain's messages in the caller's language. */
  write: WriteMessage;
}

// ---------- Schemas ----------

const groupId = z.uuid().describe("Group ID from list_groups.");
const playerId = z.uuid().describe("Player ID from list_players.");
const matchId = z.uuid().describe("Match ID from list_matches.");

const group = z.object({ id: z.string(), name: z.string(), emoji: z.string() });
const player = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string(),
  isYou: z.boolean().describe("True for the player linked to the signed-in user."),
});
const teamMember = z.object({
  id: z.string(),
  name: z.string().nullable().describe("Null when the player was deleted."),
});
const team = z.object({ players: z.array(teamMember), setsWon: z.number() });
const match = z.object({
  id: z.string(),
  date: z.string().describe("ISO 8601 date and time the match was played."),
  court: z.number().nullable(),
  team1: team,
  team2: team,
  sets: z.array(z.object({ team1: z.number(), team2: z.number() })),
  winner: z.enum(["team1", "team2"]).nullable().describe("Null for ties and unfinished matches."),
  finished: z.boolean().describe(
    "False while the match is being scored live: it counts for stats, season points and Elo only once finished. " +
    "It finishes when someone ends it, when another match with any of its players starts, or after 2 hours without a score change.",
  ),
});

const score = z.number().int().min(0).max(MAX_SET_SCORE);
// Tool descriptions are built as the module loads, before any caller is known.
const recordableEvents = EVENT_CONFIGS.map((e) => `${e.type} (${writeSpanish(e.label)})`).join(", ");
const savedEvent = z.object({
  player: teamMember,
  type: z.string(),
  label: z.string().describe("Display name of the event in Padelaso."),
});
const identifiedEvent = savedEvent.extend({
  id: z.string().describe("Event ID, to name this exact event in a later correction."),
});
const matchVersion = z.number().describe(
  "Changes whenever the match or its events change. Pass it to edit tools so a stale read is refused.");
const playedAt = z.iso.datetime({ offset: true });
/** update_match's field names, as the tool's input calls them. */
const correctable = z.enum(["team1", "team2", "sets", "played_at", "court"]);
const statsPeriod = z.string()
  .regex(/^(all|\d{4}|\d{4}-Q[1-4])$/, "A period is all, a year such as 2026, or a season such as 2026-Q4.")
  .default("all")
  .describe("Period: all (every finished match), a year such as 2026, or a season such as 2026-Q4 (a calendar quarter, " +
    "as on the stats page's Temporada tab). Years and seasons follow the group's time zone.");
const periodOut = z.string().describe("The period asked: all, a year such as 2026, or a season such as 2026-Q4.");
const record = {
  matches: z.number(),
  wins: z.number(),
  losses: z.number(),
  winRate: z.number().describe("wins / matches, from 0 to 1."),
};
const pairRecord = {
  matches: z.number().describe("Decided matches the pair played together; ties are left out."),
  wins: z.number(),
  losses: z.number(),
  winRate: z.number().describe("wins / matches, from 0 to 1."),
  currentStreak: z.number().describe("Positive for consecutive wins, negative for consecutive losses."),
};
const rivalry = z.object({
  pair1: z.array(teamMember),
  pair2: z.array(teamMember),
  matches: z.number().describe("Decided matches between these exact pairs."),
  pair1Wins: z.number(),
  pair2Wins: z.number(),
});
const page = {
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().min(0).max(10_000).default(0).describe("nextOffset from the previous page."),
};
const nextOffset = z.number().nullable().describe("Pass as offset to get the next page; null when there is none.");
const seasonId = z.string().regex(/^\d{4}-Q[1-4]$/, "A season ID is a year and quarter, such as 2026-Q4.");
const seasonStatus = z.enum(["active", "closing", "closed"]).describe(
  "active: the current quarter. closing: the quarter just ended, during its 7 grace days, when matches played in it " +
  "and recorded late still count. closed: final.");
const seasonSummary = z.object({
  id: z.string().describe("Season ID: year and quarter, e.g. 2026-Q4."),
  name: z.string().describe("Spanish name to show, e.g. «Temporada T4 2026»."),
  status: seasonStatus,
  statusLabel: z.string().describe("Spanish status to show: «En curso», «En cierre» or «Cerrada»."),
  startsOn: z.string().describe("First day, YYYY-MM-DD, in the group's time zone."),
  endsOn: z.string().describe("Last day, YYYY-MM-DD, in the group's time zone."),
});
const seasonStanding = {
  rank: z.number().describe("1-based; tied players share a rank. Order: points, then wins, then game difference."),
  points: z.number().describe(
    "Season points («Puntos de temporada»): 3 per win, 2 per draw and 1 per loss in this season only. Not the Elo rating."),
  matches: z.number(),
  wins: z.number(),
  draws: z.number(),
  losses: z.number(),
  gameDifference: z.number().describe("Games won minus games lost in the season."),
};
const shownRating = z.number().describe(
  "Elo rating («Nivel Elo»), a whole number. Starts at 1500, never resets and counts every season. Not season points.");
const newEvents = z.array(z.object({
  player_id: playerId.describe("One of the four match players."),
  type: z.enum(EVENT_CONFIGS.map((e) => e.type)),
}));

const outputs = {
  list_groups: z.object({ groups: z.array(group) }),
  list_players: z.object({ group, players: z.array(player) }),
  list_matches: z.object({
    group,
    matches: z.array(match),
    nextOffset: z.number().nullable().describe("Pass as offset to get older matches; null when there are none."),
  }),
  get_player_stats: z.object({
    group,
    player,
    matches: z.number(),
    wins: z.number(),
    losses: z.number(),
    undecided: z.number().describe("Matches finished without a winner, such as ties: counted in matches but not in wins or losses."),
    winRate: z.number().describe("wins / matches, from 0 to 1."),
    currentStreak: z.number().describe("Positive for consecutive wins, negative for consecutive losses."),
    bestStreak: z.number(),
    recentForm: z.array(z.enum(["W", "L"])).describe("Last decided results among the five most recent matches, oldest first."),
    partners: z.array(z.object({
      id: z.string(),
      name: z.string().nullable(),
      matches: z.number(),
      wins: z.number(),
      winRate: z.number(),
    })).describe(`Most frequent partners, up to ${MAX_PARTNERS}.`),
    elo: z.object({
      rating: shownRating,
      provisional: z.boolean().describe(
        `«Nivel en calibración»: fewer than ${ELO_CALIBRATION_MATCHES} rated matches, so the rating still adjusts faster ` +
        "to find the player's level. Explain it in words; never quote adjustment-factor numbers."),
      matches: z.number().describe("Rated matches: finished two-against-two matches with a scored set, in every season."),
      highest: z.number().describe("Highest rating the player has reached."),
      recentChanges: z.array(z.object({
        matchId: z.string(),
        date: z.string().describe("ISO 8601 date and time the match was played."),
        result: z.enum(["win", "draw", "loss"]),
        change: z.number().describe("Rating change («Variación de Elo»): rating after the match minus before."),
        rating: z.number().describe("Rating after the match."),
      })).describe(`Rated matches, newest first: the latest ${ELO_CHANGES_PAGE} unless elo_limit and elo_offset ask for others.`),
      nextOffset: nextOffset.describe("Pass as elo_offset to get older rating changes; null when there are none."),
    }).nullable().describe("The player's Elo rating; null before their first rated match."),
    season: seasonSummary.extend(seasonStanding).nullable().describe(
      "The player's place in the current season; use get_season_standings for the whole table and past seasons. " +
      "Null when the group turned seasons off or the player has no match in the current season."),
  }),
  get_group_stats: z.object({
    group,
    period: periodOut,
    matches: z.number().describe("Finished matches played in the period."),
    results: z.object({
      players: z.number().describe("Players with at least one match in the period."),
      top: z.array(z.object({
        id: z.string(),
        name: z.string(),
        ...record,
        undecided: z.number().describe("Matches finished without a winner, such as ties: counted in matches but not in wins or losses."),
        currentStreak: z.number().describe("Positive for consecutive wins, negative for consecutive losses."),
      })).describe(
        `Up to ${MAX_RESULTS} players, most matches played first, as the stats page's «Resultados». ` +
        "A record, not a ranking: winRate ignores partner and opponent strength, so never call it a level " +
        "or a position; use get_elo_ratings to compare levels."),
    }),
    pairs: z.object({
      by: z.enum(["matches", "winRate"]),
      minimumMatches: z.number().nullable().describe("Matches a pair needs to be listed when ordered by winRate; null otherwise."),
      total: z.number().describe("Pairs that meet the order's conditions."),
      top: z.array(z.object({ players: z.array(teamMember), ...pairRecord })).describe(`Up to ${MAX_PAIRS}.`),
    }),
    rivalries: z.object({
      total: z.number().describe("Distinct pair-against-pair matchups with a decided match."),
      top: z.array(rivalry).describe(`The ${MAX_RIVALRIES} most played.`),
    }),
    events: z.object({
      total: z.number().describe("Events recorded in the period's matches."),
      minimumMatches: z.number().describe("Matches a player needs for a per-match rate to count (eligible)."),
      leaderboards: z.array(z.object({
        type: z.string(),
        label: z.string().describe("Display name of the event in Padelaso."),
        total: z.number(),
        leaders: z.array(z.object({
          player: teamMember,
          count: z.number(),
          matchesPlayed: z.number().describe("The player's matches in the period."),
          perMatch: z.number().describe("count / matchesPlayed."),
          eligible: z.boolean().describe("True with at least minimumMatches matches; eligible players rank first."),
        })).describe(`Up to ${MAX_EVENT_LEADERS}, ordered as on the stats page: eligible first, then by perMatch, then by count.`),
        record: z.object({
          player: teamMember,
          count: z.number().describe("The most of this event by one player in one match."),
          matchId: z.string(),
          date: z.string().describe("ISO 8601 date and time of that match."),
        }).nullable(),
      })).describe("Every event type recorded in the period, most recorded first."),
    }),
    mvp: z.object({
      period: z.literal("all").describe("MVP votes are always counted for all time, as on the stats page, whatever the period."),
      votes: z.number().describe("MVP votes cast in the group's finished matches. Play-of-the-match votes are not counted."),
      top: z.array(z.object({ player: teamMember, votes: z.number() })).describe(`Up to ${MAX_MVPS}, most voted first.`),
    }),
  }),
  compare_players: z.object({
    group,
    period: periodOut,
    players: z.array(player.extend({
      ...record,
      undecided: z.number().describe("Matches finished without a winner, such as ties: counted in matches but not in wins or losses."),
    })).describe("Each player's own record in the period, in the order asked."),
    together: z.object(pairRecord).describe("Their record as partners."),
    against: z.object({
      matches: z.number().describe("Decided matches on opposite teams, whoever their partners were."),
      player1Wins: z.number().describe("Won by the first player's team."),
      player2Wins: z.number().describe("Won by the second player's team."),
    }),
  }),
  get_pair_stats: z.object({
    group,
    period: periodOut,
    players: z.array(player),
    ...pairRecord,
    rivalries: z.object({
      total: z.number().describe("Distinct opposing pairs this pair has a decided match against."),
      top: z.array(z.object({
        opponents: z.array(teamMember),
        matches: z.number(),
        wins: z.number().describe("Won by this pair."),
        losses: z.number(),
      })).describe(`The ${MAX_RIVALRIES} most played.`),
    }),
  }),
  get_season_standings: z.object({
    group,
    season: seasonSummary.extend({
      timezone: z.string().describe("The group's IANA time zone: seasons are calendar quarters in it."),
      retroactive: z.boolean().describe("True when the season was created after it ended, so its awards were granted retroactively."),
      correctedAt: z.string().nullable().describe(
        "ISO 8601 time a late correction last changed this ended season's standings («Corregido el …»); null if never."),
    }),
    seasons: z.array(seasonSummary.extend({
      hasMatches: z.boolean().describe("False for a season nobody has played in yet, such as a quarter that just started."),
    })).describe("The group's seasons, newest first, from the first with a match. The current one is always listed."),
    standings: z.object({
      minimumMatches: z.number().describe("Matches a player needs in the season to be champion or on the podium."),
      total: z.number().describe(
        "Players with at least one match in the season. 0 before the season's first match: everyone is on 0 points, unranked."),
      players: z.array(z.object({
        ...seasonStanding,
        player: teamMember,
        isYou: z.boolean().describe("True for the player linked to the signed-in user."),
        meetsMinimum: z.boolean().describe("True with at least minimumMatches matches in the season."),
        elo: shownRating.nullable().describe(
          "The player's current Elo rating («Nivel Elo»), shown beside the table but not part of it. A deleted player keeps " +
          "the rating they had. Null without a rated match."),
      })),
      nextOffset,
    }),
    awards: z.array(z.object({
      award: z.enum(SEASON_AWARD_TYPES),
      name: z.string().describe("Spanish name to show, e.g. «Campeón de la temporada»."),
      player: teamMember,
      state: z.enum(["live", "final"]).describe(
        "live: can still change hands while the season is open («Logro»). final: settled («Trofeo»)."),
      weekStart: z.string().nullable().describe("Monday (YYYY-MM-DD) of the week, for unbeaten_week; otherwise null."),
      evidence: z.record(z.string(), z.unknown()).describe(
        "Why the player holds it: rank and points, matches, the group goal met, a streak, an Elo gain, a match or partners. " +
        "IDs are this group's players and matches."),
    })).describe(
      "Every award of the season: champion, podium, then the rest. Ties repeat the award for each holder; " +
      "an award nobody earned is absent. Awards never add points."),
  }),
  get_elo_ratings: z.object({
    group,
    initialRating: z.number().describe("Every player's rating before their first rated match."),
    calibrationMatches: z.number().describe(
      "Rated matches a player needs to finish calibration («Nivel en calibración»); until then their rating moves faster."),
    ratedPlayers: z.number().describe("Players with at least one rated match."),
    players: z.array(z.object({
      position: z.number().nullable().describe(
        "1-based, highest rating first, among players who finished calibration; null while in calibration, " +
        "as the stats page lists them unranked after the rest."),
      player: teamMember,
      isYou: z.boolean().describe("True for the player linked to the signed-in user."),
      rating: shownRating,
      provisional: z.boolean().describe("«Nivel en calibración»: still in their first rated matches."),
      matches: z.number().describe("Rated matches: finished two-against-two matches with a scored set, in every season."),
      lastChange: z.number().describe("Rating change («Variación de Elo») in their latest rated match."),
    })),
    nextOffset,
  }),
  create_match: z.object({
    status: z.enum(["created", "replayed", "duplicate"]).describe(
      "created: saved now. replayed: this idempotency_key had already saved this match. " +
      "duplicate: an identical match was recorded minutes ago, so no new one was created."),
    message: z.string().describe("What happened, to tell the user."),
    group,
    match,
    events: z.array(savedEvent),
    url: z.string().describe("Link to the match in Padelaso."),
  }),
  get_match: z.object({
    group,
    match,
    events: z.array(identifiedEvent).describe("Every recorded event, in the order it was recorded."),
    version: matchVersion,
    url: z.string().describe("Link to the match in Padelaso."),
  }),
  add_match_events: z.object({
    status: z.enum(["added", "replayed"]).describe(
      "added: saved now. replayed: this idempotency_key had already added these events, so nothing new was added."),
    message: z.string().describe("What happened, to tell the user."),
    group,
    match,
    added: z.array(identifiedEvent).describe("The events this request added, in order."),
    events: z.array(identifiedEvent).describe("Every event of the match now, in the order it was recorded."),
    version: matchVersion,
    url: z.string().describe("Link to the match in Padelaso."),
  }),
  remove_match_event: z.object({
    status: z.enum(["removed", "already_removed"]).describe(
      "removed: removed now. already_removed: an earlier identical request had already removed it, so nothing changed."),
    message: z.string().describe("What happened, to tell the user."),
    group,
    match,
    removed: identifiedEvent.describe("The event that was removed."),
    events: z.array(identifiedEvent).describe("Every event of the match now, in the order it was recorded."),
    version: matchVersion,
    url: z.string().describe("Link to the match in Padelaso."),
  }),
  update_match: z.object({
    status: z.enum(["updated", "unchanged", "replayed"]).describe(
      "updated: saved now. unchanged: the match already had these values, so nothing changed. " +
      "replayed: this idempotency_key had already made this correction, so nothing more changed."),
    message: z.string().describe("What happened, to tell the user."),
    changed: z.array(correctable).describe("The fields this request changed."),
    group,
    match,
    events: z.array(identifiedEvent).describe("Every event of the match, unchanged by this tool."),
    version: matchVersion,
    url: z.string().describe("Link to the match in Padelaso."),
  }),
};

// ---------- Projections ----------

const round = (value: number) => Math.round(value * 1000) / 1000;

function toPlayer(p: PlayerSummary, userId: string): z.infer<typeof player> {
  return { id: p.id, name: p.name, emoji: p.emoji, isYou: p.userId === userId };
}

function toMatch(m: Match, names: Map<string, string>): z.infer<typeof match> {
  const { team1Wins, team2Wins } = getSetWins(m.sets);
  const members = (ids: string[]) => ids.map((id) => ({ id, name: names.get(id) ?? null }));
  const finished = m.finishedAt !== null;
  return {
    id: m.id,
    date: new Date(m.date).toISOString(),
    court: m.courtNumber ?? null,
    team1: { players: members(m.team1), setsWon: team1Wins },
    team2: { players: members(m.team2), setsWon: team2Wins },
    sets: m.sets.map((s) => ({ team1: s.team1Score, team2: s.team2Score })),
    winner: !finished || team1Wins === team2Wins ? null : team1Wins > team2Wins ? "team1" : "team2",
    finished,
  };
}

/** Accent- and case-insensitive, so "jose" finds "José". */
const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

// ---------- Tool bodies ----------

async function requireGroup(caller: Caller, id: string) {
  const found = await getMemberGroup(caller.client, id);
  // RLS hides groups the caller is not in, so "missing" and "forbidden" look the same.
  if (!found) throw new ToolInputError(GROUP_NOT_FOUND);
  return found;
}

function requirePlayer(players: PlayerSummary[], id: string) {
  const found = players.find((p) => p.id === id);
  if (!found) throw new ToolInputError("Player not found in this group. Use list_players to find player IDs.");
  return found;
}

type Rejection = Extract<CreateMatchResult, { status: "rejected" }>;

/** Guidance for the model, replacing the database's terser messages. */
const REJECTION_HINTS: Partial<Record<Rejection["code"], string>> = {
  GROUP_NOT_FOUND,
  PLAYER_NOT_IN_GROUP: "Some players are not in this group. Use list_players to find player IDs.",
  INVALID_DATE: "The match date is invalid: it must be within the last year and not in the future. Check the date and time zone with the user.",
  IDEMPOTENCY_KEY_REUSED: "This idempotency_key was already used for a different match. Use a new key for each new match.",
  BUSY: "Padelaso is saving another match for this group. Try again in a moment.",
};

const NOTHING_SAVED = " Nothing was saved.";

function savedMessage(result: Exclude<CreateMatchResult, Rejection>) {
  switch (result.status) {
    case "created":
      return "Match saved.";
    case "replayed":
      return "This match was already saved by an earlier call with the same idempotency_key. No new match was created.";
    case "duplicate": {
      const minutes = Math.max(1, Math.round((Date.now() - Date.parse(result.match.createdAt)) / 60_000));
      return `An identical match (same group, teams and score) was recorded ${minutes} min ago, so no new match was created. ` +
        "This is usually a retry. If the user confirms it was a separate match with the same result, record it again in 15 minutes.";
    }
  }
}

async function createMatch(caller: Caller, args: {
  group_id: string;
  team1: string[];
  team2: string[];
  sets: { team1: number; team2: number }[];
  played_at?: string;
  court?: number;
  events?: { player_id: string; type: MatchEventType }[];
  idempotency_key?: string;
}) {
  const [found, players] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
  ]);
  const names = new Map(players.map((p) => [p.id, p.name]));
  const sets = args.sets.map((s) => ({ team1Score: s.team1, team2Score: s.team2 }));
  const events = (args.events ?? []).map((e) => ({ playerId: e.player_id, type: e.type }));

  // Checked here for clear messages; create_match checks everything again.
  const issue = validateMatchDraft({ team1: args.team1, team2: args.team2, sets, events });
  if (issue) throw new ToolInputError(issue.message + NOTHING_SAVED);
  const unknown = [...args.team1, ...args.team2].filter((id) => !names.has(id));
  if (unknown.length > 0) {
    throw new ToolInputError(
      `These IDs are not players of ${found.name}: ${unknown.join(", ")}. Use list_players to find player IDs, ` +
      "and ask the user when a name matches several players or none." + NOTHING_SAVED);
  }

  const result = await createMatchRecord(caller.client, {
    groupId: found.id,
    team1: args.team1,
    team2: args.team2,
    sets,
    date: args.played_at ? new Date(args.played_at).toISOString() : undefined,
    courtNumber: args.court,
    events,
    idempotencyKey: args.idempotency_key,
  });
  if (result.status === "rejected") {
    // The token was verified moments ago, so this is a server fault, not bad input.
    if (result.code === "AUTH_REQUIRED") throw new Error("create_match saw no user");
    throw new ToolInputError((REJECTION_HINTS[result.code] ?? result.message) + NOTHING_SAVED);
  }

  const saved = result.match;
  return {
    status: result.status,
    message: savedMessage(result),
    group: found,
    match: toMatch(saved, names),
    events: result.events.map((e) => ({
      player: { id: e.playerId, name: names.get(e.playerId) ?? null },
      type: e.type,
      label: caller.write(getEventConfig(e.type as MatchEventType).label),
    })),
    url: `${caller.appOrigin}/matches/${saved.id}`,
  };
}

async function getMatch(caller: Caller, args: { group_id: string; match_id: string }) {
  const [found, players, result] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
    getMatchDetail(caller.client, args.group_id, args.match_id),
  ]);
  if (result.status === "rejected") {
    // The token was verified moments ago, so this is a server fault, not bad input.
    if (result.code === "AUTH_REQUIRED") throw new Error("get_match_detail saw no user");
    throw new ToolInputError("Match not found in this group. Use list_matches to find match IDs.");
  }
  const names = new Map(players.map((p) => [p.id, p.name]));
  return {
    group: found,
    match: toMatch(result.match, names),
    events: result.events.map((e) => ({
      id: e.id,
      player: { id: e.playerId, name: names.get(e.playerId) ?? null },
      type: e.type,
      label: caller.write(getEventConfig(e.type as MatchEventType).label),
    })),
    version: result.version,
    url: `${caller.appOrigin}/matches/${result.match.id}`,
  };
}

type EventsRejection = Extract<AddMatchEventsResult, { status: "rejected" }>;

const EVENTS_REJECTION_HINTS: Partial<Record<EventsRejection["code"], string>> = {
  MATCH_NOT_FOUND: "Match not found in this group. Use list_matches to find match IDs.",
  INVALID_EVENTS: "Every event must be for one of the match's four players and a current event type. " +
    "Use get_match to see the match's players.",
  IDEMPOTENCY_KEY_REUSED: "This idempotency_key was already used for a different request. Use a new key for each new request.",
  BUSY: "Padelaso is saving another change to this match. Try again in a moment with the same idempotency_key.",
};

async function addEvents(caller: Caller, args: {
  group_id: string;
  match_id: string;
  events: { player_id: string; type: MatchEventType }[];
  idempotency_key: string;
}) {
  const [found, players] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
  ]);
  const result = await addMatchEvents(caller.client, {
    groupId: found.id,
    matchId: args.match_id,
    events: args.events.map((e) => ({ playerId: e.player_id, type: e.type })),
    idempotencyKey: args.idempotency_key,
  });
  if (result.status === "rejected") {
    // The token was verified moments ago, so this is a server fault, not bad input.
    if (result.code === "AUTH_REQUIRED") throw new Error("add_match_events saw no user");
    throw new ToolInputError((EVENTS_REJECTION_HINTS[result.code] ?? result.message) + NOTHING_SAVED);
  }

  const names = new Map(players.map((p) => [p.id, p.name]));
  const events = result.events.map((e) => ({
    id: e.id,
    player: { id: e.playerId, name: names.get(e.playerId) ?? null },
    type: e.type,
    label: caller.write(getEventConfig(e.type as MatchEventType).label),
  }));
  const added = new Set(result.addedEventIds);
  return {
    status: result.status,
    message: result.status === "added"
      ? `${result.addedEventIds.length === 1 ? "1 event" : `${result.addedEventIds.length} events`} added.`
      : "These events were already added by an earlier call with the same idempotency_key. Nothing new was added.",
    group: found,
    match: toMatch(result.match, names),
    // A replay names the events the first call added that still exist.
    added: events.filter((e) => added.has(e.id)),
    events,
    version: result.version,
    url: `${caller.appOrigin}/matches/${result.match.id}`,
  };
}

type RemovalRejection = Extract<RemoveMatchEventResult, { status: "rejected" }>;

const REMOVAL_REJECTION_HINTS: Partial<Record<RemovalRejection["code"], string>> = {
  MATCH_NOT_FOUND: "Match not found in this group. Use list_matches to find match IDs.",
  EVENT_NOT_FOUND: "Event not found in this match. Use get_match to see the match's events and their IDs.",
  STALE_VERSION: "The match changed since you read it. Call get_match again, check the event with the user " +
    "against the current events, and retry with the new version only if they still want it removed.",
  BUSY: "Padelaso is saving another change to this match. Try again in a moment.",
};

const NOTHING_REMOVED = " Nothing was removed.";

async function removeEvent(caller: Caller, args: {
  group_id: string;
  match_id: string;
  event_id: string;
  expected_version: number;
}) {
  const [found, players] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
  ]);
  const result = await removeMatchEvent(caller.client, {
    groupId: found.id,
    matchId: args.match_id,
    eventId: args.event_id,
    expectedVersion: args.expected_version,
  });
  if (result.status === "rejected") {
    // The token was verified moments ago, so this is a server fault, not bad input.
    if (result.code === "AUTH_REQUIRED") throw new Error("remove_match_event saw no user");
    throw new ToolInputError((REMOVAL_REJECTION_HINTS[result.code] ?? result.message) + NOTHING_REMOVED);
  }

  const names = new Map(players.map((p) => [p.id, p.name]));
  const toEvent = (e: { id: string; playerId: string; type: string }) => ({
    id: e.id,
    player: { id: e.playerId, name: names.get(e.playerId) ?? null },
    type: e.type,
    label: caller.write(getEventConfig(e.type as MatchEventType).label),
  });
  return {
    status: result.status,
    message: result.status === "removed"
      ? "Event removed."
      : "This event had already been removed by an earlier identical request. Nothing changed.",
    group: found,
    match: toMatch(result.match, names),
    removed: toEvent(result.removedEvent),
    events: result.events.map(toEvent),
    version: result.version,
    url: `${caller.appOrigin}/matches/${result.match.id}`,
  };
}

type UpdateRejection = Extract<UpdateMatchResult, { status: "rejected" }>;

const UPDATE_REJECTION_HINTS: Partial<Record<UpdateRejection["code"], string>> = {
  MATCH_NOT_FOUND: "Match not found in this group. Use list_matches to find match IDs.",
  INVALID_DATE: REJECTION_HINTS.INVALID_DATE,
  IDEMPOTENCY_KEY_REUSED: "This idempotency_key was already used for a different request. Use a new key for each new request.",
  BUSY: "Padelaso is saving another change to this match. Try again in a moment with the same idempotency_key.",
};

const FIELD_NAMES: Record<MatchField, z.infer<typeof correctable>> = {
  team1: "team1", team2: "team2", sets: "sets", date: "played_at", courtNumber: "court",
};

function updateRejection(result: UpdateRejection, names: Map<string, string>, groupName: string) {
  const who = (ids: string[] = []) => ids.map((id) => names.get(id) ?? id).join(", ");
  switch (result.code) {
    case "PLAYER_NOT_IN_GROUP":
      return `These IDs can't play in this match: ${result.playerIds?.join(", ")}. They are not players of ${groupName}, ` +
        "or they are deleted players, who can only stay on the team they played for. " +
        "Use list_players to find player IDs, and ask the user when a name matches several players or none.";
    case "STALE_VERSION":
      return `The match changed since it was read (it is now at version ${result.version}). ` +
        "Read it again with get_match, show the user what it holds now, confirm the correction again, " +
        "and retry with the new version and a new idempotency_key.";
    case "PLAYER_HAS_EVENTS":
      return `These players would leave the match but still have events in it: ${who(result.playerIds)}. ` +
        "Ask the user whether to keep them in the match or to remove their events first.";
    default:
      return UPDATE_REJECTION_HINTS[result.code] ?? result.message;
  }
}

const listFields = (fields: string[]) => fields.join(", ").replace(/, ([^,]*)$/, " and $1");

async function correctMatch(caller: Caller, args: {
  group_id: string;
  match_id: string;
  expected_version: number;
  patch: {
    team1?: string[];
    team2?: string[];
    sets?: { team1: number; team2: number }[];
    played_at?: string;
    court?: number | null;
  };
  idempotency_key: string;
}) {
  const [found, players] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
  ]);
  const names = new Map(players.map((p) => [p.id, p.name]));
  const { team1, team2, sets, played_at, court } = args.patch;

  // Checked here for clear messages; update_match checks everything again.
  const patch: UpdateMatchRequest["patch"] = {};
  if (team1 || team2) {
    if (!team1 || !team2) {
      throw new ToolInputError("Give both teams when changing players, even if one stays the same." + NOTHING_SAVED);
    }
    const issue = validateMatchTeams(team1, team2);
    if (issue) throw new ToolInputError(issue.message + NOTHING_SAVED);
    // Membership is left to update_match: list_players hides deleted players,
    // who may still stay on the team they played for.
    Object.assign(patch, { team1, team2 });
  }
  if (sets) {
    patch.sets = sets.map((s) => ({ team1Score: s.team1, team2Score: s.team2 }));
    const issue = validateMatchSets(patch.sets);
    if (issue) throw new ToolInputError(issue.message + NOTHING_SAVED);
  }
  if (played_at) patch.date = new Date(played_at).toISOString();
  if (court !== undefined) patch.courtNumber = court;
  if (Object.keys(patch).length === 0) {
    throw new ToolInputError("The patch has nothing to change: give at least one of team1 and team2, sets, played_at or court." +
      NOTHING_SAVED);
  }

  const result = await updateMatch(caller.client, {
    groupId: found.id,
    matchId: args.match_id,
    expectedVersion: args.expected_version,
    patch,
    idempotencyKey: args.idempotency_key,
  });
  if (result.status === "rejected") {
    // The token was verified moments ago, so this is a server fault, not bad input.
    if (result.code === "AUTH_REQUIRED") throw new Error("update_match saw no user");
    throw new ToolInputError(updateRejection(result, names, found.name) + NOTHING_SAVED);
  }

  const changed = result.changed.map((field) => FIELD_NAMES[field]);
  return {
    status: result.status,
    message: result.status === "updated"
      ? `Match corrected: ${listFields(changed)} changed.`
      : result.status === "unchanged"
        ? "The match already had these values. Nothing changed."
        : "This correction was already saved by an earlier call with the same idempotency_key. Nothing more changed.",
    changed,
    group: found,
    match: toMatch(result.match, names),
    events: result.events.map((e) => ({
      id: e.id,
      player: { id: e.playerId, name: names.get(e.playerId) ?? null },
      type: e.type,
      label: caller.write(getEventConfig(e.type as MatchEventType).label),
    })),
    version: result.version,
    url: `${caller.appOrigin}/matches/${result.match.id}`,
  };
}

async function listGroups(caller: Caller) {
  return { groups: await listMemberGroups(caller.client) };
}

async function listPlayers(caller: Caller, args: { group_id: string; name?: string }) {
  const [found, players] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
  ]);
  const needle = args.name ? fold(args.name) : "";
  return {
    group: found,
    players: players.filter((p) => fold(p.name).includes(needle)).map((p) => toPlayer(p, caller.userId)),
  };
}

async function listMatches(caller: Caller,
  args: { group_id: string; player_id?: string; limit: number; offset: number }) {
  const [found, players, page] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
    listGroupMatchesPage(caller.client, args.group_id, {
      playerId: args.player_id, limit: args.limit, offset: args.offset,
    }),
  ]);
  if (args.player_id) requirePlayer(players, args.player_id);
  const names = new Map(players.map((p) => [p.id, p.name]));
  return {
    group: found,
    matches: page.matches.map((m) => toMatch(m, names)),
    nextOffset: page.hasMore ? args.offset + args.limit : null,
  };
}

/** The matches every stats tool counts, as the stats page does. */
async function listCountedMatches(caller: Caller, groupId: string) {
  return getCountedMatches(await listAllGroupMatches(caller.client, groupId));
}

async function getPlayerStats(caller: Caller,
  args: { group_id: string; player_id: string; elo_limit: number; elo_offset: number }) {
  const [found, players, matches, competition] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
    listCountedMatches(caller, args.group_id),
    readCompetition(caller, args.group_id),
  ]);
  const subject = requirePlayer(players, args.player_id);
  const names = new Map(players.map((p) => [p.id, p.name]));
  const stats = calculatePlayerStats(subject.id, matches);

  return {
    group: found,
    player: toPlayer(subject, caller.userId),
    matches: stats.matches,
    wins: stats.wins,
    losses: stats.losses,
    undecided: stats.matches - stats.wins - stats.losses,
    winRate: round(stats.winRate),
    currentStreak: stats.currentStreak,
    bestStreak: stats.bestStreak,
    recentForm: getRecentForm(subject.id, matches),
    partners: getPartnerStats(subject.id, matches).slice(0, MAX_PARTNERS).map((p) => ({
      id: p.partnerId,
      name: names.get(p.partnerId) ?? null,
      matches: p.matches,
      wins: p.wins,
      winRate: round(p.winRate),
    })),
    elo: playerElo(competition.elo, subject.id, { limit: args.elo_limit, offset: args.elo_offset }),
    season: currentSeasonStanding(competition, subject.id, caller.write),
  };
}

// ---------- Seasons, Elo and awards (MAR-245) ----------

/** The group's players for output: names (null once deleted) and the caller's own player. */
function roster(players: PlayerSummary[], userId: string) {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const mine = new Set(players.filter((p) => p.userId === userId).map((p) => p.id));
  const member: Member = (id) => ({ id, name: names.get(id) ?? null });
  return { names, member, isYou: (id: string) => mine.has(id) };
}

/** A membership-checked group read's result, or the tool error for a group the caller can't see. */
function requireFound<T extends { status: string; code?: string }>(result: T, rpc: string): Exclude<T, { status: "rejected" }> {
  if (result.status !== "rejected") return result as Exclude<T, { status: "rejected" }>;
  // The token was verified moments ago, so this is a server fault, not bad input.
  if (result.code === "AUTH_REQUIRED") throw new Error(`${rpc} saw no user`);
  throw new ToolInputError(GROUP_NOT_FOUND);
}

/** The group's seasons, Elo, standings and awards, as the apps read them. */
async function readCompetition(caller: Caller, groupId: string): Promise<GroupCompetition> {
  return requireFound(await getGroupCompetition(caller.client, groupId), "get_group_competition");
}

function playerElo(elo: GroupElo, playerId: string, changes: { limit: number; offset: number }) {
  const rating = elo.ratings.find((r) => r.playerId === playerId);
  if (!rating) return null;
  const history = playerRatingHistory(elo.events, playerId);
  const { items, nextOffset } = pageOf([...history].reverse(), changes);
  return {
    rating: shownElo(rating.rating),
    provisional: rating.provisional,
    matches: rating.matches,
    highest: shownElo(Math.max(...history.map((e) => e.ratingAfter))),
    recentChanges: items.map((e) => ({
      matchId: e.matchId,
      date: new Date(e.playedAt).toISOString(),
      result: e.result,
      change: shownEloChange(e),
      rating: shownElo(e.ratingAfter),
    })),
    nextOffset,
  };
}

const standingsOf = (tables: SeasonStandingsTable[], season: GroupSeason) =>
  tables.find((t) => t.season === seasonKeyOf(season))?.standings ?? [];

const toSeasonStanding = (s: SeasonStanding) => ({
  rank: s.rank, points: s.points, matches: s.matches, wins: s.wins, draws: s.draws, losses: s.losses,
  gameDifference: s.gameDifference,
});

function toSeasonSummary(season: GroupSeason, write: WriteMessage) {
  return {
    id: seasonKeyOf(season),
    name: write(seasonName(season)),
    status: season.status,
    statusLabel: write(seasonStatusLabel(season.status)),
    startsOn: season.startsOn,
    endsOn: season.endsOn,
  };
}

function currentSeasonStanding({ seasons, standings }: GroupCompetition, playerId: string, write: WriteMessage) {
  // The web hides seasons when the group turned them off.
  const current = seasons.seasonsEnabled ? seasons.seasons.find((s) => s.status === "active") : undefined;
  const standing = current && standingsOf(standings, current).find((s) => s.playerId === playerId);
  if (!current || !standing) return null;
  return { ...toSeasonSummary(current, write), ...toSeasonStanding(standing) };
}

/** The asked season among those the stats page lets you pick, or the one it opens on. */
function pickSeason(groupName: string, seasons: GroupSeasons, tables: SeasonStandingsTable[], asked?: string) {
  const options = buildSeasonOptions(seasons, tables);
  const selectable = options.filter((o) => o.selectable).map((o) => o.season);
  const season = asked === undefined
    ? selectable.find((s) => s.id === defaultSeasonId(options))
    : selectable.find((s) => seasonKeyOf(s) === asked);
  if (season) return { season, options };
  if (asked === undefined || selectable.length === 0) {
    throw new ToolInputError(`${groupName} has no seasons yet: the first finished match starts one.`);
  }
  throw new ToolInputError(`Season ${asked} not found in ${groupName}. Its seasons are ${selectable.map(seasonKeyOf).join(", ")}.`);
}

function pageOf<T>(items: T[], { limit, offset }: { limit: number; offset: number }) {
  return { items: items.slice(offset, offset + limit), nextOffset: offset + limit < items.length ? offset + limit : null };
}

async function getSeasonStandings(caller: Caller,
  args: { group_id: string; season?: string; limit: number; offset: number }) {
  const [found, players, { seasons, elo, standings, awards }] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
    readCompetition(caller, args.group_id),
  ]);
  if (!seasons.seasonsEnabled) {
    throw new ToolInputError(`${found.name} has quarterly seasons turned off, so it has no season standings or awards. ` +
      "Elo ratings (get_elo_ratings) and the other stats still work.");
  }
  const { season, options } = pickSeason(found.name, seasons, standings, args.season);
  const key = seasonKeyOf(season);
  const { member, isYou } = roster(players, caller.userId);
  // As the season table: a deleted player's placeholder keeps its rating.
  const ratings = new Map(elo.ratings.map((r) => [r.playerId, shownElo(r.rating)]));
  const table = standingsOf(standings, season);
  const { items, nextOffset } = pageOf(table, args);
  const today = getLocalDate(new Date(), season.timezone);

  return {
    group: found,
    season: {
      ...toSeasonSummary(season, caller.write),
      timezone: season.timezone,
      retroactive: season.backfilledAt !== null,
      correctedAt: season.correctedAt,
    },
    seasons: options.map((o) => ({ ...toSeasonSummary(o.season, caller.write), hasMatches: standingsOf(standings, o.season).length > 0 })),
    standings: {
      minimumMatches: SEASON_MIN_MATCHES,
      total: table.length,
      players: items.map((s) => ({
        ...toSeasonStanding(s),
        player: member(s.playerId),
        isYou: isYou(s.playerId),
        meetsMinimum: s.meetsMinimum,
        elo: ratings.get(s.playerId) ?? null,
      })),
      nextOffset,
    },
    awards: (awards.find((a) => a.season === key)?.awards ?? []).map((a) => ({
      award: a.award,
      name: caller.write(awardName(a.award)),
      player: member(a.playerId),
      state: getSeasonAwardState(a, { season: key, status: season.status }, today),
      weekStart: a.weekStart,
      evidence: a.evidence as unknown as Record<string, unknown>,
    })),
  };
}

async function getEloRatings(caller: Caller, args: { group_id: string; limit: number; offset: number }) {
  const [found, players, { elo }] = await Promise.all([
    requireGroup(caller, args.group_id),
    listGroupPlayers(caller.client, args.group_id),
    readCompetition(caller, args.group_id),
  ]);
  const { names, member, isYou } = roster(players, caller.userId);
  // As the stats page: deleted players' placeholders (MAR-257) are left out.
  const table = eloLeaderboard(elo.ratings, (id) => names.has(id));
  const histories = ratingHistoriesByPlayer(elo.events);
  const { items, nextOffset } = pageOf(table, args);
  return {
    group: found,
    initialRating: ELO_INITIAL_RATING,
    calibrationMatches: ELO_CALIBRATION_MATCHES,
    ratedPlayers: table.length,
    players: items.map(({ rating, rank }) => ({
      position: rank,
      player: member(rating.playerId),
      isYou: isYou(rating.playerId),
      rating: shownElo(rating.rating),
      provisional: rating.provisional,
      matches: rating.matches,
      lastChange: shownEloChange(histories.get(rating.playerId)!.at(-1)!),
    })),
    nextOffset,
  };
}

/** A player as a team member: the name is null once the player is deleted. */
type Member = (id: string) => { id: string; name: string | null };

/** The matches of a period: all, a year («2026») or a season («2026-Q4»), in the group's time zone. */
function matchesInPeriod(matches: Match[], period: string, timeZone: string) {
  const periodOf = period.length === 4
    ? (date: string | Date) => getLocalDate(date, timeZone).slice(0, 4)
    : (date: string | Date) => getSeasonKey(date, timeZone);
  return matches.filter((m) => periodOf(m.date) === period);
}

/** Players and the matches of a period, as the stats page reads them. */
async function readStats(caller: Caller, groupId: string, period: string) {
  const [found, players, all, settings] = await Promise.all([
    requireGroup(caller, groupId),
    listGroupPlayers(caller.client, groupId),
    listCountedMatches(caller, groupId),
    period === "all" ? null : getMemberGroupSettings(caller.client, groupId),
  ]);
  if (period !== "all" && !settings) throw new ToolInputError(GROUP_NOT_FOUND);
  const matches = settings ? matchesInPeriod(all, period, settings.timezone) : all;
  const names = new Map(players.map((p) => [p.id, p.name]));
  const member: Member = (id) => ({ id, name: names.get(id) ?? null });
  const members = (ids: string[]) => ids.map(member);
  return { found, players, names, member, members, all, matches };
}

function requireTwoPlayers(players: PlayerSummary[], ids: string[]) {
  if (ids[0] === ids[1]) throw new ToolInputError("Give two different players.");
  return [requirePlayer(players, ids[0]), requirePlayer(players, ids[1])] as const;
}

const toRecord = (s: { matches: number; wins: number; losses: number; winRate: number }) => ({
  matches: s.matches, wins: s.wins, losses: s.losses, winRate: round(s.winRate),
});

function findPair(matches: Match[], a: string, b: string) {
  const key = pairKey(a, b);
  const found = getPairStats(matches).find((p) => pairKey(p.player1Id, p.player2Id) === key);
  const { matches: played = 0, wins = 0, losses = 0, winRate = 0, currentStreak = 0 } = found ?? {};
  return { matches: played, wins, losses, winRate: round(winRate), currentStreak };
}

/** The group's events and votes, with only the fields event and MVP stats need. */
async function readEventStats(caller: Caller, groupId: string) {
  const result = requireFound(await getGroupEventStats(caller.client, groupId), "get_group_event_stats");
  // Stored names may be retired types; the domain functions and getEventConfig handle any name.
  return { events: result.events as StatsEvent[], votes: result.votes as StatsVote[] };
}

function eventStats(events: StatsEvent[], matches: Match[], member: Member, write: WriteMessage) {
  // Only the events of the period's matches.
  const counted = filterEventsToMatches(events, matches);
  const leaderboards = getEventLeaderboards(counted, matches);
  const records = getEventRecords(counted, matches);
  return {
    total: counted.length,
    minimumMatches: MIN_MATCHES_FOR_RATE,
    leaderboards: leaderboards.map((board) => {
      const best = records.get(board.type);
      return {
        type: board.type,
        label: write(getEventConfig(board.type).label),
        total: board.totalCount,
        leaders: board.entries.slice(0, MAX_EVENT_LEADERS).map((e) => ({
          player: member(e.playerId),
          count: e.count,
          matchesPlayed: e.matchesPlayed,
          perMatch: round(e.perMatch),
          eligible: e.eligible,
        })),
        record: best ? {
          player: member(best.playerId),
          count: best.count,
          matchId: best.matchId,
          date: new Date(best.date).toISOString(),
        } : null,
      };
    }),
  };
}

function mvpStats(votes: StatsVote[], member: Member) {
  // Always all time, as on the stats page.
  const rankings = getMvpRankings(votes);
  return {
    period: "all" as const,
    votes: rankings.reduce((sum, r) => sum + r.count, 0),
    top: rankings.slice(0, MAX_MVPS).map((r) => ({ player: member(r.playerId), votes: r.count })),
  };
}

async function getGroupStats(caller: Caller, args: { group_id: string; period: string; pairs_by: PairOrder }) {
  const [{ found, players, names, member, members, all, matches }, { events, votes }] = await Promise.all([
    readStats(caller, args.group_id, args.period),
    readEventStats(caller, args.group_id),
  ]);
  const results = getGroupResults(players.map((p) => p.id), matches);
  const pairs = sortPairStats(getPairStats(matches), args.pairs_by);
  const rivalries = getHeadToHeadStats(matches);
  return {
    group: found,
    period: args.period,
    matches: matches.length,
    results: {
      players: results.length,
      top: results.slice(0, MAX_RESULTS).map((s) => ({
        id: s.playerId,
        name: names.get(s.playerId)!,
        ...toRecord(s),
        undecided: s.matches - s.wins - s.losses,
        currentStreak: s.currentStreak,
      })),
    },
    pairs: {
      by: args.pairs_by,
      minimumMatches: args.pairs_by === "winRate" ? MIN_MATCHES_FOR_RATE : null,
      total: pairs.length,
      top: pairs.slice(0, MAX_PAIRS).map((p) => ({
        players: members([p.player1Id, p.player2Id]),
        ...toRecord(p),
        currentStreak: p.currentStreak,
      })),
    },
    rivalries: {
      total: rivalries.length,
      top: rivalries.slice(0, MAX_RIVALRIES).map((h) => ({
        pair1: members(h.pair1), pair2: members(h.pair2),
        matches: h.matches, pair1Wins: h.pair1Wins, pair2Wins: h.pair2Wins,
      })),
    },
    events: eventStats(events, matches, member, caller.write),
    mvp: mvpStats(filterEventsToMatches(votes, all), member),
  };
}

async function comparePlayers(caller: Caller, args: { group_id: string; player_ids: string[]; period: string }) {
  const { found, players, matches } = await readStats(caller, args.group_id, args.period);
  const [first, second] = requireTwoPlayers(players, args.player_ids);
  return {
    group: found,
    period: args.period,
    players: [first, second].map((p) => {
      const stats = calculatePlayerStats(p.id, matches);
      return { ...toPlayer(p, caller.userId), ...toRecord(stats), undecided: stats.matches - stats.wins - stats.losses };
    }),
    together: findPair(matches, first.id, second.id),
    against: getPlayerVersusStats(first.id, second.id, matches),
  };
}

async function getPairStatsTool(caller: Caller, args: { group_id: string; player_ids: string[]; period: string }) {
  const { found, players, members, matches } = await readStats(caller, args.group_id, args.period);
  const [first, second] = requireTwoPlayers(players, args.player_ids);
  const rivalries = getPairRivalries(first.id, second.id, matches)
    .map((r) => ({ ...r, opponents: members(r.opponents) }));
  return {
    group: found,
    period: args.period,
    players: [toPlayer(first, caller.userId), toPlayer(second, caller.userId)],
    ...findPair(matches, first.id, second.id),
    rivalries: { total: rivalries.length, top: rivalries.slice(0, MAX_RIVALRIES) },
  };
}

// ---------- Registration ----------

function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** Runs a tool as the verified caller and converts failures into safe results. */
function run<A, R extends Record<string, unknown>>(body: (caller: Caller, args: A) => Promise<R>) {
  return async (args: A, ctx: ServerContext): Promise<CallToolResult> => {
    try {
      const { userId, token, appOrigin } = mcpUserFrom(ctx.http?.authInfo);
      const client = createUserSupabaseClient(token);
      const write = await getMessageWriter(await toolLocale(client, ctx.http?.req));
      const result = await body({ client, userId, appOrigin, write }, args);
      return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error) {
      const audit = toolAudit.getStore();
      if (error instanceof ToolInputError) {
        if (audit) audit.outcome = "denied";
        return errorResult(error.message);
      }
      if (audit) audit.outcome = "error";
      return errorResult("Padelaso data is temporarily unavailable. Try again shortly.");
    }
  };
}

export function registerTools(server: McpServer) {
  server.registerTool("list_groups", {
    title: "List groups",
    description: "List the Padelaso groups you belong to. Call this first: every other tool needs a group ID.",
    inputSchema: z.object({}),
    outputSchema: outputs.list_groups,
    annotations: READ_ONLY,
  }, run((caller) => listGroups(caller)));

  server.registerTool("list_players", {
    title: "List players",
    description: "List a group's players, or find them by name to get their IDs. isYou marks the signed-in user's player. " +
      "When a name matches several players or none, show the candidates and ask the user; never guess.",
    inputSchema: z.object({
      group_id: groupId,
      name: z.string().trim().min(1).max(100).optional()
        .describe("Part of a player's name. Case and accents are ignored."),
    }),
    outputSchema: outputs.list_players,
    annotations: READ_ONLY,
  }, run(listPlayers));

  server.registerTool("list_matches", {
    title: "List matches",
    description: "List a group's match history, newest first, with teams, set scores and winner. Optionally only one player's matches. " +
      "Use get_match for one match's events.",
    inputSchema: z.object({
      group_id: groupId,
      player_id: playerId.optional().describe("Only matches this player played."),
      ...page,
    }),
    outputSchema: outputs.list_matches,
    annotations: READ_ONLY,
  }, run(listMatches));

  server.registerTool("get_match", {
    title: "Get match",
    description: "One match of a group with every recorded event and its ID, plus a version. " +
      "Find the match with list_matches first; when several matches fit what the user said, show them and ask. " +
      "Use the event IDs and version to target an exact event or match in a correction.",
    inputSchema: z.object({ group_id: groupId, match_id: matchId }),
    outputSchema: outputs.get_match,
    annotations: READ_ONLY,
  }, run(getMatch));

  server.registerTool("get_player_stats", {
    title: "Get player stats",
    description: "A player's all-time stats in a group: record, win rate, streaks, recent form and most frequent partners, " +
      "plus their Elo rating («Nivel Elo») with its latest changes and their place in the current season. Uses Padelaso's own rules. " +
      "Keep them apart: elo is the playing-level rating that never resets and the one to compare levels with, season " +
      "the current quarter's season points («Puntos de temporada»), and winRate just the share of matches won.",
    inputSchema: z.object({
      group_id: groupId,
      player_id: playerId,
      elo_limit: z.number().int().min(1).max(50).default(ELO_CHANGES_PAGE).describe("How many Elo rating changes to return, newest first."),
      // Uncapped: every nextOffset this returns must be accepted back, and the history is already in memory.
      elo_offset: z.number().int().min(0).default(0).describe("elo.nextOffset from the previous call, for older rating changes."),
    }),
    outputSchema: outputs.get_player_stats,
    annotations: READ_ONLY,
  }, run(getPlayerStats));

  server.registerTool("get_group_stats", {
    title: "Get group stats",
    description: `A group's results by player (top ${MAX_RESULTS} by matches played), top pairs, most played pair-against-pair rivalries ` +
      "and event leaderboards with single-match records, for all time, a year or a season (e.g. 2026-Q4), plus all-time MVP votes, " +
      "computed with Padelaso's own rules as on its stats page. " +
      "Use it for \"who plays most?\", \"which pair wins most?\" (pairs_by winRate), \"who hits the most víboras?\" " +
      "or \"who's MVP most?\"; use get_elo_ratings for \"who's the best?\", compare_players for two players and " +
      "get_pair_stats for one pair.",
    inputSchema: z.object({
      group_id: groupId,
      period: statsPeriod,
      pairs_by: z.enum(["matches", "winRate"]).default("matches").describe(
        `matches: pairs who play together most. winRate: pairs who win most, among pairs with at least ` +
        `${MIN_MATCHES_FOR_RATE} matches together.`),
    }),
    outputSchema: outputs.get_group_stats,
    annotations: READ_ONLY,
  }, run(getGroupStats));

  server.registerTool("compare_players", {
    title: "Compare players",
    description: "Two players of a group side by side: each one's record, their record as partners, and how they do " +
      "against each other whoever their partners were. For all time, a year or a season (e.g. 2026-Q4).",
    inputSchema: z.object({
      group_id: groupId,
      player_ids: z.array(playerId).length(2).describe("The two players, as IDs from list_players."),
      period: statsPeriod,
    }),
    outputSchema: outputs.compare_players,
    annotations: READ_ONLY,
  }, run(comparePlayers));

  server.registerTool("get_pair_stats", {
    title: "Get pair stats",
    description: "One pair of a group playing together: record, current streak and the opposing pairs they play most. " +
      "For all time, a year or a season (e.g. 2026-Q4).",
    inputSchema: z.object({
      group_id: groupId,
      player_ids: z.array(playerId).length(2).describe("The pair's two players, as IDs from list_players."),
      period: statsPeriod,
    }),
    outputSchema: outputs.get_pair_stats,
    annotations: READ_ONLY,
  }, run(getPairStatsTool));

  server.registerTool("get_season_standings", {
    title: "Get season standings",
    description: "A group's quarterly season: the table by season points («Puntos de temporada»: 3 per win, 2 per draw, " +
      "1 per loss, reset every quarter), the season's awards (champion, podium and the rest; a recap once it has closed) " +
      "and the list of its seasons. Defaults to the current season, as on Padelaso's stats page; pass season (e.g. 2026-Q3) " +
      "for a past one. Each row also shows the player's Elo rating separately: it is not part of the season ranking. " +
      "Say the season's name and status when answering. Highlights and MVP votes never add points.",
    inputSchema: z.object({
      group_id: groupId,
      season: seasonId.optional().describe("Season ID such as 2026-Q4, from seasons. Omit for the current season."),
      ...page,
    }),
    outputSchema: outputs.get_season_standings,
    annotations: READ_ONLY,
  }, run(getSeasonStandings));

  server.registerTool("get_elo_ratings", {
    title: "Get Elo ratings",
    description: "A group's Elo ratings («Nivel Elo»), highest first: each player's estimated playing level from every " +
      "finished match, with their latest change («Variación de Elo»). Ratings start at 1500, never reset between seasons " +
      "and keep working when a group turns seasons off. Players in their first rated matches are «Nivel en calibración»: " +
      "their rating still moves faster. Explain that in words; never quote adjustment-factor numbers. " +
      "For one player's latest changes use get_player_stats; for season points use get_season_standings.",
    inputSchema: z.object({ group_id: groupId, ...page }),
    outputSchema: outputs.get_elo_ratings,
    annotations: READ_ONLY,
  }, run(getEloRatings));

  server.registerTool("create_match", {
    title: "Record match",
    description:
      "Record a finished match in a group: both teams, the games of every set and optional highlights. " +
      "Before calling: (1) resolve every player with list_players and pass their IDs; when a name matches several " +
      "players or none, show the candidates and ask the user, never guess. (2) Restate the group, both teams, " +
      "every set score and the date to the user, and call only after they confirm. Generate one random UUID as " +
      "idempotency_key per confirmed match and reuse it if you retry. Returns what was saved and a link to the match.",
    inputSchema: z.object({
      group_id: groupId,
      team1: z.array(playerId).length(2).describe("The two players of team 1, as IDs from list_players."),
      team2: z.array(playerId).length(2).describe("The two players of team 2, as IDs from list_players."),
      sets: z.array(z.object({ team1: score, team2: score })).min(1).max(MAX_RECORDED_SETS)
        .describe("Games won by each team in every played set, in order. Example: 6-4, 3-6, 7-5."),
      played_at: playedAt.optional().describe(
        "When the match was played, ISO 8601 with a UTC offset, e.g. 2026-11-14T19:00:00+01:00. " +
        "Omit when it was just played: Padelaso uses the current time."),
      court: z.number().int().min(1).max(99).optional().describe("Court number, if the user mentions one."),
      events: newEvents.max(MAX_RECORDED_EVENTS).optional()
        .describe(`Optional highlights the user mentions, one entry per occurrence. Types: ${recordableEvents}.`),
      // A UUID, not free text: a key the model builds from player names reads as user
      // data hidden in an identifier, and ChatGPT warns before running the call.
      idempotency_key: z.uuid().optional().describe(
        "A random UUID generated once for each confirmed match. Reuse it only to retry the same call. " +
        "Never put names, scores or other details in it."),
    }),
    outputSchema: outputs.create_match,
    annotations: RECORDS_MATCH,
  }, run(createMatch));

  server.registerTool("add_match_events", {
    title: "Add match events",
    description:
      "Add highlights (aces, double faults, …) to a match that is already recorded. It only adds: it never " +
      "changes or removes existing events. Before calling: (1) find the match with list_matches and read it " +
      "with get_match; when several matches fit what the user said, show them and ask. (2) Resolve every player " +
      "to one of the match's four players; when a name matches several or none, ask, never guess. (3) Restate " +
      "the match (date and teams) and every event to add to the user, and call only after they confirm. " +
      "Generate one random UUID as idempotency_key per confirmed request and reuse it if you retry. " +
      "Returns the events added, the updated match and a link to it.",
    inputSchema: z.object({
      group_id: groupId,
      match_id: matchId,
      events: newEvents.min(1).max(MAX_RECORDED_EVENTS).describe(
        `The events to add, one entry per occurrence: "two aces" is two entries. ` +
        `A match holds at most ${MAX_RECORDED_EVENTS} events. Types: ${recordableEvents}.`),
      idempotency_key: z.uuid().describe(
        "A random UUID generated once for each confirmed request. Reuse it only to retry the same call. " +
        "Never put names or other details in it."),
    }),
    outputSchema: outputs.add_match_events,
    annotations: ADDS_EVENTS,
  }, run(addEvents));

  server.registerTool("remove_match_event", {
    title: "Remove match event",
    description:
      "Remove one mistaken highlight (an ace, a double fault, …) from a recorded match. It removes exactly the " +
      "event you name and nothing else; it cannot be undone except by adding the event again. Before calling: " +
      "(1) find the match with list_matches and read it with get_match; when several matches fit what the user " +
      "said, show them and ask. (2) Pick the event by its ID from get_match; ask when it's unclear which player " +
      "or type the user means. (3) Restate the match (date and teams) and the event to remove (player and type; " +
      "when that player has several events of that type, also which one in get_match order, e.g. \"the second " +
      "of Ana's two aces\") to the user, and call only after they confirm. Pass the version from that get_match " +
      "read: if the match changed since, nothing is removed and you must read it again. Retrying the same call " +
      "is safe. Returns the removed event, the updated match and a link to it.",
    inputSchema: z.object({
      group_id: groupId,
      match_id: matchId,
      event_id: z.uuid().describe("ID of the event to remove, from get_match."),
      expected_version: z.number().int().min(0).describe("The version returned by the get_match read the user confirmed."),
    }),
    outputSchema: outputs.remove_match_event,
    annotations: REMOVES_EVENT,
  }, run(removeEvent));
  server.registerTool("update_match", {
    title: "Correct match",
    description:
      "Correct a recorded match's teams, set scores, date or court. Only the fields in patch change; " +
      "everything else, events included, stays as it is. Before calling: (1) find the match with list_matches " +
      "and read it with get_match for its version; when several matches fit what the user said, show them and " +
      "ask. (2) Resolve every new player with list_players; when a name matches several players or none, ask, " +
      "never guess. (3) Restate the match and the exact change (old and new values) to the user, and call only " +
      "after they confirm. Players who leave the match must have no events: remove those first. " +
      "Generate one random UUID as idempotency_key per confirmed correction and reuse it if you retry. " +
      "Returns what changed, the updated match and a link to it.",
    inputSchema: z.object({
      group_id: groupId,
      match_id: matchId,
      expected_version: z.number().int().min(0).describe(
        "The version get_match returned. If the match changed since, nothing is saved and you must read it again."),
      patch: z.object({
        team1: z.array(playerId).length(2).optional()
          .describe("The two players of team 1. Give team1 and team2 together, even if one stays the same. " +
            "Players who stay keep the IDs get_match shows, deleted players included; a deleted player can only " +
            "stay on the team they played for."),
        team2: z.array(playerId).length(2).optional().describe("The two players of team 2."),
        sets: z.array(z.object({ team1: score, team2: score })).min(1).max(MAX_RECORDED_SETS).optional()
          .describe("Every played set, in order: replaces the whole score. team1 is the games of team 1."),
        played_at: playedAt.optional().describe(
          "When the match was played, ISO 8601 with a UTC offset, e.g. 2026-11-14T19:00:00+01:00."),
        court: z.number().int().min(1).max(99).nullable().optional().describe("Court number, or null to clear it."),
      }).strict().describe("Only the fields to change. Leave out everything that stays the same."),
      idempotency_key: z.uuid().describe(
        "A random UUID generated once for each confirmed correction. Reuse it only to retry the same call. " +
        "Never put names or other details in it."),
    }),
    outputSchema: outputs.update_match,
    annotations: CORRECTS_MATCH,
  }, run(correctMatch));
}

export const TOOL_NAMES = [
  "list_groups", "list_players", "list_matches", "get_match", "get_player_stats", "get_group_stats",
  "compare_players", "get_pair_stats", "get_season_standings", "get_elo_ratings", "create_match",
  "add_match_events", "remove_match_event", "update_match",
] as const;
