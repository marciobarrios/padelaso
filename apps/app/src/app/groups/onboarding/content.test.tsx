import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GroupOnboardingContent } from "./content";
import { renderWithIntl } from "@/test/intl";

const { createGroup } = vi.hoisted(() => ({ createGroup: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: { id: "user-1" }, loading: false, signOut: vi.fn() }),
}));
vi.mock("@/components/group/group-provider", () => ({
  useGroup: () => ({ groups: [], loading: false, setActiveGroup: vi.fn() }),
}));
vi.mock("@/lib/supabase-hooks", () => ({ invalidate: vi.fn(), keys: { groups: () => "groups" } }));
vi.mock("@/lib/supabase-mutations", () => ({ createGroup, joinGroupByCode: vi.fn() }));

beforeEach(() => {
  createGroup.mockReset();
});

describe("creating a group from onboarding", () => {
  it("ignores Enter while the group is being created, and allows a retry after it fails", async () => {
    let fail!: (error: Error) => void;
    createGroup.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    renderWithIntl(<GroupOnboardingContent />);

    fireEvent.click(screen.getByRole("button", { name: /crear grupo/i }));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Los del jueves" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // «¿Quién eres?», the step that creates the group.
    const player = screen.getByRole("textbox");
    fireEvent.change(player, { target: { value: "Lucía" } });
    fireEvent.keyDown(player, { key: "Enter" });
    fireEvent.keyDown(player, { key: "Enter" });
    expect(createGroup).toHaveBeenCalledTimes(1);

    await act(async () => fail(new Error("network")));
    createGroup.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.keyDown(player, { key: "Enter" });
    expect(createGroup).toHaveBeenCalledTimes(2);
  });
});
