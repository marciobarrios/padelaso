import { useState } from "react";
import { act, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { buildSeasonOptions, defaultSeasonId, type GroupSeason, type GroupSeasons, type SeasonStatus } from "@padelaso/domain/season-lifecycle";
import { computeSeasonStandings, getSeasonMatches, seasonKeyOf, type SeasonMatch } from "@padelaso/domain/seasons";
import type { Match, Player } from "@padelaso/domain/types";
import { PlayerCardDialog } from "@/components/players/player-card-dialog";
import { SeasonTab } from "./season-tab";

const TZ = "Europe/Madrid";
const players: Player[] = ["Ana", "Luis", "Marta", "Pablo", "Sara", "Teo"].map((name) => ({
  id: name.toLowerCase(), name, emoji: "🎾", groupId: "g", createdAt: "2026-01-01T00:00:00Z",
  userId: name === "Pablo" ? "me" : null,
}));

let seq = 0;
function m(date: string, team1: string, team2: string, score: [number, number]): Match & SeasonMatch {
  seq++;
  return {
    id: `m${seq}`, groupId: "g", date, createdAt: date, finishedAt: date,
    team1: team1.split(","), team2: team2.split(","), sets: [{ team1Score: score[0], team2Score: score[1] }],
  };
}

function season(year: number, quarter: 1 | 2 | 3 | 4, status: SeasonStatus, extra: Partial<GroupSeason> = {}): GroupSeason {
  const first = (quarter - 1) * 3 + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  const last = new Date(Date.UTC(year, first + 2, 0)).getUTCDate();
  return {
    id: `${year}-${quarter}`, year, quarter, timezone: TZ,
    startsOn: `${year}-${pad(first)}-01`, endsOn: `${year}-${pad(first + 2)}-${last}`,
    startsAt: `${year}-${pad(first)}-01T00:00:00Z`,
    endsAt: quarter === 4 ? `${year + 1}-01-01T00:00:00Z` : `${year}-${pad(first + 3)}-01T00:00:00Z`,
    closesAt: quarter === 4 ? `${year + 1}-01-08T00:00:00Z` : `${year}-${pad(first + 3)}-08T00:00:00Z`,
    ruleVersion: 1, status, backfilledAt: null, closedAt: status === "closed" ? "2026-04-08T00:00:00Z" : null, correctedAt: null,
    ...extra,
  };
}

const matches = [
  // Q1 2026 (closed, retroactive): Ana and Luis win.
  m("2026-02-10T19:00:00Z", "ana,luis", "marta,pablo", [6, 2]),
  // Q3 2026 (closing): Marta and Sara win.
  m("2026-09-20T18:00:00Z", "marta,sara", "ana,pablo", [6, 4]),
  // Q4 2026 (active): Ana and Luis 6 pts; Marta 4; Pablo 4 on the tie-break; Sara 3; Teo 1.
  m("2026-10-03T18:00:00Z", "ana,luis", "marta,sara", [6, 4]),
  m("2026-10-10T18:00:00Z", "ana,luis", "pablo,sara", [6, 1]),
  m("2026-10-17T18:00:00Z", "marta,pablo", "sara,teo", [6, 4]),
];

const tables = ["2026-Q1", "2026-Q3", "2026-Q4"].map((key) => {
  const { season: k, standings, leaders } = computeSeasonStandings(matches, { timeZone: TZ, season: key });
  return { season: k, standings, leaders };
});

function groupSeasons(current: GroupSeason[]): GroupSeasons {
  return { groupId: "g", timezone: TZ, seasonsEnabled: true, seasons: current };
}

function Harness({ seasons }: { seasons: GroupSeasons }) {
  const options = buildSeasonOptions(seasons, tables);
  const [selected, setSelected] = useState(defaultSeasonId(options)!);
  const season = options.find((option) => option.season.id === selected)!.season;
  return (
    <PlayerCardDialog players={players} matches={matches} events={[]} period="Todo el historial">
      <SeasonTab
        groupId="g"
        options={options}
        season={season}
        tables={tables}
        awards={[]}
        snapshots={[]}
        ratings={[]}
        playerMap={new Map(players.map((player) => [player.id, player]))}
        seasonMatches={getSeasonMatches(matches, { timeZone: TZ, season: seasonKeyOf(season) })}
        onSelectSeason={setSelected}
        myPlayerId="pablo"
        highlightedPlayerId={null}
      />
    </PlayerCardDialog>
  );
}

const fourSeasons = groupSeasons([
  season(2026, 1, "closed", { backfilledAt: "2026-11-30T15:00:00Z", correctedAt: "2026-02-03T10:00:00Z" }),
  season(2026, 2, "closed"),
  // Local midnight in Madrid (CEST), 7 days after the quarter ends.
  season(2026, 3, "closing", { closesAt: "2026-10-07T22:00:00Z" }),
  season(2026, 4, "active"),
]);

describe("SeasonTab", () => {
  it("opens on the current season with ranks, shared places and the viewer's next position", () => {
    renderWithIntl(<Harness seasons={fourSeasons} />);

    expect(screen.getByRole("heading", { name: "Temporada T4 2026" })).toBeTruthy();
    expect(screen.getByText(/Del 1 de octubre al 31 de diciembre/)).toBeTruthy();
    const rows = within(screen.getByRole("region", { name: /Clasificación/ })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent?.match(/^\d+/)?.[0])).toEqual(["1", "1", "3", "4", "5", "6"]);
    expect(rows[0].textContent).toContain("Puesto 1, empatado");
    // MAR-434: the row's button says the place, not only «Ver cromo de …».
    expect(within(rows[0]).getByRole("button", { name: /^Puesto 1, empatado, Ver cromo de / })).toBeTruthy();
    expect(rows[3].textContent).toContain("Pablo");
    expect(rows[3].textContent).toContain("desempate");
    // Pablo (the viewer) has Marta's points but loses the tie-break.
    expect(screen.getByText(/Mismos puntos que Marta: decide el desempate/)).toBeTruthy();
    expect(screen.getByText(/está en cierre hasta el 7 de octubre/)).toBeTruthy();
  });

  it("steps between seasons with the arrows, skipping quarters without matches", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness seasons={fourSeasons} />);
    expect((screen.getByRole("button", { name: "Temporada siguiente" }) as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByRole("button", { name: "Temporada anterior" }));
    expect(screen.getByRole("heading", { name: "Temporada T3 2026" })).toBeTruthy();
    expect(screen.getByText("Podio provisional y clasificación")).toBeTruthy();

    // T2 has no matches: straight to T1, closed and retroactive, with no next-position hint.
    await user.click(screen.getByRole("button", { name: "Temporada anterior" }));
    expect(screen.getByRole("heading", { name: "Temporada T1 2026" })).toBeTruthy();
    expect(screen.getByText("Retroactiva")).toBeTruthy();
    expect(screen.getByText("Corregido el 3 de febrero")).toBeTruthy();
    // No snapshot in this harness: the table is not called final yet.
    expect(screen.getByText("Clasificación de la temporada")).toBeTruthy();
    expect(screen.queryByText(/pts del|Mismos puntos|Vas primero|Empatado con/)).toBeNull();
    expect((screen.getByRole("button", { name: "Temporada anterior" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows everyone at 0 pts before the first match of a new season", () => {
    renderWithIntl(<Harness seasons={groupSeasons([season(2026, 4, "closed"), season(2027, 1, "active")])} />);
    expect(screen.getByRole("heading", { name: "Temporada T1 2027" })).toBeTruthy();
    expect(screen.getByText(/Aún no hay partidos esta temporada/)).toBeTruthy();
    expect(screen.getAllByText("Sin puesto")).toHaveLength(players.length);
    // Each 0-pts row opens that player's card, like the standings.
    expect(screen.getAllByRole("button", { name: /^Sin puesto, Ver cromo de / })).toHaveLength(players.length);
  });

  it("explains a tie-break from its own control, not the player card", async () => {
    // jsdom has no matchMedia; the drawer (vaul) reads it.
    window.matchMedia ??= ((query: string) => ({
      matches: false, media: query, onchange: null, addListener() {}, removeListener() {},
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    // vaul calls onAnimationEnd from a 500 ms timer after opening. On a real
    // clock it can fire after the DOM is torn down and fail the run (MAR-378),
    // so this test owns the clock and runs that timer, and the focus timer
    // the drawer's unmount queues, before it ends.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { unmount } = renderWithIntl(<Harness seasons={fourSeasons} />);
      await user.click(screen.getByRole("button", { name: "Por qué decide el desempate" }));
      expect(await screen.findByText(/Empate a puntos: decide quién tiene más victorias/)).toBeTruthy();
      expect(screen.queryByRole("dialog", { name: /Cromo de/ })).toBeNull();
      await act(() => vi.runOnlyPendingTimersAsync());
      unmount();
      await act(() => vi.runOnlyPendingTimersAsync());
    } finally {
      vi.useRealTimers();
    }
  });

  it("only links the closing season from the banner when it has matches", () => {
    const seasons = groupSeasons([
      season(2026, 1, "closed", { backfilledAt: "2026-11-30T15:00:00Z" }),
      season(2026, 2, "closing", { closesAt: "2026-07-07T22:00:00Z" }),
      season(2026, 4, "active"),
    ]);
    renderWithIntl(<Harness seasons={seasons} />);
    expect(screen.getByText(/La temporada T2 2026 está en cierre/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ver T2 2026" })).toBeNull();
  });
});

describe("SeasonTab rank movement", () => {
  it("leaves deleted players out of the replay, as the stored table does", () => {
    // Teo (deleted this quarter) led before the last day; without him Ana and
    // Luis climb one place, not two.
    const played = [
      m("2026-10-01T18:00:00Z", "teo,sara", "ana,luis", [6, 0]),
      m("2026-10-08T18:00:00Z", "ana,luis", "marta,pablo", [6, 0]),
    ];
    const stored = computeSeasonStandings(played, {
      timeZone: TZ, season: "2026-Q4", deletedPlayers: new Map([["teo", "2026-11-01T00:00:00Z"]]),
    });
    const q4 = season(2026, 4, "active");
    renderWithIntl(
      <PlayerCardDialog players={players} matches={played} events={[]} period="Todo el historial">
        <SeasonTab
          groupId="g"
          options={[{ season: q4, selectable: true }]}
          season={q4}
          tables={[{ season: stored.season, standings: stored.standings, leaders: stored.leaders }]}
          awards={[]}
          snapshots={[]}
          ratings={[]}
          playerMap={new Map(players.filter((p) => p.id !== "teo").map((p) => [p.id, p]))}
          seasonMatches={played}
          onSelectSeason={() => {}}
          myPlayerId={null}
          highlightedPlayerId={null}
        />
      </PlayerCardDialog>,
    );
    expect(screen.getAllByLabelText("Sube 1 puesto en la última jornada")).toHaveLength(2);
  });
});
