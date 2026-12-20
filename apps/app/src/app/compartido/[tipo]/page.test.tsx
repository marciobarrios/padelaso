import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthProvider } from "@/components/auth/auth-provider";
import { renderWithIntl } from "@/test/intl";
import SharedLinkPage, { generateMetadata } from "./page";

const { getServerAuth, replace, setActiveGroupId, signInWithOAuth } = vi.hoisted(() => ({
  getServerAuth: vi.fn(),
  replace: vi.fn(),
  setActiveGroupId: vi.fn(),
  signInWithOAuth: vi.fn(),
}));
vi.mock("next-intl/server", () => import("@/test/intl-server"));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "app.padelaso.com" }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  redirect: (path: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));
vi.mock("@/lib/server-auth", () => ({ getServerAuth }));
vi.mock("@/lib/supabase", () => {
  const client = {
    auth: { signInWithOAuth, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  };
  return { getBrowserClient: () => client };
});
vi.mock("@/components/group/group-provider", () => ({
  GroupProvider: ({ children }: { children: React.ReactNode }) => children,
  useGroup: () => ({ setActiveGroupId }),
}));

const group = "12345678-1234-4234-8234-123456789abc";
const match = "abcdef12-1234-4234-8234-123456789abc";
const link = { params: Promise.resolve({ tipo: "partido" }), searchParams: Promise.resolve({ grupo: group, partido: match }) };

const renderLink = async () => renderWithIntl(<AuthProvider>{await SharedLinkPage(link)}</AuthProvider>);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// MAR-481: anyone can open a shared card's link, but only the group's
// members get through to what it shows.
describe("a shared card's link", () => {
  it("takes a member to the match, in that group", async () => {
    getServerAuth.mockResolvedValue({ user: { id: "u" }, groups: [{ id: group }] });
    await renderLink();
    expect(setActiveGroupId).toHaveBeenCalledWith(group);
    expect(replace).toHaveBeenCalledWith(`/matches/${match}`);
  });

  it("asks a visitor to sign in and come back, showing nothing of the group", async () => {
    getServerAuth.mockResolvedValue({ user: null, groups: [] });
    await renderLink();
    expect(screen.getByRole("heading").textContent).toBe("Te han compartido un partido");
    expect(screen.getByRole("link", { name: "Iniciar sesión" }).getAttribute("href")).toBe(
      `/login?redirectTo=${encodeURIComponent(`/compartido/partido?grupo=${group}&partido=${match}`)}`,
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("doesn't take someone outside the group anywhere", async () => {
    getServerAuth.mockResolvedValue({ user: { id: "u" }, groups: [{ id: "another-group" }] });
    await renderLink();
    expect(screen.getByText("Este enlace es de un grupo del que no formas parte.")).toBeTruthy();
    expect(setActiveGroupId).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  // MAR-490: without the prompt, Google signs them in with the same account again.
  it("lets someone outside the group pick another Google account and come back", async () => {
    getServerAuth.mockResolvedValue({ user: { id: "u" }, groups: [] });
    await renderLink();
    await userEvent.click(screen.getByRole("button", { name: "Usar otra cuenta" }));
    const { provider, options } = signInWithOAuth.mock.calls[0][0];
    expect(provider).toBe("google");
    expect(options.queryParams).toEqual({ prompt: "select_account" });
    const callback = new URL(options.redirectTo);
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe(`/compartido/partido?grupo=${group}&partido=${match}`);
  });

  it("sends a malformed link home", async () => {
    getServerAuth.mockResolvedValue({ user: null, groups: [] });
    await expect(
      SharedLinkPage({ ...link, searchParams: Promise.resolve({ grupo: group, partido: "//evil.com" }) }),
    ).rejects.toMatchObject({ path: "/" });
  });

  it("previews in chat apps without the group's data and out of search engines", async () => {
    const metadata = await generateMetadata(link);
    expect(metadata).toMatchObject({
      title: "Un partido en Padelaso",
      description: "Solo lo ven los miembros del grupo. Ábrelo en Padelaso.",
      robots: { index: false, follow: false },
      openGraph: { url: `https://app.padelaso.com/compartido/partido?grupo=${group}&partido=${match}` },
    });
  });
});
