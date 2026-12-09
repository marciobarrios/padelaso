import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import type { GroupSeason, GroupSeasons } from "@padelaso/domain/season-lifecycle";
import { standingsTable, type SeasonStandingsTable } from "@padelaso/domain/seasons";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { SeasonPodiumImage, seasonPodiumData } from "./season-podium";
import { cardLayout } from "./theme";

const group = { id: "g", name: "Los del jueves", emoji: "🎾" };
const NAMES: Record<string, string> = { ana: "Ana", bea: "Bea", carlos: "Carlos" };

function season(quarter: 3 | 4, status: GroupSeason["status"], correctedAt: string | null = null): GroupSeason {
  return {
    id: `s${quarter}`, year: 2026, quarter, startsOn: "", endsOn: "", timezone: "Europe/Madrid", startsAt: "",
    endsAt: "", closesAt: "", ruleVersion: 1, status, backfilledAt: null, closedAt: null, correctedAt,
  };
}

const seasons = (enabled = true): GroupSeasons => ({
  groupId: "g", timezone: "Europe/Madrid", seasonsEnabled: enabled,
  seasons: [season(3, "closed", "2026-10-05T10:00:00Z"), season(4, "active")],
});

/** A table from [player, rank, points, matches]. */
function table(key: string, rows: [string, number, number, number][]): SeasonStandingsTable {
  return standingsTable(key, rows.map(([playerId, rank, points, matches]) => ({
    rank,
    tally: { playerId, matches, wins: 0, draws: 0, losses: 0, points, gamesFor: 0, gamesAgainst: 0 },
  })));
}

const placed = (award: "champion" | "podium", playerId: string, rank: number, points: number): StoredSeasonAward =>
  ({ award, playerId, weekStart: null, evidence: { rank, points, matches: 10 }, grantedAt: "2026-10-01T00:00:00.000Z" }) as StoredSeasonAward;

function snapshot(version: number, kind: SeasonSnapshot["kind"], takenAt: string, rows: [string, number, number, number][], awards: StoredSeasonAward[]): SeasonSnapshot {
  return {
    season: "2026-Q3", version, kind, correctionId: null, ruleVersion: 1, takenAt,
    standings: table("2026-Q3", rows), champions: [], podium: [], awards,
  };
}

// Q3 closed with Ana alone on top; a correction then tied Ana and Bea. Carlos
// is third with too few matches, so his place stays vacant. Dani was deleted.
const SNAPSHOTS = [
  snapshot(1, "closure", "2026-10-01T08:00:00Z", [["ana", 1, 30, 10], ["bea", 2, 27, 10], ["carlos", 3, 20, 2]],
    [placed("champion", "ana", 1, 30), placed("podium", "ana", 1, 30), placed("podium", "bea", 2, 27)]),
  snapshot(2, "correction", "2026-10-05T10:00:00Z", [["ana", 1, 30, 10], ["bea", 1, 30, 10], ["carlos", 3, 20, 2]],
    [placed("champion", "ana", 1, 30), placed("champion", "bea", 1, 30), placed("podium", "ana", 1, 30), placed("podium", "bea", 1, 30)]),
];

// Q4 live: Dani (deleted) leads, Ana second, Bea third.
const TABLES = [table("2026-Q4", [["dani", 1, 12, 5], ["ana", 2, 9, 5], ["bea", 3, 6, 5]])];
const LIVE_AWARDS = [{
  season: "2026-Q4",
  awards: [placed("champion", "dani", 1, 12), placed("podium", "dani", 1, 12), placed("podium", "ana", 2, 9), placed("podium", "bea", 3, 6)],
}];

async function card(key: string, locale: Locale = "es") {
  const data = seasonPodiumData(key, seasons(), TABLES, LIVE_AWARDS, SNAPSHOTS, locale);
  if (!data) throw new Error("no podium");
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const nameOf = (id: string) => NAMES[id] ?? t("common.deletedPlayer");
  const element = <SeasonPodiumImage context={{ group, layout: cardLayout("story"), locale, t, write }} data={data} nameOf={nameOf} />;
  return renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

describe("season podium card", () => {
  it("shows a closed season's latest snapshot: shared first place, co-champions, a vacant place and the correction", async () => {
    const text = await card("2026-Q3");
    expect(text).toContain("Podio T3 2026");
    expect(text).toContain("¡Ana y Bea son campeones de la T3 2026!");
    expect(text).toContain("🥇 Ana y Bea 30 pts");
    expect(text).not.toContain("🥈");
    expect(text).toContain("🥉 Desierto");
    expect(text).toContain("Corregido el 5 de octubre");

    const english = await card("2026-Q3", "en");
    expect(english).toContain("Ana and Bea are the Q3 2026 champions!");
  });

  it("calls a live season's podium provisional and crowns nobody", async () => {
    const text = await card("2026-Q4");
    expect(text).toContain("Podio provisional");
    expect(text).toContain("Va primero: [Jugador eliminado]");
    expect(text).toContain("🥈 Ana 9 pts");
    expect(text).not.toMatch(/campe/i);
  });

  it("isn't offered with seasons disabled, before the closed season's snapshot, or for a season nobody played", () => {
    expect(seasonPodiumData("2026-Q3", seasons(false), TABLES, LIVE_AWARDS, SNAPSHOTS, "es")).toBeNull();
    expect(seasonPodiumData("2026-Q3", seasons(), TABLES, LIVE_AWARDS, [], "es")).toBeNull();
    expect(seasonPodiumData("2026-Q4", seasons(), [], [], SNAPSHOTS, "es")).toBeNull();
    expect(seasonPodiumData("2026-Q2", seasons(), TABLES, LIVE_AWARDS, SNAPSHOTS, "es")).toBeNull();
  });
});
