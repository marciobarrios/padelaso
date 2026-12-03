import { render, renderHook, screen } from "@testing-library/react";
import { IntlProvider, renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { PlayerRating } from "@padelaso/domain/elo";
import { suggestPairings } from "@padelaso/domain/pairings";
import type { Player } from "@padelaso/domain/types";

import { PairingSuggestionCard, team1Percent, useEloLabel } from "./pairing-suggestion";

const player = (id: string, name: string): Player => ({ id, name, emoji: "🎾", groupId: "group", createdAt: "2026-01-01" });
const players = [player("a", "Ana"), player("b", "Luis"), player("c", "Marta"), player("d", "Pablo")];
const rated = (playerId: string, rating: number, matches = 20): PlayerRating => ({
  playerId, rating, matches, provisional: matches < 10, lastMatchId: "m0",
});

const settled = suggestPairings(["a", "b", "c", "d"], [rated("a", 1700), rated("b", 1600), rated("c", 1500), rated("d", 1400)]);

describe("PairingSuggestionCard", () => {
  it("offers the balanced pairs without applying them, and applies them on tap", async () => {
    const onUse = vi.fn();
    renderWithIntl(<PairingSuggestionCard suggestion={settled} players={players} team1={["a", "b"]} team2={["c", "d"]} onUse={onUse} />);
    expect(screen.getByText("Ana y Pablo")).toBeTruthy();
    expect(screen.getByText("Luis y Marta")).toBeTruthy();
    expect(onUse).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Usar estas parejas" }));
    expect(onUse).toHaveBeenCalledWith(["a", "d"], ["b", "c"]);
  });

  it("says so when the teams already match the suggestion, on either side", () => {
    renderWithIntl(<PairingSuggestionCard suggestion={settled} players={players} team1={["c", "b"]} team2={["d", "a"]} onUse={vi.fn()} />);
    expect(screen.getByText("Estáis usando la sugerencia")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Usar estas parejas" })).toBeNull();
  });

  it("warns that the estimate is rough for calibrating and new players", () => {
    const rough = suggestPairings(["a", "b", "c", "d"], [rated("a", 1600), rated("b", 1500), rated("c", 1550, 3)]);
    renderWithIntl(<PairingSuggestionCard suggestion={rough} players={players} team1={["a", "b"]} team2={["c", "d"]} onUse={vi.fn()} />);
    expect(screen.getByText("Estimación aproximada: Marta está en calibración y Pablo aún no tiene partidos.")).toBeTruthy();
  });

  it("has no caveat when everyone has finished calibrating", () => {
    renderWithIntl(<PairingSuggestionCard suggestion={settled} players={players} team1={["a", "b"]} team2={["c", "d"]} onUse={vi.fn()} />);
    expect(screen.queryByText(/Estimación aproximada/)).toBeNull();
  });

  it("joins the names in the visitor's language", () => {
    render(
      <IntlProvider locale="en">
        <PairingSuggestionCard suggestion={settled} players={players} team1={["a", "b"]} team2={["c", "d"]} onUse={vi.fn()} />
      </IntlProvider>,
    );
    expect(screen.getByText("Ana and Pablo")).toBeTruthy();
  });
});

describe("useEloLabel", () => {
  it("marks new and calibrating players", () => {
    const { players: rough } = suggestPairings(["a", "b", "c", "d"], [rated("a", 1612.4), rated("b", 1500), rated("c", 1550, 3)]);
    const { result } = renderHook(useEloLabel, { wrapper: IntlProvider });
    expect(rough.map(result.current)).toEqual(["Elo 1612", "Elo 1500", "Elo 1550 · Nivel en calibración · 3/10", "Nuevo · sin partidos"]);
  });
});

describe("team1Percent", () => {
  it("gives the chosen pairs' chance from the mean ratings", () => {
    const ratings = settled.players;
    expect(team1Percent(ratings, ["a", "b"], ["c", "d"])).toBe(76);
    expect(team1Percent(ratings, ["a", "d"], ["b", "c"])).toBe(50);
  });
});

