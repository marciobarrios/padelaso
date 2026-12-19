import { screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Group } from "@padelaso/domain/types";
import { InviteContent } from "./content";

const { calls } = vi.hoisted(() => ({
  calls: {
    signIn: [] as (string | undefined)[],
    join: [] as string[],
    personalJoin: [] as [string, string][],
    replace: [] as string[],
    activeGroup: [] as string[],
    joinError: null as unknown,
  },
}));

const joined: Group = {
  id: "g1", name: "Los del jueves", emoji: "🎾", inviteCode: "ABC123", createdBy: "u",
  createdAt: "2026-01-01", timezone: "Europe/Madrid", seasonsEnabled: true,
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: (path: string) => calls.replace.push(path) }),
}));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    signInWithGoogle: async (next?: string) => {
      calls.signIn.push(next);
    },
  }),
}));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({
    setActiveGroup: (group: Group) => calls.activeGroup.push(group.id),
    setActiveGroupId: (id: string) => calls.activeGroup.push(id),
  }),
}));
vi.mock("@/lib/db-hooks", () => ({ invalidate: async () => {}, keys: { groups: () => ["groups"] }, matchAll: { players: ["players"] } }));
vi.mock("@/lib/supabase-mutations", () => ({
  joinGroupByCode: async (code: string) => {
    calls.join.push(code);
    if (calls.joinError) throw calls.joinError;
    return joined;
  },
  joinGroupByPlayerInvite: async (code: string, token: string) => {
    calls.personalJoin.push([code, token]);
    return { group: joined, linkedPlayerId: "p-juan" };
  },
}));

const preview = { name: "Los del jueves", emoji: "🎾", memberCount: 5 };

describe("InviteContent", () => {
  beforeEach(() => {
    calls.signIn = [];
    calls.join = [];
    calls.personalJoin = [];
    calls.replace = [];
    calls.activeGroup = [];
    calls.joinError = null;
    sessionStorage.clear();
  });

  it("shows the group before sign-in and sends a tap straight to Google, back to the invite", async () => {
    const user = userEvent.setup();
    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn={false} memberGroupId={null} />);
    expect(screen.getByRole("heading", { name: "Los del jueves" })).toBeTruthy();
    expect(screen.getByText("5 miembros en Padelaso")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Unirme al grupo" }));
    expect(calls.signIn).toEqual(["/join/ABC123"]);
    expect(calls.join).toEqual([]);
  });

  it("keeps a personal invite through sign-in, then joins linked and skips «¿Quién eres?»", async () => {
    const token = "0123456789abcdef0123456789abcdef";
    const personal = { playerName: "Juan", inviterName: "Marcio" };
    const user = userEvent.setup();
    const { unmount } = renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn={false} memberGroupId={null} playerToken={token} personal={personal} />,
    );
    expect(screen.getByText("Marcio te invita a Los del jueves como Juan")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Unirme como Juan" }));
    expect(calls.signIn).toEqual([`/join/ABC123?p=${token}`]);
    unmount();

    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null} playerToken={token} personal={personal} />);
    await waitFor(() => expect(calls.replace).toEqual(["/"]));
    expect(calls.personalJoin).toEqual([["ABC123", token]]);
    expect(calls.join).toEqual([]);
  });

  it("never joins with another personal link than the one tapped before sign-in", async () => {
    const user = userEvent.setup();
    const personal = { playerName: "Juan", inviterName: "Marcio" };
    const { unmount } = renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn={false} memberGroupId={null}
        playerToken={"a".repeat(32)} personal={personal} />,
    );
    await user.click(screen.getByRole("button", { name: "Unirme como Juan" }));
    unmount();

    renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null}
        playerToken={"b".repeat(32)} personal={{ playerName: "Lucía", inviterName: "Marcio" }} />,
    );
    await screen.findByRole("button", { name: "Unirme como Lucía" });
    expect(calls.personalJoin).toEqual([]);
    expect(calls.join).toEqual([]);
  });

  it("keeps a plain «Unirme» plain through sign-in, even if the link's player became free meanwhile", async () => {
    const token = "0123456789abcdef0123456789abcdef";
    const user = userEvent.setup();
    const { unmount } = renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn={false} memberGroupId={null} playerToken={token} personal={null} />,
    );
    await user.click(screen.getByRole("button", { name: "Unirme al grupo" }));
    unmount();

    renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null}
        playerToken={token} personal={{ playerName: "Juan", inviterName: "Marcio" }} />,
    );
    await waitFor(() => expect(calls.replace).toEqual(["/groups/g1/who-are-you"]));
    expect(calls.join).toEqual(["ABC123"]);
    expect(calls.personalJoin).toEqual([]);
  });

  it("joins without a second tap when back from sign-in after tapping «Unirme»", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn={false} memberGroupId={null} />,
    );
    await user.click(screen.getByRole("button", { name: "Unirme al grupo" }));
    unmount();

    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null} />);
    await waitFor(() => expect(calls.replace).toEqual(["/groups/g1/who-are-you"]));
    expect(calls.join).toEqual(["ABC123"]);
    expect(calls.activeGroup).toEqual(["g1"]);
  });

  it("never joins just because a signed-in visitor opened the link", async () => {
    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.join).toEqual([]);
    expect(screen.getByRole("button", { name: "Unirme al grupo" })).toBeTruthy();
  });

  it("ignores an intent left for a different invite", async () => {
    sessionStorage.setItem("padelaso:join-intent", "OTHER1");
    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.join).toEqual([]);
  });

  it("takes a member straight to the group", async () => {
    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId="g1" />);
    await waitFor(() => expect(calls.replace).toEqual(["/"]));
    expect(calls.activeGroup).toEqual(["g1"]);
    expect(calls.join).toEqual([]);
  });

  it("offers a member without a player the link's one, and links it only on a tap (MAR-641)", async () => {
    const token = "0123456789abcdef0123456789abcdef";
    const user = userEvent.setup();
    renderWithIntl(
      <InviteContent code="ABC123" preview={preview} signedIn memberGroupId="g1"
        playerToken={token} personal={{ playerName: "Juan", inviterName: "Marcio" }} />,
    );
    const claim = await screen.findByRole("button", { name: "Soy Juan" });
    expect(calls.personalJoin).toEqual([]);
    expect(calls.replace).toEqual([]);

    await user.click(claim);
    await waitFor(() => expect(calls.replace).toEqual(["/"]));
    expect(calls.personalJoin).toEqual([["ABC123", token]]);
  });

  it("explains a code that stopped working and lets the visitor retry", async () => {
    const user = userEvent.setup();
    calls.joinError = { code: "P0002" };
    renderWithIntl(<InviteContent code="ABC123" preview={preview} signedIn memberGroupId={null} />);
    await user.click(screen.getByRole("button", { name: "Unirme al grupo" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/ya no es válida/);
    expect(screen.getByRole("button", { name: "Unirme al grupo" })).toBeTruthy();
    expect(calls.replace).toEqual([]);
  });
});
