import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, MatchEvent, MatchVote, Player } from "@padelaso/domain/types";
import { computeSeasons } from "@padelaso/domain/seasons";
import { computeGroupElo, type GroupElo } from "@padelaso/domain/elo";
import type { Competition } from "@/lib/db-hooks";
import { StatsPageContent } from "./stats-page-content";

const { state, setActiveGroupId, refresh } = vi.hoisted(() => ({
  setActiveGroupId: vi.fn(),
  refresh: vi.fn(),
  state: {
    groupId: "group", seasonsEnabled: false, players: [] as Player[], matches: [] as Match[],
    events: [] as MatchEvent[], votes: [] as MatchVote[], competition: undefined as Competition | undefined,
    elo: undefined as GroupElo | undefined,
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({
    activeGroup: { id: state.groupId, seasonsEnabled: state.seasonsEnabled },
    groups: [
      { id: state.groupId, name: "Grupo", emoji: "🎾" },
      { id: "friends", name: "Amigos del jueves", emoji: "🍻" },
    ],
    setActiveGroupId,
  }),
}));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: "user-ana" } }),
}));
vi.mock("@/components/layout/page-header", () => ({
  TabHeader: () => <h1>Stats</h1>,
}));
vi.mock("@/lib/db-hooks", () => ({
  usePlayers: () => ({ players: state.players, loaded: true }),
  useMatches: () => ({ matches: state.matches, loaded: true }),
  useAllMatchEvents: () => ({ events: state.events, loaded: true }),
  useAllMatchVotes: () => ({ votes: state.votes, loaded: true }),
  useGroupElo: () => ({ elo: state.elo }),
  useCompetition: () => ({ competition: state.competition, error: undefined, retry: () => {} }),
}));

/** What the database projections hold for `state.matches` in Madrid. */
function competitionFor(groupId: string): Competition {
  const TZ = "Europe/Madrid";
  const season = (year: number, quarter: 1 | 2 | 3 | 4, status: "active" | "closed") => ({
    id: `${groupId}-${year}-${quarter}`, year, quarter, timezone: TZ,
    startsOn: `${year}-${String((quarter - 1) * 3 + 1).padStart(2, "0")}-01`,
    endsOn: quarter === 4 ? `${year}-12-31` : `${year}-03-31`,
    startsAt: "", endsAt: quarter === 4 ? `${year + 1}-01-01T00:00:00Z` : `${year}-04-01T00:00:00Z`, closesAt: "",
    ruleVersion: 1, status, backfilledAt: null, closedAt: null, correctedAt: null,
  });
  return {
    groupId,
    seasons: { groupId, timezone: TZ, seasonsEnabled: true, seasons: [season(2026, 1, "closed"), season(2026, 4, "active")] },
    standings: computeSeasons(state.matches, { timeZone: TZ }).map(({ season: key, standings, leaders }) => ({ season: key, standings, leaders })),
    awards: [],
    snapshots: [],
    challenges: [],
  };
}

describe("statistics", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(new Date("2026-11-05T12:00:00Z").getTime());
    state.groupId = "group";
    state.seasonsEnabled = false;
    state.competition = undefined;
    state.elo = undefined;
    state.votes = [];
    state.players = ["Ana", "Bruno", "Carla", "Diego"].map((name) => ({
      id: name.toLowerCase(), name, emoji: "🎾", groupId: "group", createdAt: "2026-01-01",
      userId: name === "Ana" ? "user-ana" : null,
    }));
    state.matches = ["2026-01-01", "2026-11-04"].map((date, index) => ({
      id: `match-${index}`, date, createdAt: date, groupId: "group",
      team1: ["ana", "bruno"], team2: ["carla", "diego"],
      sets: [{ team1Score: 6, team2Score: 2 }],
    }));
    state.events = [
      { id: "old", matchId: "match-0", playerId: "ana", type: "ace", createdAt: "2026-01-01" },
      { id: "new", matchId: "match-1", playerId: "ana", type: "ace", createdAt: "2026-11-04" },
      { id: "other", matchId: "match-1", playerId: "bruno", type: "doble_falta", createdAt: "2026-11-04" },
    ];
  });

  it("links players to their profile from every tab, without nesting controls", async () => {
    const user = userEvent.setup();
    const { container } = renderWithIntl(<StatsPageContent />);
    await user.click(screen.getByRole("radio", { name: "Resultados" }));
    const results = screen.getByRole("region", { name: "Resultados" });
    expect(within(results).getAllByRole("link").map((link) => link.getAttribute("href"))).toContain("/players/ana");
    await user.click(screen.getByRole("tab", { name: "Eventos" }));
    await user.click(screen.getByRole("button", { name: "Clasificación de Ace" }));
    expect(screen.getAllByRole("link", { name: /Ana/ }).some((link) => link.getAttribute("href") === "/players/ana")).toBe(true);
    expect(container.querySelector("a a, a button, button a, button button")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Parejas" }));
    expect(screen.getAllByRole("link", { name: /Carla/ })[0].getAttribute("href")).toBe("/players/carla");
  });

  it("keeps MVP collapsed under Resultados, with Combos listed after it when there is no season", async () => {
    const user = userEvent.setup();
    state.players.push({ id: "eva", name: "Eva", emoji: "🎾", groupId: "group", createdAt: "2026-11-04" });
    state.matches.push({ ...state.matches[1], id: "match-2", team2: ["carla", "eva"] });
    state.events.push({ ...state.events[1], id: "another-ace" });
    state.votes = [{
      id: "mvp", matchId: "match-1", voterPlayerId: "bruno",
      votedForPlayerId: "ana", voteType: "mvp", createdAt: "2026-11-04",
    }];
    renderWithIntl(<StatsPageContent />);
    await user.click(screen.getByRole("radio", { name: "Resultados" }));

    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
      "Stats", "Resultados", "MVP", "Combos", "Francotirador", "Pregúntale a tu asistente",
    ]);
    // A player with few matches is listed with the rest, not set apart.
    expect(within(screen.getByRole("region", { name: "Resultados" }))
      .getAllByRole("link").some((link) => link.getAttribute("href") === "/players/eva")).toBe(true);

    const mvp = screen.getByRole("heading", { name: "MVP" }).closest("details");
    const summary = mvp?.querySelector("summary");
    if (!mvp || !summary) throw new Error("Expected MVP to be collapsible");
    expect(mvp.open).toBe(false);
    await user.click(summary);
    expect(within(mvp).getByRole("link", { name: /Ana/ }).getAttribute("href")).toBe("/players/ana");

    const combos = screen.getByRole("region", { name: "Combos" });
    expect(within(combos).getByRole("link", { name: /Ana/ }).getAttribute("href")).toBe("/players/ana");
  });

  // The Temporada part used to repeat the whole Resultados part under the season.
  it("shows the season's Combos in Temporada, and Resultados only in its own part", async () => {
    const user = userEvent.setup();
    state.seasonsEnabled = true;
    state.competition = competitionFor("group");
    state.events.push({ ...state.events[1], id: "another-ace" });
    state.votes = [{
      id: "mvp", matchId: "match-1", voterPlayerId: "bruno",
      votedForPlayerId: "ana", voteType: "mvp", createdAt: "2026-11-04",
    }];
    renderWithIntl(<StatsPageContent />);

    expect(screen.getByRole("region", { name: "Combos" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Resultados" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "MVP" })).toBeNull();

    await user.click(screen.getByRole("radio", { name: "Resultados" }));
    expect(screen.getByRole("region", { name: "Resultados" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "MVP" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Combos" })).toBeNull();
  });

  it("ranks only by Nivel Elo, with an unranked Resultados list of all time beside it", async () => {
    const user = userEvent.setup();
    state.players.push({ id: "eva", name: "Eva", emoji: "🎾", groupId: "group", createdAt: "2026-01-01" });
    state.matches.push({
      ...state.matches[0], id: "match-2", date: "2026-01-02", createdAt: "2026-01-02",
      team1: ["diego", "eva"], team2: ["ana", "bruno"],
    });
    state.elo = computeGroupElo("group", state.matches);
    renderWithIntl(<StatsPageContent />);

    // Without seasons, Ranking opens on Nivel Elo; Resultados is the toggle's other part.
    expect(screen.getAllByRole("radio").map((option) => option.textContent)).toEqual(["Nivel Elo", "Resultados"]);
    const eloRows = within(screen.getByRole("region", { name: "Nivel Elo" })).getAllByRole("link");
    expect(eloRows).toHaveLength(5);
    expect(screen.queryByText("Índice")).toBeNull();

    await user.click(screen.getByRole("radio", { name: "Resultados" }));

    const results = screen.getByRole("region", { name: "Resultados" });
    const rows = within(results).getAllByRole("link");
    // Most matches first (Ana, Bruno and Diego 3, Carla 2, Eva 1), with no positions.
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["ana", "bruno", "diego", "carla", "eva"].map((id) => `/players/${id}`));
    const ana = rows[0].closest<HTMLElement>("[data-slot=card]")!;
    expect(within(ana).getByText("67% de victorias")).toBeTruthy();
    expect(within(ana).queryByText("1")).toBeNull();
    expect(within(results).getByText(/^Todo el historial/)).toBeTruthy();
  });

  it("keeps the active quarter across tabs and includes earlier matches when clearing the period", async () => {
    const user = userEvent.setup();
    state.seasonsEnabled = true;
    state.competition = competitionFor("group");
    renderWithIntl(<StatsPageContent />);

    expect(screen.getByRole("tab", { name: "Ranking" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: "Temporada T4 2026" })).toBeTruthy();
    // Only this season's match counts.
    expect(screen.getByText("Partidos").previousElementSibling?.textContent).toBe("1");
    // The viewer is linked to Ana, who shares 1st with Bruno.
    expect(screen.getByText(/Empatado con Bruno en cabeza/)).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Parejas" }));
    expect(screen.getByText("Partidos").previousElementSibling?.textContent).toBe("1");
    await user.click(screen.getByRole("button", { name: "Temporada T4 2026" }));
    screen.getByRole("button", { name: "Todo el historial" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Partidos").previousElementSibling?.textContent).toBe("2");
  });

  it("hides Temporada when the group switched seasons off", () => {
    state.competition = { ...competitionFor("group"), seasons: { ...competitionFor("group").seasons, seasonsEnabled: false } };
    renderWithIntl(<StatsPageContent />);
    expect(screen.queryByRole("tab", { name: "Temporada" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Ranking" }).getAttribute("aria-selected")).toBe("true");
  });

  describe("a shared season link", () => {
    beforeEach(() => {
      state.seasonsEnabled = true;
      state.competition = competitionFor("group");
    });

    it("opens the linked season of the active group", () => {
      renderWithIntl(<StatsPageContent link={{ groupId: "group", season: "2026-Q1" }} />);
      expect(screen.getByRole("heading", { name: "Temporada T1 2026" })).toBeTruthy();
      expect(screen.queryByText(/otro de tus grupos|No puedes ver/)).toBeNull();
    });

    it("offers to switch to another of the viewer's groups, and stays on the current season meanwhile", async () => {
      const user = userEvent.setup();
      renderWithIntl(<StatsPageContent link={{ groupId: "friends", season: "2026-Q1" }} />);
      expect(screen.getByRole("heading", { name: "Temporada T4 2026" })).toBeTruthy();
      expect(screen.getByText(/Este resumen es de otro de tus grupos: 🍻 Amigos del jueves/)).toBeTruthy();
      // Whatever tab is open, the switch lands on the season.
      await user.click(screen.getByRole("tab", { name: "Eventos" }));
      await user.click(screen.getByRole("button", { name: "Ver en Amigos del jueves" }));
      expect(screen.getByRole("tab", { name: "Ranking", selected: true })).toBeTruthy();
      expect(setActiveGroupId).toHaveBeenCalledWith("friends");
      expect(refresh).toHaveBeenCalled();
    });

    it("shows nothing of a group the viewer is not in", () => {
      renderWithIntl(<StatsPageContent link={{ groupId: "strangers", season: "2026-Q1" }} />);
      expect(screen.getByText("No puedes ver esa temporada: solo la ven los miembros de su grupo.")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Temporada T4 2026" })).toBeTruthy();
    });

    it("falls back to the current season when the linked one has no matches", () => {
      renderWithIntl(<StatsPageContent link={{ groupId: "group", season: "2025-Q2" }} />);
      expect(screen.getByRole("heading", { name: "Temporada T4 2026" })).toBeTruthy();
    });
  });
});
