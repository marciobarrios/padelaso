import { act, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomePageContent } from "./home-page-content";
import { GroupDataHydrator } from "@/lib/swr-hydration";
import { mapMatch, mapPlayer } from "@/lib/mappers";
import { IntlProvider } from "@/test/intl";

const { state, query } = vi.hoisted(() => ({
  state: { groupId: "group-a", upcoming: { upcoming: [] as unknown[] | undefined, failed: false } },
  query: vi.fn(),
}));

vi.mock("@/components/group/group-switcher", () => ({ GroupSwitcher: () => null }));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({ activeGroup: { id: state.groupId } }),
}));
// These sections have their own data.
vi.mock("@/components/season/home-season-card", () => ({ HomeSeasonCard: () => null }));
vi.mock("@/components/match/upcoming-matches", () => ({ UpcomingMatches: () => null }));
vi.mock("./home-stats", () => ({ HomeStats: () => null }));
vi.mock("@/lib/db-hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db-hooks")>()),
  useCompetition: () => ({ competition: {}, error: undefined, retry: () => {} }),
  useAllMatchEvents: () => ({ events: [], loaded: true }),
  useUpcomingMatches: () => state.upcoming,
}));
vi.mock("@/components/match/match-card", () => ({
  MatchCard: ({ match }: { match: { id: string } }) => <p>Partido {match.id}</p>,
}));
vi.mock("@/lib/supabase", () => ({
  getBrowserClient: () => ({
    from: (table: string) => ({
      select() { return this; },
      eq(_column: string, groupId: string) {
        return {
          order() {
            // Players await the ordered query; matches page it with range().
            const result = query(table, groupId);
            const ordered = { order: () => ordered, range: () => result };
            return Object.assign(result, ordered);
          },
        };
      },
    }),
  }),
}));

const player = { id: "ana", name: "Ana", emoji: "🎾", group_id: "group-a", created_at: "2026-11-06" };
const match = { id: "new", group_id: "group-a", date: "2026-11-06", team1: [], team2: [], sets: [], created_at: "2026-11-06" };

beforeEach(() => {
  state.groupId = "group-a";
  state.upcoming = { upcoming: [], failed: false };
  query.mockReset().mockImplementation(async (table: string) => ({ data: table === "players" ? [player] : [], error: null }));
});

describe("home data", () => {
  it("shows server matches during revalidation only for their own group (PR #329)", async () => {
    const home = () => (
      <GroupDataHydrator groupId="group-a" matches={[mapMatch(match)]} players={[mapPlayer(player)]} members={[]}>
        <HomePageContent />
      </GroupDataHydrator>
    );
    const { rerender } = render(home(), {
      wrapper: ({ children }) => (
        <IntlProvider>
          <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
        </IntlProvider>
      ),
    });
    expect(screen.getByText("Partido new")).toBeTruthy();
    state.groupId = "group-b";
    rerender(home());
    expect(screen.queryByText("Partido new")).toBeNull();
    await screen.findByText("0 partidos · 1 jugador");
  });

  it.each([
    ["are read", { upcoming: [], failed: false }],
    ["can't be read", { upcoming: undefined, failed: true }],
  ])("after a group switch, waits until the upcoming matches %s (MAR-813)", async (_, settled) => {
    const { rerender } = render(<HomePageContent />, {
      wrapper: ({ children }) => (
        <IntlProvider>
          <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
        </IntlProvider>
      ),
    });
    await screen.findByText("0 partidos · 1 jugador");
    state.groupId = "group-b";
    state.upcoming = { upcoming: undefined, failed: false };
    rerender(<HomePageContent />);
    await waitFor(() => expect(query).toHaveBeenCalledWith("matches", "group-b"));
    await act(async () => {});
    expect(screen.queryByText("0 partidos · 1 jugador")).toBeNull();
    state.upcoming = settled;
    rerender(<HomePageContent />);
    await screen.findByText("0 partidos · 1 jugador");
  });

  it("sends the invite card with the page, so it doesn't push Home down later (MAR-804)", () => {
    const member = { groupId: "group-a", userId: "ana", role: "admin" as const, joinedAt: "2026-11-06" };
    const html = renderToString(
      <IntlProvider>
        <GroupDataHydrator groupId="group-a" matches={[mapMatch(match)]} players={[mapPlayer(player)]} members={[member]}>
          <HomePageContent />
        </GroupDataHydrator>
      </IntlProvider>,
    );
    expect(html).toContain("Invita a tu grupo");
  });
});
