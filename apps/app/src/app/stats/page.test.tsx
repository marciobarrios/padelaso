import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import StatsPage from "./page";

const requireGroupContext = vi.fn();
const { setActiveGroupId, refresh } = vi.hoisted(() => ({ setActiveGroupId: vi.fn(), refresh: vi.fn() }));
vi.mock("next-intl/server", () => import("@/test/intl-server"));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/server-data", () => ({ requireGroupContext: (returnTo?: string) => requireGroupContext(returnTo) }));
vi.mock("@/components/layout/mobile-shell", () => ({ MobileShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/layout/page-header", () => ({ TabHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/lib/db-hooks", () => ({ useMatches: () => ({ matches: [], loaded: true }) }));
vi.mock("@/lib/swr-hydration", () => ({ GroupDataHydrator: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({
    activeGroup: { id: "empty" },
    groups: [{ id: "empty", name: "Vacío", emoji: "🎾" }, { id: "friends", name: "Amigos del jueves", emoji: "🍻" }],
    setActiveGroupId,
  }),
}));

const empty = { activeGroup: { id: "empty", seasonsEnabled: true }, data: { matches: [], players: [], events: [], votes: [] } };
const open = (params: Record<string, string>) => StatsPage({ searchParams: Promise.resolve(params) });

afterEach(() => {
  cleanup();
  requireGroupContext.mockReset();
});

describe("Stats page with a shared season link", () => {
  it("offers the switch even when the active group has no matches", async () => {
    requireGroupContext.mockResolvedValue(empty);
    renderWithIntl(await open({ grupo: "friends", temporada: "2026-Q1" }));
    expect(screen.getByText(/Este resumen es de otro de tus grupos: 🍻 Amigos del jueves/)).toBeTruthy();
    expect(screen.getByText("Juega partidos para ver estadísticas")).toBeTruthy();
    // Switching renders the page again for that group, still on the link.
    await userEvent.setup().click(screen.getByRole("button", { name: "Ver en Amigos del jueves" }));
    expect(setActiveGroupId).toHaveBeenCalledWith("friends");
    expect(refresh).toHaveBeenCalled();
  });

  it("says a group the viewer is not in is members-only, with no matches either", async () => {
    requireGroupContext.mockResolvedValue(empty);
    renderWithIntl(await open({ grupo: "stranger", temporada: "2026-Q1" }));
    expect(screen.getByText(/solo la ven los miembros de su grupo/)).toBeTruthy();
  });

  it("brings a signed-out member back to the link after signing in", async () => {
    requireGroupContext.mockResolvedValue(empty);
    await open({ grupo: "friends", temporada: "2026-Q1" });
    expect(requireGroupContext).toHaveBeenLastCalledWith("/stats?grupo=friends&temporada=2026-Q1");
    await open({ grupo: "friends", temporada: "not-a-season" });
    expect(requireGroupContext).toHaveBeenLastCalledWith(undefined);
  });
});
