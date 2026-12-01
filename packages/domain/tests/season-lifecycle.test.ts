import { describe, expect, it } from "vitest";

import {
  DEFAULT_GROUP_TIMEZONE,
  SEASON_RULES_V1,
  buildSeasonOptions,
  defaultSeasonId,
  groupTimeZoneFor,
  type GroupSeason,
  isMatchFinished,
  isSeasonEligible,
} from "../src/season-lifecycle";
import { getSeasonKey } from "../src/seasons";
import type { Match } from "../src/types";

const match = (overrides: Partial<Match> = {}): Match => ({
  id: "m1",
  date: "2026-11-20T19:00:00Z",
  team1: ["a", "b"],
  team2: ["c", "d"],
  sets: [{ team1Score: 6, team2Score: 3 }],
  groupId: "g1",
  createdAt: "2026-11-20T21:00:00Z",
  finishedAt: "2026-11-20T21:00:00Z",
  ...overrides,
});

// The same boundaries as supabase/tests/group_season_lifecycle_test.sql, so
// web, native and the database agree on which season a match belongs to.
describe("season of a match (getSeasonKey)", () => {
  it.each([
    ["2026-09-30T23:30:00Z", "Europe/Madrid", "2026-Q4", "23:30 UTC on 30 September is Q4 in Madrid"],
    ["2026-09-30T23:30:00Z", "UTC", "2026-Q3", "the same instant is Q3 in UTC"],
    ["2026-12-31T23:30:00Z", "Europe/Madrid", "2027-Q1", "year boundary in Madrid"],
    ["2026-06-30T21:59:59Z", "Europe/Madrid", "2026-Q2", "23:59:59 summer time on 30 June"],
    ["2026-06-30T22:00:00Z", "Europe/Madrid", "2026-Q3", "midnight summer time on 1 July"],
    ["2027-01-01T04:30:00Z", "America/New_York", "2026-Q4", "New York evening of 31 December"],
  ])("%s in %s → %s (%s)", (playedAt, timeZone, expected) => {
    expect(getSeasonKey(playedAt, timeZone)).toBe(expected);
  });

  it("uses when the match was played, not when it was recorded", () => {
    const late = match({ date: "2026-09-30T18:00:00Z", createdAt: "2026-10-02T10:00:00Z" });
    expect(getSeasonKey(late.date, DEFAULT_GROUP_TIMEZONE)).toBe("2026-Q3");
  });
});

describe("season eligibility", () => {
  it("counts a finished 2v2 match with four players and a played set", () => {
    expect(isSeasonEligible(match())).toBe(true);
  });

  it.each([
    ["unfinished (live scoring)", { finishedAt: null }],
    ["a team of one", { team2: ["c"] }],
    ["a repeated player", { team2: ["b", "d"] }],
    ["only 0-0 sets", { sets: [{ team1Score: 0, team2Score: 0 }] }],
    ["no sets", { sets: [] }],
  ])("ignores %s", (_, overrides) => {
    expect(isSeasonEligible(match(overrides as Partial<Match>))).toBe(false);
  });

  it("treats only a null marker as live; a match without it (older data) is finished", () => {
    expect(isMatchFinished(match({ finishedAt: undefined }))).toBe(true);
    expect(isSeasonEligible(match({ finishedAt: undefined }))).toBe(true);
    expect(isMatchFinished(match({ finishedAt: null }))).toBe(false);
    expect(isMatchFinished(match())).toBe(true);
  });
});

describe("group timezone", () => {
  it("keeps a valid IANA zone and falls back to Madrid otherwise", () => {
    expect(groupTimeZoneFor("America/Mexico_City")).toBe("America/Mexico_City");
    expect(groupTimeZoneFor("UTC")).toBe("UTC");
    expect(groupTimeZoneFor("Nope/Zone")).toBe(DEFAULT_GROUP_TIMEZONE);
    expect(groupTimeZoneFor("")).toBe(DEFAULT_GROUP_TIMEZONE);
    expect(groupTimeZoneFor(undefined)).toBe(DEFAULT_GROUP_TIMEZONE);
  });
});

describe("approved v1 rules", () => {
  it("match the database's season_rule_versions row", () => {
    expect(SEASON_RULES_V1).toEqual({ version: 1, graceDays: 7 });
  });
});

describe("season picker options", () => {
  const season = (year: number, quarter: 1 | 2 | 3 | 4, status: GroupSeason["status"]) =>
    ({ id: `${year}-${quarter}`, year, quarter, status }) as GroupSeason;
  const table = (key: string) => ({ season: key, standings: [], leaders: [] });
  const seasons = (list: GroupSeason[]) => ({ groupId: "g", timezone: "Europe/Madrid", seasonsEnabled: true, seasons: list });

  it("starts at the first quarter with a match, lists later empty ones as not selectable, newest first", () => {
    const options = buildSeasonOptions(
      seasons([season(2026, 1, "closed"), season(2026, 2, "closed"), season(2026, 3, "closed"), season(2026, 4, "closing"), season(2027, 1, "active")]),
      [table("2026-Q2"), table("2026-Q4")],
    );
    expect(options.map((o) => [o.season.id, o.selectable])).toEqual([
      ["2027-1", true], ["2026-4", true], ["2026-3", false], ["2026-2", true],
    ]);
    expect(defaultSeasonId(options)).toBe("2027-1");
  });

  it("keeps only the current quarter before any match", () => {
    const options = buildSeasonOptions(seasons([season(2026, 3, "closed"), season(2026, 4, "active")]), []);
    expect(options.map((o) => [o.season.id, o.selectable])).toEqual([["2026-4", true]]);
  });
});
