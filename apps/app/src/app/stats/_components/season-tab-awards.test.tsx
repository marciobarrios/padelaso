import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SeasonSnapshot, StoredSeasonAward } from "@padelaso/data/queries";
import type { GroupSeason, SeasonStatus } from "@padelaso/domain/season-lifecycle";
import { standingsTable, type SeasonMatch, type SeasonStanding } from "@padelaso/domain/seasons";
import type { Player } from "@padelaso/domain/types";
import { PlayerCardDialog } from "@/components/players/player-card-dialog";
import { SeasonTab } from "./season-tab";

const TZ = "Europe/Madrid";
const players: Player[] = ["Ana", "Luis", "Marta", "Pablo"].map((name) => ({
  id: name.toLowerCase(), name, emoji: "🎾", groupId: "g", createdAt: "2026-01-01T00:00:00Z",
  userId: name === "Pablo" ? "me" : null,
}));

function season(quarter: 1 | 2 | 3 | 4, status: SeasonStatus, extra: Partial<GroupSeason> = {}): GroupSeason {
  const first = (quarter - 1) * 3 + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    id: `2026-${quarter}`, year: 2026, quarter, timezone: TZ,
    startsOn: `2026-${pad(first)}-01`, endsOn: `2026-${pad(first + 2)}-30`,
    startsAt: `2026-${pad(first)}-01T00:00:00Z`, endsAt: `2026-${pad(first + 3)}-01T00:00:00Z`,
    closesAt: `2026-${pad(first + 3)}-08T00:00:00Z`, ruleVersion: 1, status, backfilledAt: null,
    closedAt: status === "closed" ? `2026-${pad(first + 3)}-08T00:00:00Z` : null, correctedAt: null,
    ...extra,
  };
}

const tally = (playerId: string, rank: number, points: number, matches: number) => ({
  rank,
  tally: { playerId, matches, wins: Math.floor(points / 3), draws: 0, losses: 0, points, gamesFor: 0, gamesAgainst: 0 },
});

const at = "2026-04-08T10:00:00Z";
const champion = (playerId: string, points: number): StoredSeasonAward =>
  ({ award: "champion", playerId, weekStart: null, evidence: { rank: 1, points, matches: 8 }, grantedAt: at });
const podium = (playerId: string, rank: number, points: number): StoredSeasonAward =>
  ({ award: "podium", playerId, weekStart: null, evidence: { rank, points, matches: 8 }, grantedAt: at });
const mostMatches = (playerId: string, matches: number): StoredSeasonAward =>
  ({ award: "most_matches", playerId, weekStart: null, evidence: { matches }, grantedAt: at });

function snapshot(
  key: string,
  version: number,
  kind: SeasonSnapshot["kind"],
  ranked: ReturnType<typeof tally>[],
  awards: StoredSeasonAward[],
  takenAt = at,
): SeasonSnapshot {
  return {
    season: key, version, kind, correctionId: kind === "correction" ? "c1" : null, ruleVersion: 1, takenAt,
    standings: standingsTable(key, ranked), awards,
    champions: awards.filter((a) => a.award === "champion").map((a) => a.playerId),
    podium: [],
  };
}

function renderTab({
  selected,
  options = [selected],
  standings = [],
  awards = [],
  snapshots = [],
  matches = [],
}: {
  selected: GroupSeason;
  options?: GroupSeason[];
  standings?: SeasonStanding[];
  awards?: StoredSeasonAward[];
  snapshots?: SeasonSnapshot[];
  matches?: SeasonMatch[];
}) {
  const key = `2026-Q${selected.quarter}`;
  return renderWithIntl(
    <PlayerCardDialog players={players} matches={[]} events={[]} period="Todo el historial">
      <SeasonTab
        groupId="g-1"
        options={options.map((s) => ({ season: s, selectable: true }))}
        season={selected}
        tables={standings.length ? [{ season: key, standings, leaders: [] }] : []}
        awards={awards}
        snapshots={snapshots}
        ratings={[]}
        playerMap={new Map(players.map((p) => [p.id, p]))}
        seasonMatches={matches}
        onSelectSeason={() => {}}
        myPlayerId="pablo"
        highlightedPlayerId={null}
      />
    </PlayerCardDialog>,
  );
}

const liveTable = standingsTable("2026-Q1", [tally("luis", 1, 30, 10), tally("ana", 2, 21, 9), tally("pablo", 3, 12, 4)]).standings;

afterEach(() => vi.restoreAllMocks());

/** Eligible matches of a quarter, for the recap's match count. */
const played = (count: number, month: string): SeasonMatch[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${month}${i}`, date: `2026-${month}-${String(i + 2).padStart(2, "0")}T18:00:00Z`,
    createdAt: `2026-${month}-${String(i + 2).padStart(2, "0")}T18:00:00Z`, finishedAt: "2026-01-01T00:00:00Z",
    team1: ["ana", "luis"], team2: ["marta", "pablo"], sets: [{ team1Score: 6, team2Score: 2 }],
  }));

describe("SeasonTab awards and recap", () => {
  it("renders a closed season from its latest snapshot, not the live table", () => {
    const q1 = season(1, "closed", { backfilledAt: "2026-11-30T15:00:00Z" });
    const v1 = snapshot("2026-Q1", 1, "retroactive",
      [tally("ana", 1, 24, 8), tally("luis", 2, 18, 8), tally("pablo", 3, 9, 4)],
      [champion("ana", 24), podium("ana", 1, 24), podium("luis", 2, 18), mostMatches("ana", 8), mostMatches("luis", 8)],
      "2026-12-01T23:30:00Z");
    const v2 = snapshot("2026-Q1", 2, "correction",
      [tally("ana", 1, 24, 8), tally("luis", 1, 24, 8), tally("pablo", 3, 9, 4)],
      [champion("ana", 24), champion("luis", 24), podium("ana", 1, 24), podium("luis", 1, 24),
        mostMatches("ana", 8), mostMatches("luis", 8)],
      "2026-12-03T09:00:00Z");
    renderTab({ selected: q1, standings: liveTable, snapshots: [v1, v2], matches: played(9, "02") });

    expect(screen.getByText("Podio final")).toBeTruthy();
    expect(screen.getByText("9 partidos · 3 jugadores")).toBeTruthy();
    expect(screen.getByText("Campeones (empate): Ana y Luis")).toBeTruthy();
    // Pablo is 3rd with 4 matches: his place is vacant, nobody is promoted.
    const places = within(screen.getByRole("list", { name: "Podio" })).getAllByRole("listitem");
    expect(places.map((place) => place.textContent)).toEqual(["🥇1.ºAna y Luis24 pts", "🥉3.ºDesierto"]);
    expect(screen.getByText(/nadie sube en su lugar/)).toBeTruthy();
    // Under the champion and on each trophy won.
    expect(screen.getAllByText("Otorgado con carácter retroactivo el 2 de diciembre")).toHaveLength(2);
    // The champion changed in version 2; the podium notes the correction, Incombustible did not change.
    const corrected = screen.getAllByText("Corregido el 3 de diciembre");
    expect(corrected).toHaveLength(1);

    // Final table from the snapshot (the live one has Luis alone at the top).
    const table = within(screen.getByRole("region", { name: "Clasificación final" })).getAllByRole("listitem");
    expect(table.map((row) => row.textContent?.match(/^\d+/)?.[0])).toEqual(["1", "1", "3"]);

    const trophies = screen.getByRole("region", { name: "Trofeos" });
    expect(within(trophies).queryByText("en juego")).toBeNull();
    const incombustible = within(trophies).getByText("Incombustible").closest("li")!;
    expect(incombustible.textContent).toContain("Ana");
    expect(incombustible.textContent).toContain("Luis");
    expect(incombustible.textContent).toContain("T1 2026");
    expect(incombustible.textContent).toContain("Otorgado con carácter retroactivo el 2 de diciembre");
    expect(within(trophies).getByText("Mejor porcentaje de victorias").closest("li")!.textContent)
      .toContain("Desierto: nadie llegó a 15 partidos");
    expect(screen.getByRole("button", { name: "Compartir resumen" })).toBeTruthy();
  });

  it("dates each corrected unbeaten week beside it", () => {
    const week = (playerId: string, weekStart: string): StoredSeasonAward =>
      ({ award: "unbeaten_week", playerId, weekStart, evidence: { matches: 3 }, grantedAt: at });
    const table = [tally("ana", 1, 24, 8), tally("luis", 2, 18, 8)];
    const v1 = snapshot("2026-Q1", 1, "closure", table, [week("ana", "2026-01-05"), week("ana", "2026-02-02")]);
    const v2 = snapshot("2026-Q1", 2, "correction", table, [week("luis", "2026-01-05"), week("ana", "2026-02-02")], "2026-05-04T09:00:00Z");
    const v3 = snapshot("2026-Q1", 3, "correction", table, [week("luis", "2026-01-05"), week("luis", "2026-02-02")], "2026-06-08T09:00:00Z");
    renderTab({ selected: season(1, "closed"), snapshots: [v1, v2, v3], matches: played(2, "02") });
    const card = within(screen.getByRole("region", { name: "Trofeos" })).getByText("Semana invicta").closest("li")!;
    const rows = within(card).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toContain("Corregido el 4 de mayo");
    expect(rows[1]).toContain("Corregido el 8 de junio");
    expect(within(card).getAllByText(/Corregido el/)).toHaveLength(2);
  });

  it("says when a closed season had no champion", () => {
    const q3 = season(3, "closed");
    const v1 = snapshot("2026-Q3", 1, "closure", [tally("ana", 1, 6, 2), tally("luis", 2, 4, 2)], [mostMatches("ana", 2), mostMatches("luis", 2)]);
    renderTab({ selected: q3, snapshots: [v1], matches: played(2, "08") });
    expect(screen.getByText("Sin campeón esta temporada")).toBeTruthy();
    expect(screen.getAllByText("Desierto")).toHaveLength(2);
    expect(screen.queryByText(/retroactivo/)).toBeNull();
    expect(screen.queryByText(/Corregido/)).toBeNull();
  });

  it("waits for the snapshot before calling a closed season final", () => {
    renderTab({ selected: season(1, "closed"), standings: liveTable });
    expect(screen.getByText(/El resumen final de esta temporada aún no está listo/)).toBeTruthy();
    expect(screen.queryByText("Podio final")).toBeNull();
    expect(screen.queryByRole("region", { name: "Clasificación final" })).toBeNull();
    expect(screen.getByRole("region", { name: "Clasificación de la temporada" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Trofeos" })).toBeNull();
  });

  it("shows a closing season's provisional podium without champion wording", () => {
    const q1 = season(1, "closing");
    renderTab({
      selected: q1,
      standings: liveTable,
      awards: [champion("luis", 30), podium("luis", 1, 30), podium("ana", 2, 21), mostMatches("luis", 10)],
    });
    expect(screen.getByText("Podio provisional")).toBeTruthy();
    expect(screen.getByText("Va primero: Luis")).toBeTruthy();
    expect(screen.queryByText(/^(Campeón:|Campeones \(empate\))/)).toBeNull();
    expect(screen.getByText("Sin ocupar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compartir resumen" })).toBeNull();
    expect(screen.getByText("Logros de la temporada")).toBeTruthy();
  });

  it("lists live logros, who holds them now, and the viewer's way to the trophies", () => {
    vi.useFakeTimers({ now: new Date("2026-03-20T12:00:00Z"), toFake: ["Date"] });
    const q1 = season(1, "active");
    renderTab({
      selected: q1,
      standings: liveTable,
      awards: [
        mostMatches("luis", 10),
        { award: "unbeaten_week", playerId: "ana", weekStart: "2026-03-02", evidence: { matches: 3 }, grantedAt: at },
        { award: "unbeaten_week", playerId: "luis", weekStart: "2026-03-16", evidence: { matches: 3 }, grantedAt: at },
        { award: "giant_killer", playerId: "ana", weekStart: null,
          evidence: { matchId: "m9", expected: 0.31, teamRating: 1400, opponentRating: 1560 }, grantedAt: at },
      ],
    });
    vi.useRealTimers();

    const logros = screen.getByRole("region", { name: "Logros de la temporada" });
    expect(within(logros).getByText("en juego")).toBeTruthy();
    expect(within(logros).getByText("Incombustible").closest("li")!.textContent).toContain("Ahora mismo: Luis");
    // Ana's week has ended; Luis's is this week.
    const weeks = within(within(logros).getByText("Semana invicta").closest("li")!).getAllByRole("listitem");
    expect(weeks[0].textContent).toContain("Conseguido");
    expect(weeks[1].textContent).toContain("En juego");
    expect(within(logros).getByRole("link", { name: "Ver partido" }).getAttribute("href")).toBe("/matches/m9");
    expect(within(logros).getByText("En racha").closest("li")!.textContent).toContain("Aún nadie: hacen falta 4 victorias seguidas");

    // Pablo has 4 matches.
    const progress = screen.getByRole("list", { name: "Tu camino a los trofeos" });
    expect(within(progress).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "🏆 Campeón de la temporada: llevas 4 de 6 partidos",
      "📈 Mayor subida: llevas 4 de 10 partidos",
      "🎯 Mejor porcentaje de victorias: llevas 4 de 15 partidos",
    ]);
    expect(screen.queryByText("Podio provisional")).toBeNull();
  });

  it("starts a new quarter at zero while the previous one closes (rollover)", () => {
    const closing = season(4, "closing", { year: 2025, id: "2025-4", closesAt: "2026-01-07T23:00:00Z" });
    const q1 = season(1, "active");
    renderTab({ selected: q1, options: [q1, closing] });
    expect(screen.getByText(/Aún no hay partidos esta temporada/)).toBeTruthy();
    expect(screen.getByText(/La temporada T4 2025 está en cierre hasta el 7 de enero/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Logros de la temporada" })).toBeNull();
    expect(screen.queryByText(/Podio/)).toBeNull();
    expect(screen.getByRole("link", { name: "Campeones y salón de la fama" }).getAttribute("href")).toBe("/stats/temporadas");
  });

  it("shares a link with no names when the browser cannot share", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const q3 = season(3, "closed");
    renderTab({ selected: q3, snapshots: [snapshot("2026-Q3", 1, "closure", [tally("ana", 1, 6, 2)], [])] });
    await user.click(screen.getByRole("button", { name: "Compartir resumen" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/temporada?grupo=g-1&temporada=2026-Q3`);
    expect(screen.getByText("Enlace copiado. Solo lo abren los miembros del grupo.").getAttribute("role")).toBe("status");
  });
});
