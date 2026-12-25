import { text } from "node:stream/consumers";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
// The renderer Next.js runs Server Components with, so `cache` is the real one.
// @ts-expect-error -- Next.js ships it without types.
import { renderToReadableStream } from "next/dist/compiled/react-server-dom-webpack/server.node";
import { getServerAuth } from "./server-auth";

const expired = { access_token: "old", refresh_token: "refresh", expires_at: 1, token_type: "bearer", user: { id: "ana" } };

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [{ name: "sb-auth-auth-token", value: JSON.stringify(expired) }],
    set: () => { throw new Error("Cookies can only be modified in a Server Action or Route Handler"); },
  }),
}));

/** Every request, as its path and the token it carried. */
let requests: string[] = [];
/** Auth's answer about the account, held until the groups were asked for. */
let account: () => Response;

beforeEach(() => {
  requests = [];
  let groupsAsked = () => {};
  const askedForGroups = new Promise<void>((resolve) => { groupsAsked = resolve; });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://auth.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit) => {
    const { pathname } = new URL(input);
    requests.push(`${pathname} ${new Headers(init.headers).get("authorization")}`);
    if (pathname === "/auth/v1/token") {
      return Response.json({ ...expired, access_token: "new", refresh_token: "next", expires_in: 3600, expires_at: undefined });
    }
    if (pathname === "/rest/v1/groups") {
      groupsAsked();
      return Response.json([{ id: "g", name: "Grupo", emoji: "P", created_at: "2026-01-01" }]);
    }
    await askedForGroups;
    return account();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function render() {
  let auth: Awaited<ReturnType<typeof getServerAuth>> | undefined;
  async function Page() {
    auth = await getServerAuth();
    return null;
  }
  await text(renderToReadableStream(createElement(Page), {}));
  return auth!;
}

it("reads the groups while Auth checks the account, both with the one refreshed token", async () => {
  account = () => Response.json({ id: "ana" });

  const { user, groups } = await render();

  expect(user?.id).toBe("ana");
  expect(groups).toHaveLength(1);
  expect(requests).toEqual([
    "/auth/v1/token Bearer anon",
    "/auth/v1/user Bearer new",
    "/rest/v1/groups Bearer new",
  ]);
});

it("drops the groups when Auth refuses the account", async () => {
  account = () => Response.json({ error_code: "user_banned", msg: "User is banned" }, { status: 403 });

  expect(await render()).toMatchObject({ user: null, groups: [] });
});
