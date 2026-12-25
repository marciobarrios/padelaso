import { AsyncLocalStorage } from "node:async_hooks";
import { text } from "node:stream/consumers";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
// The renderer Next.js runs Server Components with, so `cache` is the real one.
// @ts-expect-error -- Next.js ships it without types.
import { renderToReadableStream } from "next/dist/compiled/react-server-dom-webpack/server.node";
import { createServerSupabaseClient } from "./supabase-server";

const visitor = new AsyncLocalStorage<string>();
/** Refresh tokens spent, in order. */
let refreshed: string[] = [];

// Each request reads its own cookies, and a render can't write them.
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: "sb-auth-auth-token", value: JSON.stringify(expiredSession(visitor.getStore()!)) }],
    set: () => { throw new Error("Cookies can only be modified in a Server Action or Route Handler"); },
  }),
}));

function expiredSession(user: string) {
  return { access_token: `${user}-old`, refresh_token: `${user}-refresh`, expires_at: 1, token_type: "bearer", user: { id: user } };
}

beforeEach(() => {
  refreshed = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://auth.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const token = JSON.parse(init.body).refresh_token as string;
    refreshed.push(token);
    const user = token.replace("-refresh", "");
    return Response.json({ ...expiredSession(user), access_token: `${user}-new`, refresh_token: `${user}-next`, expires_in: 3600, expires_at: undefined });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Renders a page for `user`: two components side by side, then one after they refreshed. Returns the token each one used. */
async function render(user: string) {
  const used: (string | undefined)[] = [];
  async function Reader({ then }: { then?: ReactNode }) {
    const { data } = await (await createServerSupabaseClient()).auth.getSession();
    used.push(data.session?.access_token);
    return then;
  }
  const page = [
    createElement(Reader, { key: 1 }),
    createElement(Reader, { key: 2, then: createElement(Reader) }),
  ];
  await visitor.run(user, () => text(renderToReadableStream(page, {})));
  return used;
}

it("refreshes an expired session once per render, and never shares it between two people", async () => {
  const [ana, pablo] = await Promise.all([render("ana"), render("pablo")]);

  expect(ana).toEqual(Array(3).fill("ana-new"));
  expect(pablo).toEqual(Array(3).fill("pablo-new"));
  expect(refreshed.sort()).toEqual(["ana-refresh", "pablo-refresh"]);
});

it("makes a new client for each call outside a render", async () => {
  const [ana, again, pablo] = await Promise.all(
    ["ana", "ana", "pablo"].map((user) => visitor.run(user, createServerSupabaseClient)),
  );
  expect(ana).not.toBe(again);
  expect(ana).not.toBe(pablo);
});
