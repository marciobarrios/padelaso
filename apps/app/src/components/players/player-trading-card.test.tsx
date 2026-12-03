import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Match, Player } from "@padelaso/domain/types";
import { renderWithIntl } from "@/test/intl";
import { PlayerTradingCard } from "./player-trading-card";

const ana: Player = { id: "ana", name: "Ana", emoji: "🎾", groupId: "g", createdAt: "2026-01-01" };

let n = 0;
function match(score: [number, number]): Match {
  n++;
  const date = new Date(Date.UTC(2026, 9, n, 18)).toISOString();
  return {
    id: `m${n}`, groupId: "g", date, createdAt: date, finishedAt: date,
    team1: ["ana", "bruno"], team2: ["carla", "diego"], sets: [{ team1Score: score[0], team2Score: score[1] }],
  };
}

describe("PlayerTradingCard", () => {
  it("has no streak before the first match", () => {
    renderWithIntl(<PlayerTradingCard player={ana} matches={[]} events={[]} />);
    expect(screen.getByText("0 partidos")).toBeTruthy();
    expect(screen.getByText("Por debutar")).toBeTruthy();
    expect(screen.getByText("Sin racha")).toBeTruthy();
    expect(screen.getByText("0 victorias")).toBeTruthy();
    expect(screen.getByText("Todo el historial")).toBeTruthy();
  });

  it("uses the singular for one match and one win", () => {
    renderWithIntl(<PlayerTradingCard player={ana} matches={[match([6, 2])]} events={[]} period="Temporada 2026-Q4" />);
    expect(screen.getByText("1 partido")).toBeTruthy();
    expect(screen.getAllByText("1 victoria")).toHaveLength(2);
    expect(screen.getByText("Temporada 2026-Q4")).toBeTruthy();
  });

  it("counts a losing streak in the plural", () => {
    renderWithIntl(<PlayerTradingCard player={ana} matches={[match([6, 2]), match([2, 6]), match([3, 6]), match([4, 6])]} events={[]} />);
    expect(screen.getByText("4 partidos")).toBeTruthy();
    expect(screen.getByText("3 derrotas")).toBeTruthy();
    expect(screen.getByRole("article", { name: "Cromo de Ana" })).toBeTruthy();
  });
});
