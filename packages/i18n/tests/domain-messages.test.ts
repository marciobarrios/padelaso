// The domain's copy, written with the Spanish catalog, word for word as before
// MAR-318. `fixtures/domain-copy.es.json` was generated from the domain's own
// Spanish sentences on the base commit, before they moved to `es.json`; the
// cases below are the same, through `formatMessage`.

import { describe, expect, it } from "vitest";
import * as copy from "@padelaso/domain/season-copy";
import * as elo from "@padelaso/domain/elo-display";
import * as recap from "@padelaso/domain/season-recap";
import * as events from "@padelaso/domain/events";
import * as invites from "@padelaso/domain/invites";
import { SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import before from "./fixtures/domain-copy.es.json";
import { t, write as writeMessages } from "./spanish";

/** Like `write`, with maps as lists of entries, as the fixture stores them. */
function write(value: unknown): unknown {
  const written = writeMessages(value);
  return JSON.parse(JSON.stringify(written, (_, inner) => (inner instanceof Map ? [...inner] : inner)));
}

/** The messages under a catalog namespace, written out. */
function namespace(path: string, keys: readonly string[]) {
  return Object.fromEntries(keys.map((key) => [key, t(`${path}.${key}`)]));
}

const SEASON_STATUSES = ["active", "closing", "closed"] as const;
const ELO_REASONS = ["upset_win", "expected_win", "upset_loss", "expected_loss", "draw_gain", "draw_loss", "even"] as const;

function current() {
  const out: Record<string, unknown> = {};
  const names: Record<string, string> = { a: "Ana", b: "Luis", c: "Marta", d: "Pablo" };
  const nameOf = (id: string) => names[id] ?? "Jugador eliminado";
  const es = "es";

  out.SEASON_COPY = {
    pointsExplainer: t("elo.pointsExplainer"),
    ...namespace("seasons", [
      "pointsShort", "tiebreakExplainer", "highlightsDontCount", "lowData", "disabledNotice", "settingDescription",
      "disableTitle", "disableDescription", "oneWinGap", "pointsName",
    ]),
  };
  out.DELETED = t("common.deletedPlayer");
  out.STATUS = Object.fromEntries(SEASON_STATUSES.map((status) => [status, write(copy.seasonStatusLabel(status))]));
  out.AWARD_NAMES = Object.fromEntries(SEASON_AWARD_TYPES.map((award) => [award, write(recap.awardName(award))]));
  out.PICKER = namespace("seasons.picker", ["older", "newer", "history", "noMatches", "retroactive"]);
  out.ELO_COPY = namespace("elo", [
    "explainer", "calibration", "factorHelp", "pointsExplainer", "compare", "expected", "noForecast", "notCounted",
    "noRatedMatches", "rankingIntro", "noPlayerRating", "noSeasonMatches", "highest", "helpTitle", "noPointsForMoments",
  ]);
  out.AWARD_LABEL = write(recap.AWARD_LABEL);
  out.RECAP_COPY = {
    podium: namespace("awards.podium", ["final", "provisional"]),
    vacantPlace: namespace("awards.vacantPlace", ["final", "provisional"]),
    awards: namespace("awards.title", ["final", "live"]),
    ...namespace("awards", ["liveChip", "liveExplainer", "holderNow"]),
    weekState: namespace("awards.weekState", ["final", "live"]),
    ...namespace("awards", [
      "notFinalYet", "share", "shareCopied", "historyLink", "hallOfFame", "championsBySeason", "noTrophiesYet",
    ]),
  };
  out.EVENTS = [...events.EVENT_MAP.values()].map((e) => [e.type, write(e.label)]);
  out.VOTES = events.VOTE_CONFIGS.map((e) => [e.type, write(e.label)]);
  out.FUN = events.FUN_AWARD_CONFIGS.map((e) => write(e.title));
  out.invite = write([invites.inviteShareText({ name: "Los del jueves", emoji: "🎾" }), invites.memberCountLabel(1), invites.memberCountLabel(5)]);
  out.pickerLabel = write(SEASON_STATUSES.map((status) => copy.seasonPickerLabel({ year: 2026, quarter: 4, status })));
  out.headings = write(SEASON_STATUSES.flatMap((s) => [copy.standingsHeading(s, false), copy.standingsHeading(s, true)]));
  out.names = write([copy.seasonShortName({ year: 2026, quarter: 1 }), copy.seasonName({ year: 2027, quarter: 3 }), copy.ordinal(1), copy.ordinal(12)]);
  out.localDay = [copy.formatLocalDay("2026-01-07", es), copy.formatLocalDay("2026-12-31", es)];
  out.grace = write(copy.graceBanner({ year: 2026, quarter: 4, timezone: "Europe/Madrid", closesAt: "2027-01-07T23:00:00Z" } as never, es));
  out.corrected = write([
    copy.correctedLabel({ correctedAt: "2027-02-02T23:30:00Z", timezone: "Europe/Madrid" }, es),
    copy.correctedOnLabel("2026-03-01T10:00:00Z", "America/Argentina/Buenos_Aires", es),
    copy.retroactiveLabel("2026-06-30T23:30:00Z", "Europe/Madrid", es),
  ]);
  // `plural` left the domain: its only use is the stats history page, which still has it.
  out.plural = ["1 partido", "0 partidos"];
  out.join = write([copy.joinNames([]), copy.joinNames(["Ana"]), copy.joinNames(["Ana", "Luis"]), copy.joinNames(["Ana", "Luis", "Marta"])]);
  out.next = write([
    copy.nextPositionText({ kind: "leader" }, nameOf),
    copy.nextPositionText({ kind: "tied", playerIds: ["b"], rank: 1 }, nameOf),
    copy.nextPositionText({ kind: "tied", playerIds: ["b"], rank: 3 }, nameOf),
    copy.nextPositionText({ kind: "tied", playerIds: ["b", "c"], rank: 4 }, nameOf),
    copy.nextPositionText({ kind: "tied", playerIds: ["b", "c"], rank: 1 }, nameOf),
    copy.nextPositionText({ kind: "tiebreak", playerIds: ["a", "b", "c"], rank: 2 }, nameOf),
    copy.nextPositionText({ kind: "gap", points: 1, rank: 1 }, nameOf),
    copy.nextPositionText({ kind: "gap", points: 12, rank: 3 }, nameOf),
  ]);
  out.tz = write(["Europe/Madrid", "America/Argentina/Buenos_Aires", "Atlantic/Canary", "Pacific/Auckland", "Indian/Maldives", "Africa/Ceuta", "Asia/Tokyo", "UTC"].map(copy.timeZoneLabel));
  out.movement = write([2, 1, -1, -3, 0, null].map((d) => copy.rankMovementCopy(d)));
  const st = { wins: 3, draws: 1, losses: 0, matches: 4, gameDifference: -5 };
  out.record = write([copy.standingRecordLine(st), copy.standingRecordLine({ ...st, matches: 1, gameDifference: 7 }, 1529.6), copy.standingRecordLine({ ...st, gameDifference: 0 }, 1500)]);
  out.eloLabel = write([11, -8, 0, 1].map(elo.eloChangeLabel));
  out.calibration = write([elo.calibrationBadge(0), elo.calibrationBadge(7)]);
  out.provisional = write(elo.provisionalChangeNote("Ana"));
  out.reasons = write(ELO_REASONS.map(elo.describeEloChange));
  const ev = (n: number) => Array.from({ length: n }, (_, i) => ({ matchId: "m" + i, playerId: "a", team: 1 as const, result: "win" as const, expected: 0.5, ratingBefore: 1500 + i * 10, ratingAfter: 1510 + i * 10, provisional: false, playedAt: "2026-11-0" + (i % 9 + 1) + "T10:00:00Z" }));
  out.trend = write([
    elo.getEloTrend(ev(1) as never, {})!.summary("Ana"),
    elo.getEloTrend(ev(3) as never, {})!.summary("Ana"),
    elo.getEloTrend(ev(3) as never, { last: 2 })!.summary("Ana"),
    elo.getEloTrend(ev(1) as never, { last: 2 })!.summary("Ana"),
    elo.getEloTrend(ev(3) as never, { season: "2026-Q4", timeZone: "Europe/Madrid" })!.summary("Ana"),
  ]);
  out.periods = write([
    elo.eloTrendPeriods({ seasonsEnabled: true, season: "2026-Q4", timeZone: "Europe/Madrid" }).map((p) => p.label),
    elo.eloTrendPeriods({ seasonsEnabled: false, season: "2026-Q4", timeZone: "Europe/Madrid" }).map((p) => p.label),
  ]);
  out.seasonLabel = write(elo.seasonLabel("2026-Q1"));
  out.ratingTitle = write([elo.matchRatingTitle(true), elo.matchRatingTitle(false)]);
  const set = (a: number, b: number) => ({ team1Score: a, team2Score: b });
  out.live = write([elo.liveMatchNote(true, [set(1, 0)]), elo.liveMatchNote(false, [set(1, 0)]), elo.liveMatchNote(true, []), elo.liveMatchNote(false, [set(0, 0)])]);
  const change = (playerId: string, team: 1 | 2, provisional: boolean, delta: number) => ({ playerId, team, result: "win" as const, points: 3, before: 1500, after: 1500 + delta, change: delta, provisional });
  const forecast = { changes: [change("a", 1, false, 10), change("b", 1, false, 10), change("c", 2, false, -10), change("d", 2, false, -10)], teams: [{ team: 1 as const, result: "win" as const, expected: 0.355, reason: "upset_win" as const }, { team: 2 as const, result: "loss" as const, expected: 0.645, reason: "upset_loss" as const }], anyProvisional: false };
  const prov = { ...forecast, changes: [change("a", 1, true, 30), change("b", 1, false, 10), change("c", 2, true, 0), change("d", 2, false, -10)], anyProvisional: true };
  const match = { team1: ["a", "b"], team2: ["c", "d"] };
  out.view = write([elo.matchRatingView(forecast, match, nameOf, true), elo.matchRatingView(forecast, match, nameOf, false), elo.matchRatingView(prov, match, nameOf, true)]);
  out.recapLine = write([recap.seasonRecapLine(1, 1), recap.seasonRecapLine(52, 9)]);
  out.champion = write((["closed", "closing", "active"] as const).flatMap((s) => [[], ["a"], ["b", "a"], ["c", "a", "b"]].map((ids) => recap.championLine(ids, s, nameOf, es))));
  out.joinSorted = write([recap.joinNamesSorted(["c", "a"], nameOf, es), recap.joinNamesSorted(["d", "b", "a"], nameOf, es)]);
  const award = (a: object) => a as never;
  out.evidence = write([
    recap.awardEvidenceText(award({ award: "champion", playerId: "a", weekStart: null, evidence: { rank: 1, points: 39, matches: 8 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "podium", playerId: "a", weekStart: null, evidence: { rank: 2, points: 1, matches: 1 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "most_matches", playerId: "a", weekStart: null, evidence: { matches: 1 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "best_win_rate", playerId: "a", weekStart: null, evidence: { wins: 17, matches: 25 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "most_improved", playerId: "a", weekStart: null, evidence: { gain: 84.25, ratingBefore: 1500.4, ratingAfter: 1584.6 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "most_improved", playerId: "a", weekStart: null, evidence: { gain: 1234.56, ratingBefore: 1500, ratingAfter: 2734 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "most_improved", playerId: "a", weekStart: null, evidence: { gain: 12, ratingBefore: 1500, ratingAfter: 1512 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "on_fire", playerId: "a", weekStart: null, evidence: { streak: 5 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "giant_killer", playerId: "a", weekStart: null, evidence: { expected: 0.234 } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "dream_team", playerId: "a", weekStart: null, evidence: { partners: [{ partnerId: "b", wins: 1, matches: 1 }] } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "dream_team", playerId: "a", weekStart: null, evidence: { partners: [{ partnerId: "b", wins: 4, matches: 6 }, { partnerId: "zz", wins: 2, matches: 3 }] } }), nameOf, es),
    recap.awardEvidenceText(award({ award: "unbeaten_week", playerId: "a", weekStart: "2026-11-02", evidence: { matches: 3 } }), nameOf, es),
  ]);
  out.vacant = write(SEASON_AWARD_TYPES.flatMap((type) => [recap.vacantAwardText(type, true), recap.vacantAwardText(type, false)]));
  out.vacantPlace = write([recap.vacantPlaceNote(true), recap.vacantPlaceNote(false)]);
  out.progress = write([recap.awardProgressLines({ matches: 0 }), recap.awardProgressLines({ matches: 3 }), recap.awardProgressLines({ matches: 6 })]);
  const versions = [
    { kind: "retroactive", takenAt: "2026-07-01T10:00:00Z", awards: [award({ award: "champion", playerId: "a", weekStart: null, evidence: {} }), award({ award: "unbeaten_week", playerId: "a", weekStart: "2026-06-01", evidence: { matches: 3 } })] },
    { kind: "correction", takenAt: "2026-07-15T23:30:00Z", awards: [award({ award: "champion", playerId: "b", weekStart: null, evidence: {} }), award({ award: "unbeaten_week", playerId: "b", weekStart: "2026-06-01", evidence: { matches: 3 } })] },
  ];
  const notes = recap.seasonAwardNotes(versions, true, "Europe/Madrid", es);
  out.notes = write({ corrected: notes.correctedNotes, weeks: notes.correctedWeekNotes, retro: notes.retroactiveNote, podium: notes.podiumNotes });
  return out;
}

describe("the domain's copy in Spanish (MAR-318)", () => {
  it("reads word for word as before it moved to the catalog", () => {
    const now = current();
    expect(Object.keys(now).sort()).toEqual(Object.keys(before).sort());
    for (const key of Object.keys(before)) expect(now[key], key).toEqual(before[key as keyof typeof before]);
  });
});
