// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getUser, setMyLocalePreference, setCookie, captureException } = vi.hoisted(() => ({
  getUser: vi.fn(),
  setMyLocalePreference: vi.fn(),
  setCookie: vi.fn(),
  captureException: vi.fn(),
}));
const supabase = { auth: { getUser } };
vi.mock("@/lib/supabase-server", () => ({ createServerSupabaseClient: async () => supabase }));
vi.mock("@padelaso/data/queries", () => ({ setMyLocalePreference }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: setCookie }) }));
vi.mock("@sentry/nextjs", () => ({ captureException }));

const { saveLanguage } = await import("./actions");

function form(locale?: string) {
  const data = new FormData();
  if (locale !== undefined) data.set("locale", locale);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "user" } } });
  setMyLocalePreference.mockResolvedValue(undefined);
});

describe("saveLanguage", () => {
  it("saves a language to the account and mirrors it in the cookie", async () => {
    expect(await saveLanguage("idle", form("en"))).toBe("saved");
    expect(setMyLocalePreference).toHaveBeenCalledWith(supabase, "en");
    expect(setCookie).toHaveBeenCalledWith("NEXT_LOCALE", "en", expect.objectContaining({ path: "/", maxAge: 31536000, sameSite: "lax" }));
  });

  it("saves Automático as no language and clears the cookie", async () => {
    expect(await saveLanguage("idle", form("auto"))).toBe("saved");
    expect(setMyLocalePreference).toHaveBeenCalledWith(supabase, null);
    expect(setCookie).toHaveBeenCalledWith("NEXT_LOCALE", "", expect.objectContaining({ path: "/", maxAge: 0 }));
  });

  it.each([["fr"], ["es-ES"], [""], [undefined]])("rejects %j without saving", async (value) => {
    expect(await saveLanguage("idle", form(value))).toBe("failed");
    expect(setMyLocalePreference).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("saves nothing when nobody is signed in", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect(await saveLanguage("idle", form("en"))).toBe("failed");
    expect(setMyLocalePreference).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("keeps the cookie when the save fails", async () => {
    setMyLocalePreference.mockRejectedValue(new Error("offline"));
    expect(await saveLanguage("idle", form("en"))).toBe("failed");
    expect(captureException).toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });
});
