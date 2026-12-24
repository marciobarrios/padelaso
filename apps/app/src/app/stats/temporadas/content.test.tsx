import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import { standingsTable } from "@padelaso/domain/seasons";
import type { Competition } from "@/lib/db-hooks";
import { SeasonHistoryContent } from "./content";

const { state } = vi.hoisted(() => ({
  state: { competition: undefined as unknown, error: undefined as unknown },
}));
vi.mock("@/components/group/group-provider", () => ({ useGroup: () => ({ activeGroup: { id: "g-1" } }) }));
vi.mock("@/components/layout/page-header", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/lib/db-hooks", () => ({
  usePlayers: () => ({
    players: ["Ana", "Luis", "Marta"].map((name) => ({ id: name.toLowerCase(), name, emoji: "🎾", groupId: "g-1", createdAt: "" })),
    loaded: true,
  }),
  useCompetition: () => ({ competition: state.competition, error: state.error, retry: () => {} }),
}));

const award = (award: StoredSeasonAward["award"], playerId: string, rank = 1): StoredSeasonAward =>
  ({ award, playerId, weekStart: award === "unbeaten_week" ? "2026-02-02" : null,
    evidence: { rank, points: 20, matches: 8 }, grantedAt: "2026-04-08T00:00:00Z" } as StoredSeasonAward);

function snapshot(season: string, version: number, ranks: [string, number][], awards: StoredSeasonAward[]): SeasonSnapshot {
  return {
    season, version, kind: version === 1 ? "closure" : "correction", correctionId: null, ruleVersion: 1, takenAt: "2026-04-08T00:00:00Z",
    standings: standingsTable(season, ranks.map(([playerId, rank]) => ({
      rank, tally: { playerId, matches: 8, wins: 4, draws: 0, losses: 4, points: 20, gamesFor: 0, gamesAgainst: 0 },
    }))),
    awards, champions: awards.filter((a) => a.award === "champion").map((a) => a.playerId), podium: [],
  };
}

function competition(snapshots: SeasonSnapshot[], seasonsEnabled = true): Competition {
  return {
    groupId: "g-1",
    seasons: { groupId: "g-1", timezone: "Europe/Madrid", seasonsEnabled, seasons: [
      { id: "s4", year: 2026, quarter: 4, status: "active" } as Competition["seasons"]["seasons"][number],
    ] },
    standings: [], awards: [], snapshots, challenges: [],
  };
}

describe("SeasonHistoryContent", () => {
  beforeEach(() => {
    state.error = undefined;
  });

  it("ranks the Hall of Fame and lists every closed season's champions from the latest snapshot", () => {
    state.competition = competition([
      snapshot("2025-Q4", 1, [["marta", 1], ["ana", 2]], [award("champion", "marta"), award("podium", "marta"), award("podium", "ana", 2)]),
      snapshot("2026-Q1", 1, [["ana", 1], ["luis", 2]], [award("champion", "ana"), award("podium", "ana")]),
      // Corrected: Ana and Luis are co-champions.
      snapshot("2026-Q1", 2, [["ana", 1], ["luis", 1]], [award("champion", "ana"), award("champion", "luis"),
        award("podium", "ana"), award("podium", "luis"), award("unbeaten_week", "luis")]),
      snapshot("2026-Q2", 1, [["ana", 1]], []),
      // Nobody played: not listed.
      snapshot("2026-Q3", 1, [], []),
    ]);
    renderWithIntl(<SeasonHistoryContent />);

    const hall = within(screen.getByRole("region", { name: "Salón de la fama" }));
    const names = hall.getAllByText(/^(Ana|Luis|Marta)$/).map((el) => el.textContent);
    // One title each; Ana and Luis have two trophies, Marta one.
    expect(names).toEqual(["Ana", "Luis", "Marta"]);
    expect(hall.getByText("3 temporadas cerradas", { exact: false })).toBeTruthy();
    expect(hall.getByRole("list", { name: "Trofeos de Luis" }).textContent).toContain("Semana invicta ×1");

    const champions = within(screen.getByRole("region", { name: "Campeones por temporada" }));
    expect(champions.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["2026", "2025"]);
    const links = champions.getAllByRole("link");
    // The link's name carries the result, for screen readers too.
    expect(links.map((link) => link.textContent?.match(/^T\d \d{4}/)?.[0])).toEqual(["T2 2026", "T1 2026", "T4 2025"]);
    expect(champions.getByRole("link", { name: /^T1 2026.*Campeones \(empate\): Ana y Luis.*Ver resumen$/ })).toBeTruthy();
    expect(links[0].textContent).toContain("Sin campeón esta temporada");
    expect(links[1].textContent).toContain("Campeones (empate): Ana y Luis");
    expect(links[1].textContent).toContain("Corregida");
    expect(links[1].getAttribute("href")).toBe("/stats?grupo=g-1&temporada=2026-Q1");
    expect(links[2].textContent).toContain("Campeón: Marta");
    expect(links[2].textContent).toContain("2.º Ana");
  });

  it("explains that no season has closed yet", () => {
    state.competition = competition([]);
    renderWithIntl(<SeasonHistoryContent />);
    expect(screen.getByText(/Aún no se ha cerrado ninguna temporada. El primer campeón saldrá al cerrar la T4 2026./)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Salón de la fama" })).toBeNull();
  });

  it("shows nothing seasonal when the group switched seasons off", () => {
    state.competition = competition([snapshot("2026-Q1", 1, [["ana", 1]], [award("champion", "ana")])], false);
    renderWithIntl(<SeasonHistoryContent />);
    expect(screen.getByText(/Las temporadas están desactivadas en este grupo/)).toBeTruthy();
    expect(screen.queryByText(/Ana/)).toBeNull();
  });

  it("offers a retry when the history fails to load", () => {
    state.competition = undefined;
    state.error = new Error("offline");
    renderWithIntl(<SeasonHistoryContent />);
    expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar el historial de temporadas.");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
  });
});
