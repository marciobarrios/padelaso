import { screen } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeGroupElo, type EloMatch } from "@padelaso/domain/elo";
import { PlayerEloCard } from "./player-elo-card";

const matches: EloMatch[] = Array.from({ length: 24 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 7, 1 + i * 4, 18)).toISOString();
  return {
    id: `m${i}`, groupId: "g", date, createdAt: date, team1: ["ana", "bruno"], team2: ["carla", "diego"],
    sets: [i % 3 ? { team1Score: 6, team2Score: 3 } : { team1Score: 3, team2Score: 6 }],
  };
});

describe("PlayerEloCard", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-11-20T12:00:00Z"), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("shows the rating with a text alternative for the trend, per period", async () => {
    const elo = computeGroupElo("g", matches);
    renderWithIntl(<PlayerEloCard playerId="ana" name="Ana" elo={elo} timeZone="Europe/Madrid" seasonsEnabled />);
    expect(screen.getByText(/en los últimos 20 partidos \(/)).toBeTruthy();
    expect(screen.queryByText(/Nivel en calibración/)).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: "T4 2026" }));
    expect(screen.getByText(/en la temporada T4 2026 \(/)).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Todo" }));
    expect(screen.getByText(/en 24 partidos \(/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Todo" }).getAttribute("aria-selected")).toBe("true");
  });

  it("marks a calibrating player and explains it", () => {
    const elo = computeGroupElo("g", matches.slice(0, 3));
    renderWithIntl(<PlayerEloCard playerId="ana" name="Ana" elo={elo} timeZone="Europe/Madrid" seasonsEnabled={false} />);
    expect(screen.getByText("Nivel en calibración · 3/10")).toBeTruthy();
    expect(screen.getByText(/primeros diez partidos/)).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /T\d/ })).toBeNull();
  });

  it("keeps the all-time highest rating when the season has no matches", async () => {
    const elo = computeGroupElo("g", matches.slice(0, 8));
    renderWithIntl(<PlayerEloCard playerId="ana" name="Ana" elo={elo} timeZone="Europe/Madrid" seasonsEnabled />);
    await userEvent.click(screen.getByRole("tab", { name: "T4 2026" }));
    expect(screen.getByText("Sin partidos esta temporada.")).toBeTruthy();
    expect(screen.getByText("Máximo alcanzado")).toBeTruthy();
  });

  it("falls back to the last 20 matches when the season period goes away", async () => {
    const elo = computeGroupElo("g", matches);
    const { rerender } = renderWithIntl(
      <PlayerEloCard playerId="ana" name="Ana" elo={elo} timeZone="Europe/Madrid" seasonsEnabled />,
    );
    await userEvent.click(screen.getByRole("tab", { name: "T4 2026" }));
    rerender(<PlayerEloCard playerId="ana" name="Ana" elo={elo} timeZone="Europe/Madrid" seasonsEnabled={false} />);
    expect(screen.getByRole("tab", { name: "Últimos 20" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/en los últimos 20 partidos \(/)).toBeTruthy();
    expect(screen.queryByText("Sin partidos esta temporada.")).toBeNull();
  });

  it("has no trend for a player without rated matches", () => {
    const elo = computeGroupElo("g", matches);
    renderWithIntl(<PlayerEloCard playerId="eva" name="Eva" elo={elo} timeZone="Europe/Madrid" seasonsEnabled />);
    expect(screen.getByText(/Aún no tiene partidos terminados/)).toBeTruthy();
  });
});
