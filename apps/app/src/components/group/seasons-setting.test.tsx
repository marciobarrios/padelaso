import { screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Group } from "@padelaso/domain/types";
import { SeasonsSetting } from "./seasons-setting";

const { calls } = vi.hoisted(() => ({ calls: { save: [] as boolean[], invalidate: 0 } }));

vi.mock("@/lib/supabase-mutations", () => ({
  setSeasonsEnabled: async (_groupId: string, enabled: boolean) => {
    calls.save.push(enabled);
  },
}));
vi.mock("@/lib/db-hooks", () => ({
  invalidate: async () => {
    calls.invalidate++;
  },
  keys: { groups: () => ["groups"] },
  matchAll: { competition: () => true },
}));

const group = (seasonsEnabled: boolean): Group => ({
  id: "g", name: "Grupo", emoji: "🎾", inviteCode: "ABC", createdBy: "u", createdAt: "2026-01-01",
  timezone: "Europe/Madrid", seasonsEnabled,
});

describe("SeasonsSetting", () => {
  // The confirm dialog is loaded with next/dynamic. Load it up front so the
  // first click doesn't wait on a cold transform of the dialog, which took
  // longer than findByRole's timeout on a busy CI runner (MAR-354).
  beforeAll(() => import("@/components/confirm-dialog"));

  beforeEach(() => {
    calls.save = [];
    calls.invalidate = 0;
  });

  it("asks before an admin switches seasons off, and saves only on confirm", async () => {
    const user = userEvent.setup();
    renderWithIntl(<SeasonsSetting group={group(true)} isAdmin />);
    const toggle = screen.getByRole("switch", { name: "Temporadas trimestrales" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Zona horaria: Europa\/Madrid/)).toBeTruthy();

    await user.click(toggle);
    expect(await screen.findByRole("dialog", { name: "¿Desactivar las temporadas?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(calls.save).toEqual([]);

    await user.click(toggle);
    await user.click(await screen.findByRole("button", { name: "Desactivar" }));
    await waitFor(() => expect(calls.save).toEqual([false]));
    expect(calls.invalidate).toBe(1);
  });

  it("switches seasons back on without asking", async () => {
    const user = userEvent.setup();
    renderWithIntl(<SeasonsSetting group={group(false)} isAdmin />);
    expect(screen.getByText(/Las temporadas están desactivadas en este grupo/)).toBeTruthy();
    await user.click(screen.getByRole("switch", { name: "Temporadas trimestrales" }));
    await waitFor(() => expect(calls.save).toEqual([true]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows members the state read-only", () => {
    renderWithIntl(<SeasonsSetting group={group(true)} isAdmin={false} />);
    expect((screen.getByRole("switch", { name: "Temporadas trimestrales" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Solo los administradores/)).toBeTruthy();
  });
});
