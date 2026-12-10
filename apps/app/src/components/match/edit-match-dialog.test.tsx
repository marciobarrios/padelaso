import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateMatchRequest } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { renderWithIntl } from "@/test/intl";
import { EditMatchDialog } from "./edit-match-dialog";

const { server } = vi.hoisted(() => ({
  server: {
    version: 3,
    sets: [{ team1Score: 6, team2Score: 2 }],
    requests: [] as UpdateMatchRequest[],
  },
}));

vi.mock("@/lib/supabase-mutations", () => ({
  getMatchForEdit: async () => ({
    status: "found",
    match: { sets: server.sets },
    events: [],
    version: server.version,
  }),
  updateMatch: async (request: UpdateMatchRequest) => {
    server.requests.push(request);
    if (request.expectedVersion !== server.version)
      return { status: "rejected", code: "STALE_VERSION", message: "stale", version: server.version };
    return { status: "updated", changed: ["sets"] };
  },
}));
vi.mock("@/lib/supabase-hooks", () => ({
  invalidate: () => {},
  keys: { match: () => [], matches: () => [], playerMatches: () => [] },
}));
vi.mock("@/lib/server-actions", () => ({ revalidateGroupData: async () => {} }));

const match: Match = {
  id: "m1", groupId: "g1", date: "2026-12-01T18:00:00.000Z", createdAt: "2026-12-01T18:00:00.000Z",
  team1: ["a", "b"], team2: ["c", "d"], sets: [{ team1Score: 6, team2Score: 4 }],
};

describe("EditMatchDialog", () => {
  beforeEach(() => {
    // A phone corrected the score to 6-2 after this page loaded it as 6-4.
    server.version = 3;
    server.sets = [{ team1Score: 6, team2Score: 2 }];
    server.requests = [];
  });

  // MAR-451: two devices editing the same match never silently overwrite each other.
  it("refuses to write over a change made meanwhile, and saves on top of the fresh score", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderWithIntl(<EditMatchDialog match={match} open onOpenChange={onOpenChange} />);
    const save = screen.getByRole("button", { name: "Guardar cambios" });
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));

    // Another device corrects the score after this dialog read version 3.
    server.version = 4;
    server.sets = [{ team1Score: 7, team2Score: 5 }];
    await user.click(save);

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Alguien ha cambiado este resultado mientras lo editabas. Te mostramos el que hay guardado ahora: revísalo y vuelve a guardar si hace falta.",
    );
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.click(save);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(server.requests.map((r) => [r.expectedVersion, r.patch])).toEqual([
      // The score the dialog read with version 3, never the page's older 6-4.
      [3, { sets: [{ team1Score: 6, team2Score: 2 }] }],
      [4, { sets: [{ team1Score: 7, team2Score: 5 }] }],
    ]);
  });
});
