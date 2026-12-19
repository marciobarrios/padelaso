import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Player } from "@padelaso/domain/types";
import { renderWithIntl } from "@/test/intl";
import { MatchWizard } from "./match-wizard";

const { saves } = vi.hoisted(() => ({ saves: [] as { fail: () => void }[] }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }) }));
vi.mock("posthog-js", () => ({ default: { capture: () => {} } }));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/db-hooks", () => ({ useGroupRatingsBefore: () => ({ ratings: undefined }) }));
vi.mock("@/lib/match-writes", () => ({
  recordMatch: ({ onError }: { onError: () => void }) => {
    saves.push({ fail: onError });
    return `m${saves.length}`;
  },
}));

const players: Player[] = ["Ana", "Bea", "Carla", "Dani"].map((name) => ({
  id: name, name, emoji: "🎾", groupId: "g1", createdAt: "2026-12-01T18:00:00.000Z",
}));

const open = () => renderWithIntl(<MatchWizard players={players} groupId="g1" />);
const save = () => userEvent.click(screen.getByRole("button", { name: "Guardar partido" }));

async function fillIn() {
  for (const { name } of players) await userEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
  const next = () => userEvent.click(screen.getByRole("button", { name: "Siguiente" }));
  await next();
  await next();
  await userEvent.click(screen.getByRole("button", { name: "Sumar un juego al equipo 1 en el set 1" }));
  await next();
  await next();
}

describe("MatchWizard's unsaved match", () => {
  beforeEach(() => {
    saves.length = 0;
    sessionStorage.clear();
  });

  // MAR-638: the form opened with the match already saved, ready to record it twice.
  it("is forgotten when saving again from the same form works", async () => {
    const form = open();
    await fillIn();
    await save();
    saves[0].fail();
    await save();
    form.unmount();

    open();
    expect(screen.getByRole("heading", { name: /Paso 1 de 5/ })).toBeTruthy();
  });

  it("comes back after its form closed, even if another match was saved meanwhile", async () => {
    const first = open();
    await fillIn();
    await save();
    first.unmount();

    const second = open();
    await fillIn();
    saves[0].fail();
    await save();
    second.unmount();

    open();
    expect(screen.getByRole("heading", { name: /Paso 5 de 5/ })).toBeTruthy();
  });
});
