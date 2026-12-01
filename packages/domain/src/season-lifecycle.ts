// Group season lifecycle (MAR-233). The database owns the lifecycle
// (supabase/migrations/20261130150000_group_season_lifecycle.sql); these
// helpers mirror its rules so web and native clients agree with it.
// Rules: plans/seasons-elo-awards.md. Boundaries: plans/season-lifecycle.md.

import { getEligibleMatchResult } from "./matches";
import { seasonKeyOf, type SeasonStandingsTable } from "./seasons";
import type { GroupId, Match } from "./types";

/** Existing groups, and any new group whose device zone is unusable. */
export const DEFAULT_GROUP_TIMEZONE = "Europe/Madrid";

/**
 * Lifecycle part of season_rule_versions version 1 (approved 30 November
 * 2026). Points belong to the standings engine (MAR-234).
 */
export const SEASON_RULES_V1 = { version: 1, graceDays: 7 } as const;

/** active: the current quarter. closing: the previous quarter during its grace days. */
export type SeasonStatus = "active" | "closing" | "closed";

export interface GroupSeason {
  id: string;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  /** First and last local calendar day, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string;
  timezone: string;
  startsAt: string;
  /** Exclusive: the first instant of the next quarter. */
  endsAt: string;
  closesAt: string;
  ruleVersion: number;
  status: SeasonStatus;
  /** Set when the season was created after it ended: label it as retroactive. */
  backfilledAt: string | null;
  closedAt: string | null;
  /**
   * When a late change to an ended (closing or closed) quarter last changed
   * its standings: show "corrected on <date>". Null if never. The audit trail
   * is public.group_season_corrections (MAR-255).
   */
  correctedAt: string | null;
}

export interface GroupSeasons {
  groupId: GroupId;
  timezone: string;
  /** False when an admin opted out: hide standings and awards, keep the data. */
  seasonsEnabled: boolean;
  /** Oldest first. */
  seasons: GroupSeason[];
}

/** False while live scoring is in progress (null marker). Older data without the marker is finished. */
export function isMatchFinished(match: Pick<Match, "finishedAt">): boolean {
  return match.finishedAt !== null;
}

/**
 * Counts for seasons and Elo: finished (see isMatchFinished), two teams of two
 * distinct players, a scored set. Mirrors private.match_is_season_eligible.
 * Season keys come from getSeasonKey in ./seasons (MAR-234).
 */
export function isSeasonEligible(match: Pick<Match, "finishedAt" | "team1" | "team2" | "sets">): boolean {
  return getEligibleMatchResult(match) !== null;
}

/** The zone a new group should use: the device's, when it is a usable IANA name. */
export function groupTimeZoneFor(candidate: string | null | undefined): string {
  if (!candidate || (candidate !== "UTC" && !candidate.includes("/"))) return DEFAULT_GROUP_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_GROUP_TIMEZONE;
  }
}

/** The device's IANA zone (browser or React Native Hermes with Intl). */
export function deviceTimeZone(): string {
  return groupTimeZoneFor(Intl.DateTimeFormat().resolvedOptions().timeZone);
}

export interface SeasonOption {
  season: GroupSeason;
  /** False for a past quarter without eligible matches («Sin partidos»). */
  selectable: boolean;
}

/**
 * The group's quarters for a season picker, newest first (MAR-236 §4.1), from
 * the first quarter with an eligible match. A later quarter without eligible
 * matches is listed but not selectable; the current one is always listed and
 * selectable.
 */
export function buildSeasonOptions(seasons: GroupSeasons, tables: readonly SeasonStandingsTable[]): SeasonOption[] {
  const withMatches = new Set(tables.map((table) => table.season));
  // Keys sort chronologically ("2026-Q1" < "2026-Q4").
  const first = [...withMatches].sort()[0];
  return [...seasons.seasons]
    .reverse()
    .filter((season) => season.status === "active" || (first !== undefined && seasonKeyOf(season) >= first))
    .map((season) => ({ season, selectable: season.status === "active" || withMatches.has(seasonKeyOf(season)) }));
}

/** The picker's default: the current quarter, or the newest selectable one. */
export function defaultSeasonId(options: readonly SeasonOption[]): string | undefined {
  return (options.find((option) => option.season.status === "active") ?? options.find((option) => option.selectable))
    ?.season.id;
}
