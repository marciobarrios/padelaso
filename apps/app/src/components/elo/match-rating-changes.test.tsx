import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { describe, expect, it } from "vitest";
import { computeGroupElo } from "@padelaso/domain/elo";
import type { Match, Player } from "@padelaso/domain/types";
import { MatchRatingChanges } from "./match-rating-changes";

const players: Player[] = ["Ana", "Bruno", "Carla", "Diego", "Eva"].map((name) => ({
  id: name.toLowerCase(), name, emoji: "🎾", groupId: "g", createdAt: "2026-01-01",
}));
const playerMap = new Map(players.map((p) => [p.id, p]));

let n = 0;
function match(team1: string[], team2: string[], score: [number, number][], extra: Partial<Match> = {}): Match {
  n++;
  const date = new Date(Date.UTC(2026, 9, n, 18)).toISOString();
  return {
    id: `m${n}`, groupId: "g", date, createdAt: date, team1, team2,
    sets: score.map(([team1Score, team2Score]) => ({ team1Score, team2Score })), ...extra,
  };
}

function renderFor(target: Match, history: Match[], seasonsEnabled = true) {
  const elo = computeGroupElo("g", [...history, target]);
  renderWithIntl(<MatchRatingChanges match={target} events={elo.events} playerMap={playerMap} seasonsEnabled={seasonsEnabled} timeZone="Europe/Madrid" />);
}

const row = (name: string) => screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr")!;

describe("MatchRatingChanges", () => {
  const settled = Array.from({ length: 10 }, (_, i) =>
    match(["ana", "bruno"], ["carla", "diego"], i % 2 ? [[6, 4]] : [[4, 6]]));

  it("shows season points, the stored before and after, and signed changes", () => {
    const target = match(["ana", "bruno"], ["carla", "diego"], [[6, 2], [6, 3]]);
    renderFor(target, settled);
    expect(within(row("Ana")).getByText("+3")).toBeTruthy();
    expect(within(row("Carla")).getByText("+1")).toBeTruthy();
    expect(within(row("Ana")).getByRole("img", { name: /Variación de Elo: más \d+/ })).toBeTruthy();
    expect(within(row("Carla")).getByRole("img", { name: /Variación de Elo: menos \d+/ })).toBeTruthy();
    expect(within(row("Ana")).getByText(/^De \d+ a \d+$/)).toBeTruthy();
    expect(screen.getByText(/Resultado esperado antes del partido/)).toBeTruthy();
    expect(screen.getByText(/no es exactamente la probabilidad de ganar/)).toBeTruthy();
    expect(screen.getByText(/Los puntos de temporada premian jugar/)).toBeTruthy();
    expect(screen.queryByText(/Corregido/)).toBeNull();
  });

  it("shows a zero change for an even draw", () => {
    const target = match(["ana", "bruno"], ["carla", "diego"], [[6, 4], [4, 6]]);
    renderFor(target, []);
    expect(within(row("Ana")).getByText("+2")).toBeTruthy();
    expect(within(row("Ana")).getByRole("img", { name: "Variación de Elo: sin cambios" })).toBeTruthy();
  });

  it("gives no forecast while a player calibrates, and says why their change is larger", () => {
    const target = match(["ana", "eva"], ["carla", "diego"], [[6, 1]]);
    renderFor(target, settled);
    expect(within(row("Eva")).getByText("Nivel en calibración")).toBeTruthy();
    expect(screen.queryByText(/Resultado esperado/)).toBeNull();
    expect(screen.getByText(/todavía no hay datos suficientes/)).toBeTruthy();
    expect(screen.getByText("Variación mayor: Eva está en calibración.")).toBeTruthy();
  });

  it("does not claim a larger change for a calibrating player whose rating stayed the same", () => {
    const target = match(["ana", "bruno"], ["carla", "diego"], [[6, 4], [4, 6]]);
    renderFor(target, []);
    expect(screen.getByText(/todavía no hay datos suficientes/)).toBeTruthy();
    expect(screen.queryByText(/Variación mayor/)).toBeNull();
  });

  it("says an unfinished or void match does not count, with no numbers", () => {
    const live = match(["ana", "bruno"], ["carla", "diego"], [[3, 2]], { finishedAt: null });
    renderFor(live, settled);
    expect(screen.getByText("Este partido no cuenta para la temporada ni para el nivel Elo.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("reflects an edited result: the numbers come from the replayed history", () => {
    const original = match(["ana", "bruno"], ["carla", "diego"], [[6, 0]]);
    const edited = { ...original, sets: [{ team1Score: 0, team2Score: 6 }] };
    renderFor(edited, settled);
    expect(within(row("Ana")).getByText("+1")).toBeTruthy();
    expect(within(row("Ana")).getByRole("img", { name: /menos/ })).toBeTruthy();
  });

  it("dates a corrected result in the group's timezone", () => {
    const corrected = match(["ana", "bruno"], ["carla", "diego"], [[6, 0]], {
      // 00:30 on 1 November in Madrid.
      resultsCorrectedAt: "2026-10-31T23:30:00Z",
    });
    renderFor(corrected, settled);
    expect(screen.getByText("Corregido el 1 de noviembre")).toBeTruthy();
  });

  it("hides season points when the group has seasons disabled", () => {
    const target = match(["ana", "bruno"], ["carla", "diego"], [[6, 2]]);
    renderFor(target, settled, false);
    expect(screen.queryByRole("columnheader", { name: "Puntos" })).toBeNull();
    expect(screen.queryByText(/puntos de temporada/i)).toBeNull();
  });
});
