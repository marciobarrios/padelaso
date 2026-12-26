import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Group, ScheduledMatch } from "@padelaso/domain/types";
import { renderWithIntl } from "@/test/intl";
import { UpcomingMatches } from "./upcoming-matches";

const save = vi.hoisted(() => vi.fn(async () => {}));

const match: ScheduledMatch = {
  id: "m1", groupId: "g1", createdBy: "me", startsAt: "2099-01-16T01:30:00Z", place: null, courtNumber: null,
  spots: 4, players: [], waiting: [], spotsLeft: 4,
};

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/lib/db-hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db-hooks")>()),
  useUpcomingMatches: () => ({ upcoming: [match], failed: false }),
  useGroupMembers: () => ({ members: [], loaded: true }),
}));
vi.mock("@/lib/supabase-mutations", () => ({ saveScheduledMatch: save }));

// Neither the group's time zone nor the one every other date in the app uses.
beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
afterEach(() => vi.unstubAllEnvs());

it("shows, edits and saves a match in the viewer's time zone", async () => {
  renderWithIntl(<UpcomingMatches group={{ id: "g1", timezone: "Europe/Madrid" } as Group} players={[]} />);
  expect(screen.getByText("jueves, 15 de enero")).toBeTruthy();
  expect(screen.getByText("20:30")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Editar el partido del jueves, 15 de enero" }));
  expect((screen.getByLabelText("Día") as HTMLInputElement).value).toBe("2099-01-15");
  fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "21:00" } });
  fireEvent.submit(screen.getByLabelText("Hora").closest("form")!);
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
    id: "m1", details: expect.objectContaining({ startsAt: "2099-01-16T02:00:00.000Z" }),
  })));
});

it("shares the match in the group's time zone", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  renderWithIntl(
    <UpcomingMatches group={{ id: "g1", name: "Los del jueves", emoji: "🎾", inviteCode: "ABC123", timezone: "Europe/Madrid" } as Group} players={[]} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Enviar por WhatsApp" }));
  expect(new URL(String(open.mock.calls[0][0])).searchParams.get("text")).toBe(
    `Los del jueves 🎾: viernes, 16 de enero, 2:30. ¿Te apuntas? ${window.location.origin}/partido/ABC123/m1`,
  );
});
