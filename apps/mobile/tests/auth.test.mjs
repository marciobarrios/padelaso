import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { AuthController } from "../src/auth/controller.ts";
import {
  appPathForWebLink,
  linkRoute,
  linkedHref,
  opensOverHome,
  parseIncomingLink,
  pendingPath,
  withoutLinkedScreens,
} from "../src/auth/links.ts";
import { createSessionStorage } from "../src/auth/storage.ts";

const callback = "padelaso-dev://auth/callback?code=one-use-code";
const matchPath = "/matches/12345678-1234-1234-1234-123456789abc";
const session = (id = "original-google-user") => ({
  user: { id, identities: [{ provider: "google" }] },
  access_token: "access",
  refresh_token: "refresh",
});
function memory() {
  const values = new Map();
  return {
    values,
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value);
    },
    removeItem: async (key) => {
      values.delete(key);
    },
  };
}
function fixture(initial = null, storage = memory()) {
  let current = initial;
  let listener;
  const calls = [];
  const auth = {
    onAuthStateChange: (fn) => {
      listener = fn;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    getSession: async () => ({ data: { session: current }, error: null }),
    getUser: async () => ({ data: { user: current?.user }, error: null }),
    signInWithOAuth: async (args) => {
      calls.push(["oauth", args]);
      await storage.setItem("auth-code-verifier", "verifier");
      return { data: { url: "https://provider.example/auth" }, error: null };
    },
    exchangeCodeForSession: async (code) => {
      calls.push(["exchange", code]);
      current = session();
      return { data: { session: current }, error: null };
    },
    signInWithIdToken: async (args) => {
      calls.push(["apple", args]);
      current = session("new-apple-user");
      return { data: { session: current }, error: null };
    },
    linkIdentity: async (args) => {
      calls.push(["link", args]);
      return { data: { session: current }, error: null };
    },
    updateUser: async ({ data }) => {
      current = {
        ...current,
        user: { ...current.user, user_metadata: { ...current.user.user_metadata, ...data } },
      };
      return { data: { user: current.user }, error: null };
    },
    signOut: async () => {
      calls.push(["signOut"]);
      current = null;
      listener?.("SIGNED_OUT", null);
      return { error: null };
    },
    startAutoRefresh: async () => {
      calls.push(["startRefresh"]);
    },
    stopAutoRefresh: async () => {
      calls.push(["stopRefresh"]);
    },
  };
  const native = {
    openBrowser: async () => ({ type: "success", url: callback }),
    appleCredential: async () => ({
      token: "apple-id-token",
      nonce: "raw-nonce",
    }),
  };
  const controller = new AuthController(
    { auth },
    storage,
    "auth",
    "padelaso-dev",
    native,
  );
  return {
    controller,
    auth,
    native,
    storage,
    calls,
    setSession: (value) => {
      current = value;
    },
    emit: (event) => listener?.(event, current),
  };
}
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test("links accept only environment-specific callbacks and allowlisted destinations", () => {
  assert.equal(
    parseIncomingLink(callback, "padelaso-dev").code,
    "one-use-code",
  );
  assert.deepEqual(
    parseIncomingLink(`padelaso-dev:/${matchPath}`, "padelaso-dev"),
    { kind: "destination", path: matchPath },
  );
  for (const raw of [
    callback.replace("dev", "test"),
    callback.replace("padelaso-dev", "https"),
    "padelaso-dev://evil/auth/callback?code=x",
    "padelaso-dev://user@auth/callback?code=x",
    "padelaso-dev://matches/../../settings",
    `padelaso-dev:/${matchPath}?next=//evil.com`,
  ]) {
    assert.equal(parseIncomingLink(raw, "padelaso-dev").kind, "ignore", raw);
  }
  for (const path of [
    "//evil.com",
    "/settings",
    "/matches/example",
    "/join/a",
    "/join/a%2Fbcd",
  ])
    assert.equal(pendingPath(path), null);
  assert.equal(pendingPath("/join/ABCD1234"), "/join/ABCD1234");
  const token = "0123456789abcdef0123456789abcdef";
  assert.equal(pendingPath(`/join/ABCD1234?p=${token}`), `/join/ABCD1234?p=${token}`);
  for (const path of [`/join/ABCD1234?p=${token}x`, "/join/ABCD1234?p=short", `/join/ABCD1234?q=${token}`, `/join/ABCD1234?p=${token}&p=${token}`])
    assert.equal(pendingPath(path), null, path);
  for (const raw of [
    "padelaso-dev://auth/callback",
    `${callback}&code=another`,
    `${callback}#access_token=unsafe`,
    `${callback}&error=access_denied`,
  ])
    assert.equal(parseIncomingLink(raw, "padelaso-dev").failed, true);
});

test("large Unicode sessions survive process restart without a plaintext fallback", async () => {
  const raw = memory();
  const storage = createSessionStorage(raw);
  const value = JSON.stringify({
    token: "a".repeat(5000),
    name: "Marció 🎾".repeat(500),
  });
  await storage.setItem("session", value);
  assert.ok(
    [...raw.values.values()].every((part) => Buffer.byteLength(part) <= 1800),
  );
  assert.equal(await createSessionStorage(raw).getItem("session"), value);
  await storage.removeItem("session");
  assert.equal(raw.values.size, 0);
});

test("interrupted writes never restore a partial session; logout clears orphaned chunks", async () => {
  const raw = memory();
  const storage = createSessionStorage(raw);
  await storage.setItem("session", "old-token");
  const original = raw.setItem;
  raw.setItem = async (key, value) => {
    if (key.endsWith(".1")) throw new Error("Device locked");
    await original(key, value);
  };
  await assert.rejects(storage.setItem("session", "x".repeat(5000)));
  assert.equal(await createSessionStorage(raw).getItem("session"), null);
  await storage.removeItem("session");
  assert.equal(raw.values.size, 0);
});

test("storage serializes overlapping refresh reads and writes", async () => {
  const raw = memory();
  const storage = createSessionStorage(raw);
  const write = storage.setItem("session", "x".repeat(4000));
  const read = storage.getItem("session");
  await write;
  assert.equal(await read, "x".repeat(4000));
  await raw.removeItem("session.1");
  assert.equal(await storage.getItem("session"), null);
  assert.equal(raw.values.size, 0);
});

test("password sign-in names a wrong password and a stopped local stack apart", async () => {
  const { AuthRetryableFetchError, AuthApiError } = await import("@supabase/supabase-js");
  for (const [error, message] of [
    [new AuthApiError("Invalid login credentials", 400, "invalid_credentials"), "wrongPassword"],
    [new AuthRetryableFetchError("fetch failed", 0), "localStackDown"],
  ]) {
    const { controller, auth } = fixture();
    auth.signInWithPassword = async () => ({ data: { session: null }, error });
    await controller.start(null);
    await controller.signInWithPassword("admin@padelaso.test", "nope");
    const state = controller.getSnapshot();
    assert.equal(state.message, message);
    assert.equal(state.status, "signedOut");
    assert.equal(state.busy, false);
  }
  const { controller, auth, setSession } = fixture();
  auth.signInWithPassword = async ({ email }) => {
    setSession(session(email));
    return { data: { session: session(email) }, error: null };
  };
  await controller.start(null);
  await controller.signInWithPassword(" admin@padelaso.test ", "padelaso-local");
  assert.equal(controller.getSnapshot().session?.user.id, "admin@padelaso.test");
});
test("Google uses PKCE exchange and preserves the existing user ID", async () => {
  const f = fixture();
  await f.controller.start(null);
  await f.controller.signIn("google");
  assert.equal(
    f.controller.getSnapshot().session.user.id,
    "original-google-user",
  );
  assert.equal(f.calls[0][0], "oauth");
  assert.equal(
    f.calls[0][1].options.redirectTo,
    "padelaso-dev://auth/callback",
  );
  assert.equal(f.calls[0][1].options.skipBrowserRedirect, true);
  assert.equal(f.storage.values.has("auth.attempt"), false);
  assert.equal(f.storage.values.has("auth-code-verifier"), false);
});

test("native Apple exchanges ID token and raw nonce; explicit linking keeps the owner", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  await f.controller.signIn("apple", true);
  assert.deepEqual(f.calls.find(([name]) => name === "link")[1], {
    provider: "apple",
    token: "apple-id-token",
    nonce: "raw-nonce",
  });
  assert.equal(
    f.controller.getSnapshot().session.user.id,
    "original-google-user",
  );
  assert.equal(
    f.calls.some(([name]) => name === "apple"),
    false,
  );
  const fresh = fixture();
  await fresh.controller.start(null);
  await fresh.controller.signIn("apple");
  assert.equal(
    fresh.controller.getSnapshot().session.user.id,
    "new-apple-user",
  );
});

test("the name Apple shares is saved once, never over the account's own, and never blocks sign-in", async () => {
  const cases = [
    // [shared by Apple, already on the account, does the save fail, name after signing in]
    ["Ana Prueba", undefined, false, "Ana Prueba"],
    ["Ana Prueba", "Ana de Google", false, "Ana de Google"],
    [null, undefined, false, undefined],
    ["Ana Prueba", undefined, true, undefined],
  ];
  for (const [shared, existing, fails, expected] of cases) {
    const f = fixture();
    await f.controller.start(null);
    f.native.appleCredential = async () => ({ token: "apple-id-token", nonce: "raw-nonce", fullName: shared });
    f.auth.signInWithIdToken = async () => {
      const signedIn = session("apple-user");
      signedIn.user.user_metadata = existing ? { full_name: existing } : {};
      f.setSession(signedIn);
      return { data: { session: signedIn }, error: null };
    };
    if (fails)
      f.auth.updateUser = async () => {
        throw new Error("offline");
      };
    await f.controller.signIn("apple");
    const state = f.controller.getSnapshot();
    assert.equal(state.status, "ready");
    assert.equal(state.message, null);
    assert.equal(state.session.user.user_metadata.full_name, expected);
  }
});

test("private-relay linking failure retains the original session and explains recovery", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  f.auth.linkIdentity = async () => ({
    data: {},
    error: { code: "identity_already_exists" },
  });
  await f.controller.signIn("apple", true);
  assert.equal(
    f.controller.getSnapshot().session.user.id,
    "original-google-user",
  );
  assert.equal(f.controller.getSnapshot().message, "linking");
  assert.equal(
    f.calls.some(([name]) => name === "apple"),
    false,
  );
});

test("linking refuses an unexpected account returned by the provider", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  f.auth.linkIdentity = async () => ({
    data: { session: session("other-user") },
    error: null,
  });
  await f.controller.signIn("apple", true);
  assert.equal(f.controller.getSnapshot().session, null);
  assert.equal(f.controller.getSnapshot().status, "signedOut");
});

const jwt = (sessionId) =>
  `header.${Buffer.from(JSON.stringify({ session_id: sessionId })).toString("base64url")}.signature`;
const withToken = (sessionId, id = "original-google-user") => ({
  ...session(id),
  access_token: jwt(sessionId),
});
function trackRevocations(f) {
  const revoked = [];
  f.auth.admin = {
    signOut: async (token, scope) => {
      revoked.push([token, scope]);
      return { data: null, error: null };
    },
  };
  return revoked;
}

test("Apple linking revokes only the session it replaced", async () => {
  const f = fixture(withToken("before"));
  const revoked = trackRevocations(f);
  await f.controller.start(null);
  f.auth.linkIdentity = async () => {
    f.setSession(withToken("after"));
    return { data: { session: withToken("after") }, error: null };
  };
  await f.controller.signIn("apple", true);
  assert.deepEqual(revoked, [[jwt("before"), "local"]]);
  assert.equal(f.controller.getSnapshot().session.access_token, jwt("after"));
  assert.equal(f.controller.getSnapshot().message, "appleLinked");
});

test("Google linking revokes the replaced session after the callback", async () => {
  const f = fixture(withToken("before"));
  const revoked = trackRevocations(f);
  await f.controller.start(null);
  f.auth.linkIdentity = async () => ({
    data: { url: "https://provider.example/link" },
    error: null,
  });
  f.auth.exchangeCodeForSession = async () => {
    f.setSession(withToken("after"));
    return { data: { session: withToken("after") }, error: null };
  };
  await f.controller.signIn("google", true);
  assert.deepEqual(revoked, [[jwt("before"), "local"]]);
  assert.equal(f.controller.getSnapshot().message, "providerLinked");
});

test("linking that keeps the same session revokes nothing", async () => {
  const f = fixture(withToken("same"));
  const revoked = trackRevocations(f);
  await f.controller.start(null);
  f.auth.linkIdentity = async () => ({
    data: { session: withToken("same") },
    error: null,
  });
  await f.controller.signIn("apple", true);
  assert.deepEqual(revoked, []);
});

test("a failed revocation of the replaced session keeps the completed link", async () => {
  const f = fixture(withToken("before"));
  await f.controller.start(null);
  f.auth.admin = {
    signOut: async () => {
      throw new Error("offline");
    },
  };
  f.auth.linkIdentity = async () => {
    f.setSession(withToken("after"));
    return { data: { session: withToken("after") }, error: null };
  };
  await f.controller.signIn("apple", true);
  assert.equal(f.controller.getSnapshot().status, "ready");
  assert.equal(f.controller.getSnapshot().message, "appleLinked");
});

test("duplicate warm callbacks exchange only once", async () => {
  const f = fixture();
  await f.controller.start(null);
  f.native.openBrowser = async () => {
    await Promise.all([
      f.controller.handleUrl(callback),
      f.controller.handleUrl(callback),
    ]);
    return { type: "success", url: callback };
  };
  await f.controller.signIn("google");
  assert.equal(f.calls.filter(([name]) => name === "exchange").length, 1);
});

test("group competition links open their screen, with only a valid season as query", () => {
  const group = "/groups/12345678-1234-1234-1234-123456789abc";
  const player = `${group}/players/87654321-4321-4321-4321-cba987654321`;
  for (const path of [group, `${group}/elo`, `${group}/hall-of-fame`, player, `${group}?temporada=2026-Q1`]) {
    assert.deepEqual(parseIncomingLink(`padelaso-dev:/${path}`, "padelaso-dev"), { kind: "destination", path });
    assert.equal(opensOverHome(path), true, path);
  }
  for (const raw of [
    `padelaso-dev:/${group}?temporada=2026-Q5`,
    `padelaso-dev:/${group}?temporada=2026-Q1&next=//evil.com`,
    `padelaso-dev:/${group}?next=//evil.com`,
    `padelaso-dev:/${group}/elo?temporada=2026-Q1`,
    `padelaso-dev:/${group}/players/example`,
    `padelaso-dev:/${group}/settings`,
    `padelaso-dev:/${group}#elo`,
    "padelaso-dev://groups/example",
    `padelaso-test:/${group}`,
  ])
    assert.equal(parseIncomingLink(raw, "padelaso-dev").kind, "ignore", raw);
  // A match link opens over Home too, now that its screen has no «Volver a mi cuenta» (MAR-622).
  assert.equal(opensOverHome(matchPath), true);
  assert.equal(opensOverHome("/join/ABCD1234"), false);
});

test("shared web season links open the season screen, only on the build's own origin", () => {
  const origin = "https://app.padelaso.com";
  const group = "12345678-1234-1234-1234-123456789abc";
  const link = `${origin}/temporada?grupo=${group}&temporada=2026-Q3`;
  const path = `/groups/${group}?temporada=2026-Q3`;
  assert.equal(appPathForWebLink(link, origin), path);
  assert.equal(appPathForWebLink(`${origin}/temporada?temporada=2026-Q3&grupo=${group}`, origin), path);
  assert.deepEqual(parseIncomingLink(link, "padelaso", origin), { kind: "destination", path });
  for (const raw of [
    `${origin}/temporada?grupo=${group}`,
    `${origin}/temporada?grupo=${group}&temporada=2026-Q9`,
    `${origin}/temporada?grupo=example&temporada=2026-Q3`,
    `${origin}/temporada?grupo=${group}&temporada=2026-Q3&grupo=${group}`,
    `${origin}/temporada?grupo=${group}&temporada=2026-Q3&next=//evil.com`,
    `${origin}/temporada?grupo=${group}&temporada=2026-Q3#x`,
    `${origin}/stats?grupo=${group}&temporada=2026-Q3`,
    `${origin}/players/${group}`,
    `https://evil.com/temporada?grupo=${group}&temporada=2026-Q3`,
    `https://user@app.padelaso.com/temporada?grupo=${group}&temporada=2026-Q3`,
    `http://app.padelaso.com/temporada?grupo=${group}&temporada=2026-Q3`,
    "not a url",
  ])
    assert.equal(appPathForWebLink(raw, origin), null, raw);
  // Builds with no web app (development and test) never take web links.
  assert.equal(appPathForWebLink(link, null), null);
  assert.equal(parseIncomingLink(link, "padelaso-dev").kind, "ignore");
});

test("links shared with image cards open their screen, only with a valid query", () => {
  const origin = "https://app.padelaso.com";
  const group = "12345678-1234-1234-1234-123456789abc";
  const other = "abcdef12-1234-1234-1234-123456789abc";
  for (const [link, path] of [
    [`${origin}/compartido/partido?grupo=${group}&partido=${other}`, `/matches/${other}`],
    [`${origin}/compartido/jugador?grupo=${group}&jugador=${other}`, `/groups/${group}/players/${other}`],
    [`${origin}/compartido/temporada?grupo=${group}&temporada=2026-Q3`, `/groups/${group}?temporada=2026-Q3`],
    [`${origin}/compartido/partido?partido=${other.toUpperCase()}&grupo=${group}`, `/matches/${other}`],
  ])
    assert.equal(appPathForWebLink(link, origin), path, link);
  for (const raw of [
    `${origin}/compartido/partido?grupo=${group}`,
    `${origin}/compartido/partido?grupo=${group}&jugador=${other}`,
    `${origin}/compartido/partido?grupo=${group}&partido=../settings`,
    `${origin}/compartido/partido?grupo=${group}&partido=${other}&next=//evil.com`,
    `${origin}/compartido/partido?grupo=${group}&partido=${other}&partido=${other}`,
    `${origin}/compartido/temporada?grupo=${group}&temporada=2026-Q9`,
    `${origin}/compartido/otro?grupo=${group}&otro=${other}`,
    `https://evil.com/compartido/partido?grupo=${group}&partido=${other}`,
  ])
    assert.equal(appPathForWebLink(raw, origin), null, raw);
});

test("web invite links open the invite screen, with a personal invite's token and nothing else", () => {
  const origin = "https://app.padelaso.com";
  const token = "0123456789abcdef0123456789abcdef";
  assert.equal(appPathForWebLink(`${origin}/join/ABCD1234`, origin), "/join/ABCD1234");
  assert.equal(appPathForWebLink(`${origin}/join/ABCD1234?p=${token}`, origin), `/join/ABCD1234?p=${token}`);
  assert.equal(appPathForWebLink(`${origin}/join/ABCD1234?p=${token.toUpperCase()}`, origin), `/join/ABCD1234?p=${token}`);
  assert.deepEqual(parseIncomingLink(`${origin}/join/ABCD1234`, "padelaso", origin), { kind: "destination", path: "/join/ABCD1234" });
  for (const raw of [
    `${origin}/join/`,
    `${origin}/join/a`,
    `${origin}/join/ABCD1234/`,
    `${origin}/join/ABCD1234/extra`,
    `${origin}/join/a%2Fbcd`,
    `${origin}/join/ABCD1234?p=short`,
    `${origin}/join/ABCD1234?p=${token}&p=${token}`,
    `${origin}/join/ABCD1234?p=${token}&next=//evil.com`,
    `${origin}/join/ABCD1234?next=//evil.com`,
    `${origin}/join/ABCD1234#x`,
    "https://evil.com/join/ABCD1234",
    "https://user@app.padelaso.com/join/ABCD1234",
    "http://app.padelaso.com/join/ABCD1234",
  ])
    assert.equal(appPathForWebLink(raw, origin), null, raw);
  assert.equal(appPathForWebLink(`${origin}/join/ABCD1234`, null), null);
});

test("a scheduled match's link opens its screen, with nothing else in it", () => {
  const origin = "https://app.padelaso.com";
  const path = "/partido/ABCD1234/12345678-1234-1234-1234-123456789abc";
  assert.equal(appPathForWebLink(`${origin}${path}`, origin), path);
  assert.deepEqual(parseIncomingLink(`padelaso-dev:/${path}`, "padelaso-dev"), { kind: "destination", path });
  assert.equal(opensOverHome(path), false);
  for (const raw of [`${path}/extra`, `${path}?next=//evil.com`, `${path}#x`, "/partido/ABCD1234", "/partido/ABCD1234/example"])
    assert.equal(appPathForWebLink(`${origin}${raw}`, origin), null, raw);
});

test("a shared web link saved while signed out resumes after sign-in", async () => {
  for (const [link, path] of [
    [
      "https://app.padelaso.com/temporada?grupo=12345678-1234-1234-1234-123456789abc&temporada=2026-Q3",
      "/groups/12345678-1234-1234-1234-123456789abc?temporada=2026-Q3",
    ],
    ["https://app.padelaso.com/join/ABCD1234?p=0123456789abcdef0123456789abcdef", "/join/ABCD1234?p=0123456789abcdef0123456789abcdef"],
  ]) {
    const f = fixture();
    const controller = new f.controller.constructor({ auth: f.auth }, f.storage, "auth", "padelaso", f.native, "https://app.padelaso.com");
    await controller.start(link);
    assert.equal(controller.getSnapshot().status, "signedOut");
    assert.equal(controller.getSnapshot().pending, path);
    f.native.openBrowser = async () => ({ type: "success", url: "padelaso://auth/callback?code=one-use-code" });
    await controller.signIn("google");
    assert.equal(controller.getSnapshot().status, "ready");
    // The account screen opens it once, then its screen consumes it.
    assert.equal(controller.getSnapshot().pending, path);
    await controller.dismissPending(path);
    assert.equal(controller.getSnapshot().pending, null);
    assert.equal(f.storage.values.has("auth.pending"), false);
  }
});

test("links the app keeps, and every group and web link, route through the account screen", () => {
  const origin = "https://app.padelaso.com";
  const group = "12345678-1234-1234-1234-123456789abc";
  for (const raw of [
    `padelaso://groups/${group}`,
    `padelaso://groups/${group}/elo?extra=1`,
    "padelaso://groups/not-a-uuid",
    // Hostless and odd forms the router still resolves to /groups.
    `padelaso:/groups/${group}?extra=1`,
    `padelaso:///groups/${group}/elo?extra=1`,
    `padelaso:groups/${group}`,
    `padelaso://GROUPS/${group}`,
    `padelaso:///%67roups/${group}`,
    `${origin}/temporada?grupo=${group}&temporada=2026-Q3`,
    `${origin}/temporada`,
    `${origin}/join/ABCD1234`,
    `padelaso:/${matchPath}`,
    "padelaso://join/ABCD1234",
  ])
    assert.equal(linkRoute(raw, "padelaso", origin, false), "/", raw);
  for (const raw of [
    // Their own screens say these are wrong.
    "padelaso://matches/not-a-uuid",
    "padelaso://join/x",
    "padelaso://auth/callback?code=x",
    `padelaso-dev://groups/${group}`,
    `https://evil.com/temporada?grupo=${group}&temporada=2026-Q3`,
    "/groups/x",
  ])
    assert.equal(linkRoute(raw, "padelaso", origin, false), raw, raw);
  assert.equal(linkRoute(`${origin}/temporada`, "padelaso-dev", null, false), `${origin}/temporada`);
});

test("signed out, every link but the sign-in callback opens the sign-in screen (MAR-636)", () => {
  const origin = "https://app.padelaso.com";
  const match = `padelaso:/${matchPath}`;
  const badMatch = "padelaso://matches/not-a-uuid";
  const signIn = "padelaso://auth/callback?code=x";
  for (const raw of [match, badMatch, `${origin}/join/ABCD1234`])
    assert.equal(linkRoute(raw, "padelaso", origin, true), "/sign-in", raw);
  assert.equal(linkRoute(signIn, "padelaso", origin, true), signIn);
});

test("a new link removes the screens earlier links opened, and only those (MAR-617)", () => {
  const group = "12345678-1234-1234-1234-123456789abc";
  // As the router does it: the query ends up in the route's params.
  const opened = (name, path) => ({
    name,
    params: Object.fromEntries(new URL(linkedHref(path), "https://app.padelaso.com").searchParams),
  });
  const home = (key) => ({ key, name: "index" });
  const form = { name: "groups/[id]/matches/new", params: { id: group } };
  const elo = opened("groups/[id]/elo", `/groups/${group}/elo`);
  const season = opened("groups/[id]/index", `/groups/${group}?temporada=2026-Q1`);
  const invite = opened("join/[code]", "/join/ABCD1234");
  assert.equal(season.params.temporada, "2026-Q1");
  assert.deepEqual(withoutLinkedScreens([home("a"), elo, home("b"), season, home("c")]), [home("c")]);
  assert.deepEqual(withoutLinkedScreens([home("a"), invite, home("b")]), [home("b")]);
  // A form opened before a link, or from the screen it opened, stays with a screen to go back to.
  assert.deepEqual(withoutLinkedScreens([home("a"), form, home("b"), elo, home("c")]), [home("a"), form, home("c")]);
  assert.deepEqual(withoutLinkedScreens([home("a"), elo, form, home("b")]), [home("a"), form, home("b")]);
});

test("dismissing a reached link keeps a newer one", async () => {
  const f = fixture();
  const first = "/groups/12345678-1234-1234-1234-123456789abc";
  const second = "/groups/12345678-1234-1234-1234-123456789abc?temporada=2026-Q2";
  await f.controller.start(`padelaso-dev:/${first}`);
  await f.controller.handleUrl(`padelaso-dev:/${second}`);
  await f.controller.dismissPending(first);
  assert.equal(f.controller.getSnapshot().pending, second);
  assert.equal(f.storage.values.get("auth.pending").split(" ")[0], second);
  let release;
  const removeItem = f.storage.removeItem;
  f.storage.removeItem = async (key) => {
    if (key === "auth.pending") await new Promise((resolve) => (release = resolve));
    return removeItem(key);
  };
  const dismissing = f.controller.dismissPending(second);
  await f.controller.handleUrl(`padelaso-dev:/${first}`);
  release();
  await dismissing;
  assert.equal(f.controller.getSnapshot().pending, first);
  assert.equal(f.storage.values.get("auth.pending").split(" ")[0], first);
});

test("a new link is pending before it's saved, so the account screen opens it and not the last one (MAR-614)", async () => {
  // The router reaches the account screen right after the link arrives. If it
  // still saw the match link opened before, it went back to that match and
  // the group link was lost.
  const f = fixture(session());
  const match = "/matches/12345678-1234-1234-1234-123456789abc";
  const group = "/groups/12345678-1234-1234-1234-123456789abc/elo";
  await f.controller.start(`padelaso-dev:/${match}`);
  let release;
  const setItem = f.storage.setItem;
  f.storage.setItem = async (key, value) => {
    if (key === "auth.pending") await new Promise((resolve) => (release = resolve));
    return setItem(key, value);
  };
  const saving = f.controller.handleUrl(`padelaso-dev:/${group}`);
  assert.equal(f.controller.getSnapshot().pending, group);
  // Its screen is reached before the save ends: the save mustn't bring it back.
  const dismissing = f.controller.dismissPending(group);
  release();
  await Promise.all([saving, dismissing]);
  assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal(f.storage.values.has("auth.pending"), false);
});

test("a failed delete still consumes the reached link, now and after a relaunch", async () => {
  // The real adapter: its setItem deletes before writing, so overwriting the link fails too.
  const raw = memory();
  const deleteFails = { on: false };
  const removeRaw = raw.removeItem;
  raw.removeItem = async (key) => {
    if (deleteFails.on && (key === "auth.pending" || key.startsWith("auth.pending.")))
      throw new Error("keychain");
    return removeRaw(key);
  };
  const storage = createSessionStorage(raw);
  const f = fixture(null, storage);
  const path = "/groups/12345678-1234-1234-1234-123456789abc/elo";
  await f.controller.start(`padelaso-dev:/${path}`);
  deleteFails.on = true;
  await f.controller.dismissPending(path);
  assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal((await storage.getItem("auth.pending")).split(" ")[0], path);
  const relaunched = fixture(null, storage);
  await relaunched.controller.start(null);
  assert.equal(relaunched.controller.getSnapshot().pending, null);
  // The same link opened again later still opens while the first opening's
  // mark is still stored.
  deleteFails.on = false;
  assert.ok(await storage.getItem("auth.consumed"));
  await relaunched.controller.handleUrl(`padelaso-dev:/${path}`);
  assert.ok(await storage.getItem("auth.consumed"));
  const again = fixture(null, storage);
  await again.controller.start(null);
  assert.equal(again.controller.getSnapshot().pending, path);
});

test("a link the store couldn't save closes without reopening the one before it (MAR-614)", async () => {
  // The real adapter: its setItem deletes first, so a failed delete fails the save too.
  const raw = memory();
  const deleteFails = { on: false };
  const removeRaw = raw.removeItem;
  raw.removeItem = async (key) => {
    if (deleteFails.on && (key === "auth.pending" || key.startsWith("auth.pending.")))
      throw new Error("keychain");
    return removeRaw(key);
  };
  const storage = createSessionStorage(raw);
  const f = fixture(null, storage);
  const first = "/groups/12345678-1234-1234-1234-123456789abc/elo";
  const second = "/matches/12345678-1234-1234-1234-123456789abc";
  await f.controller.start(`padelaso-dev:/${first}`);
  deleteFails.on = true;
  await f.controller.dismissPending(first);
  await f.controller.handleUrl(`padelaso-dev:/${second}`);
  assert.equal(f.controller.getSnapshot().pending, second);
  await f.controller.dismissPending(second);
  const relaunched = fixture(null, storage);
  await relaunched.controller.start(null);
  assert.equal(relaunched.controller.getSnapshot().pending, null);
});

test("a link saved by an earlier version, without an opening id, still opens", async () => {
  const storage = memory();
  const path = "/groups/12345678-1234-1234-1234-123456789abc/elo";
  await storage.setItem("auth.pending", path);
  const f = fixture(null, storage);
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().pending, path);
});

test("when the store refuses every write, a reached link still closes for the session and says why", async () => {
  const f = fixture();
  const path = "/groups/12345678-1234-1234-1234-123456789abc/elo";
  await f.controller.start(`padelaso-dev:/${path}`);
  f.storage.removeItem = async () => {
    throw new Error("keychain");
  };
  f.storage.setItem = async () => {
    throw new Error("keychain");
  };
  await f.controller.dismissPending(path);
  assert.equal(f.controller.getSnapshot().pending, null);
  assert.ok(f.controller.getSnapshot().message);
});

test("a saved group link survives a cold start and clears with dismissPending", async () => {
  const storage = memory();
  const path = "/groups/12345678-1234-1234-1234-123456789abc?temporada=2026-Q1";
  await storage.setItem("auth.pending", path);
  const f = fixture(null, storage);
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().pending, path);
  await f.controller.dismissPending();
  assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal(storage.values.has("auth.pending"), false);
});

test("cold-start callback uses the saved transaction and resumes the saved destination", async () => {
  const storage = memory();
  await storage.setItem(
    "auth.attempt",
    JSON.stringify({ owner: null, expires: Date.now() + 60_000 }),
  );
  await storage.setItem("auth.pending", matchPath);
  const f = fixture(null, storage);
  await f.controller.start(callback);
  assert.equal(f.controller.getSnapshot().status, "ready");
  assert.equal(f.controller.getSnapshot().pending, matchPath);
});

test("missing, expired and wrong-account callback transactions never exchange codes", async () => {
  for (const attempt of [
    null,
    { owner: null, expires: Date.now() - 1 },
    { owner: "different-user", expires: Date.now() + 60_000 },
  ]) {
    const f = fixture();
    if (attempt)
      await f.storage.setItem("auth.attempt", JSON.stringify(attempt));
    await f.controller.start(callback);
    assert.equal(
      f.calls.some(([name]) => name === "exchange"),
      false,
    );
    assert.equal(f.controller.getSnapshot().status, "signedOut");
    assert.ok(f.controller.getSnapshot().message);
  }
});

test("cancellation is recoverable and preserves a pending invite", async () => {
  const f = fixture();
  await f.controller.start("padelaso-dev://join/ABCD1234");
  f.native.openBrowser = async () => ({ type: "cancel" });
  await f.controller.signIn("google");
  assert.equal(f.controller.getSnapshot().message, "cancelled");
  assert.equal(f.controller.getSnapshot().pending, "/join/ABCD1234");
  assert.equal(f.controller.getSnapshot().busy, false);
  assert.equal(f.storage.values.has("auth-code-verifier"), false);
  f.native.openBrowser = async () => ({ type: "success", url: callback });
  await f.controller.signIn("google");
  assert.equal(f.controller.getSnapshot().status, "ready");
});

test("restored sessions require server verification; a network failure allows retry", async () => {
  const f = fixture(session());
  f.auth.getUser = async () => ({
    data: { user: null },
    error: { status: 503 },
  });
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().status, "error");
  assert.equal(f.controller.getSnapshot().session, null);
  f.auth.getUser = async () => ({
    data: { user: session().user },
    error: null,
  });
  await f.controller.validate();
  assert.equal(f.controller.getSnapshot().status, "ready");
  assert.equal(f.controller.getSnapshot().message, null);
});

test("revoked sessions clear local state before exposing any authenticated route", async () => {
  const f = fixture(session());
  f.auth.getUser = async () => ({
    data: { user: null },
    error: { status: 401 },
  });
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().session, null);
  assert.equal(f.controller.getSnapshot().status, "signedOut");
  assert.equal(f.storage.values.get("auth.signed-out"), "expired");
});

test("foreground refresh starts/stops with app state and can restore refreshed tokens", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  f.setSession({ ...session(), access_token: "refreshed-token" });
  await f.controller.foreground(true);
  await f.controller.foreground(false);
  assert.equal(
    f.controller.getSnapshot().session.access_token,
    "refreshed-token",
  );
  assert.ok(f.calls.some(([name]) => name === "startRefresh"));
  assert.ok(f.calls.some(([name]) => name === "stopRefresh"));
});

test("sign-out immediately discards user context and pending links; late reads cannot restore it", async () => {
  const f = fixture(session());
  await f.controller.start(`padelaso-dev:/${matchPath}`);
  const gate = deferred();
  f.auth.getUser = () => gate.promise;
  const validation = f.controller.validate();
  await Promise.resolve();
  const previousRevision = f.controller.getSnapshot().revision;
  const signingOut = f.controller.signOut();
  assert.equal(f.controller.getSnapshot().session, null);
  assert.equal(f.controller.getSnapshot().pending, null);
  await signingOut;
  gate.resolve({ data: { user: session().user }, error: null });
  await validation;
  assert.equal(f.controller.getSnapshot().session, null);
  assert.ok(f.controller.getSnapshot().revision > previousRevision);
  f.auth.getUser = async () => ({
    data: { user: session("next-user").user },
    error: null,
  });
  f.setSession(session("next-user"));
  await f.controller.validate();
  assert.equal(f.controller.getSnapshot().session.user.id, "next-user");
  assert.equal(f.controller.getSnapshot().pending, null);
});

test("interrupted sign-out tombstone prevents restoring a previously saved session", async () => {
  const f = fixture(session());
  await f.storage.setItem("auth.signed-out", "1");
  await f.storage.setItem("auth.pending", matchPath);
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().status, "signedOut");
  assert.equal(f.controller.getSnapshot().session, null);
  // Saved before the sign-out, so it mustn't reach the next account.
  assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal(f.storage.values.has("auth.pending"), false);
});

test("closing the app while it finishes an interrupted sign-out never restores the account (MAR-708)", async () => {
  for (const [name, mark, finish] of [
    ["relaunch", "1", (c) => c.start(null)],
    ["relaunch, expired session", "expired", (c) => c.start(null)],
    ["signing out again after a failure", null, (c) => c.signOut()],
  ]) {
    const raw = memory();
    const launch = () => withStoredSession({ ...createSessionStorage(raw), values: raw.values });
    const { controller, storage } = launch();
    await storage.setItem("auth", "refresh-token");
    const remove = raw.removeItem;
    if (mark) await storage.setItem("auth.signed-out", mark);
    else {
      await controller.start(null);
      raw.removeItem = async (key) => {
        if (key === "auth") throw new Error("Keychain unavailable");
        await remove(key);
      };
      await controller.signOut();
      assert.equal(controller.getSnapshot().status, "error", name);
    }
    const closed = deferred();
    raw.removeItem = async (key) => {
      await remove(key);
      if (key !== "auth.signed-out") return;
      closed.resolve();
      await new Promise(() => {}); // The app is gone: nothing after this delete runs.
    };
    await Promise.race([finish(controller), closed.promise]);
    raw.removeItem = remove;
    const relaunched = launch().controller;
    await relaunched.start(null);
    assert.equal(relaunched.getSnapshot().status, "signedOut", name);
    assert.equal(raw.values.has("auth"), false, name);
  }
});

test("no sign-in starts while a relaunch finishes an interrupted sign-out, which would undo it", async () => {
  const f = fixture(session());
  await f.storage.setItem("auth.signed-out", "1");
  const revoking = deferred();
  const reached = deferred();
  f.auth.signOut = () => {
    reached.resolve();
    return revoking.promise;
  };
  const starting = f.controller.start(null);
  await reached.promise;
  await f.controller.signIn("google");
  assert.equal(f.calls.some(([name]) => name === "oauth"), false);
  f.setSession(null);
  revoking.resolve({ error: null });
  await starting;
  await f.controller.signIn("google");
  assert.equal(f.controller.getSnapshot().status, "ready");
  assert.equal(f.storage.values.has("auth.signed-out"), false);
});

test("a link opened after signing out survives relaunches and the next sign-in (MAR-635)", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  await f.controller.signOut();
  await f.controller.handleUrl(`padelaso-dev:/${matchPath}`);
  await fixture(null, f.storage).controller.start(null);
  const restored = fixture(null, f.storage);
  await restored.controller.start(null);
  assert.equal(restored.controller.getSnapshot().pending, matchPath);
  await restored.controller.signIn("google");
  assert.equal(restored.controller.getSnapshot().status, "ready");
  assert.equal(restored.controller.getSnapshot().pending, matchPath);
});

test("switching account keeps the link for the next one, also across a restart, and drops the session (MAR-663)", async () => {
  const f = fixture(session("outsider"));
  await f.controller.start(null);
  f.storage.values.set("auth", "refresh-token");
  const save = f.storage.setItem;
  f.storage.setItem = async (key, value) => {
    // Closing the app here must not leave the link with the old account.
    if (key === "auth.pending") assert.equal(f.storage.values.has("auth"), false);
    return save(key, value);
  };
  await f.controller.switchAccount(matchPath);
  assert.equal(f.controller.getSnapshot().status, "signedOut");
  assert.equal(f.controller.getSnapshot().pending, matchPath);
  assert.equal(f.storage.values.has("auth"), false);

  const next = fixture(null, f.storage);
  await next.controller.start(null);
  await next.controller.signIn("google");
  const state = next.controller.getSnapshot();
  assert.equal(state.session.user.id, "original-google-user");
  assert.equal(state.pending, matchPath);
});

/** A fixture whose session lives in storage, so a relaunch on the same storage finds it. */
function withStoredSession(storage) {
  const f = fixture(null, storage);
  f.auth.getSession = async () => ({
    data: { session: storage.values.has("auth") ? session() : null },
    error: null,
  });
  f.auth.getUser = async () => ({ data: { user: session().user }, error: null });
  return f;
}
/** Storage with a saved session, whose changes fail while `refuses(operation, key)` says so. */
function refusingStorage() {
  const storage = memory();
  storage.values.set("auth", "refresh-token");
  storage.refuses = () => false;
  for (const operation of ["setItem", "removeItem"]) {
    const change = storage[operation];
    storage[operation] = async (key, value) => {
      if (storage.refuses(operation, key)) throw new Error("Keychain unavailable");
      return change(key, value);
    };
  }
  return storage;
}

test("a sign-out that storage interrupted is finished by the next check, never undone (MAR-669)", async () => {
  for (const [name, leave, check] of [
    ["signOut, validate", (c) => c.signOut(), (c) => c.validate()],
    ["switchAccount, foreground", (c) => c.switchAccount(matchPath), (c) => c.foreground(true)],
  ]) {
    const storage = refusingStorage();
    storage.values.set("auth.pending", matchPath);
    const { controller } = withStoredSession(storage);
    await controller.start(null);
    assert.equal(controller.getSnapshot().status, "ready", name);
    storage.refuses = () => true;
    await leave(controller);
    // Opened after the sign-out, so it's for the next account.
    await controller.handleUrl("padelaso-dev://join/ABCD1234");
    await check(controller);
    assert.equal(controller.getSnapshot().status, "error", name);
    assert.equal(controller.getSnapshot().message, "storage", name);
    storage.refuses = () => false;
    await check(controller);
    const state = controller.getSnapshot();
    assert.equal(state.status, "signedOut", name);
    assert.equal(state.busy, false, name);
    assert.equal(state.pending, "/join/ABCD1234", name);
    assert.equal(storage.values.has("auth"), false, name);
    assert.match(storage.values.get("auth.pending"), /^\/join\/ABCD1234 /, name);
  }
});

test("a sign-out still erases the session when another key can't change (MAR-669)", async () => {
  for (const refused of ["setItem auth.signed-out", "removeItem auth.pending"]) {
    const storage = refusingStorage();
    const { controller } = withStoredSession(storage);
    await controller.start(null);
    storage.refuses = (operation, key) => `${operation} ${key}` === refused;
    await controller.signOut();
    assert.equal(storage.values.has("auth"), false, refused);
  }
});

test("a sign-out whose session can't be erased is also finished after a relaunch (MAR-669)", async () => {
  const storage = refusingStorage();
  const before = withStoredSession(storage);
  await before.controller.start(null);
  storage.refuses = (operation, key) => operation === "removeItem" && key === "auth";
  await before.controller.signOut();
  await before.controller.handleUrl(`padelaso-dev:/${matchPath}`);
  await before.controller.validate();
  const { controller } = withStoredSession(storage);
  await controller.start(null);
  storage.refuses = () => false;
  await controller.validate();
  assert.equal(controller.getSnapshot().status, "signedOut");
  assert.equal(storage.values.has("auth"), false);
});

test("a launch that can't read the sign-out mark reads it again on the next check (MAR-705)", async () => {
  for (const [name, mark, saved, check, status] of [
    ["interrupted, validate", "1", true, (c) => c.validate(), "signedOut"],
    ["interrupted, foreground", "1", true, (c) => c.foreground(true), "signedOut"],
    // The mark stays after a finished sign-out: a link saved since then is for the next account.
    ["finished", "expired", false, (c) => c.validate(), "signedOut"],
    ["never signed out", null, true, (c) => c.validate(), "ready"],
  ]) {
    const storage = refusingStorage();
    if (!saved) storage.values.delete("auth");
    if (mark) storage.values.set("auth.signed-out", mark);
    storage.values.set("auth.pending", matchPath);
    const { controller } = withStoredSession(storage);
    const read = storage.getItem;
    storage.getItem = async () => {
      throw new Error("Keychain unavailable");
    };
    await controller.start(null);
    await check(controller);
    assert.equal(controller.getSnapshot().status, "error", name);
    assert.equal(controller.getSnapshot().message, "storage", name);
    storage.getItem = read;
    await check(controller);
    const state = controller.getSnapshot();
    assert.equal(state.status, status, name);
    assert.equal(state.message, null, name);
    assert.equal(state.busy, false, name);
    assert.equal(storage.values.has("auth"), status === "ready", name);
    assert.equal(storage.values.has("auth.pending"), mark !== "1", name);
  }
});

test("offline sign-out still removes credentials from persistent storage", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  await f.storage.setItem("auth", "saved-session");
  f.auth.signOut = async () => ({ error: { status: 503 } });
  await f.controller.signOut();
  assert.equal(f.storage.values.has("auth"), false);
  assert.equal(f.controller.getSnapshot().session, null);
  assert.equal(f.controller.getSnapshot().message, "signedOutLocally");
});

test("a pending match survives session revocation and the following cold start", async () => {
  const f = fixture(session());
  f.auth.getUser = async () => ({
    data: { user: null },
    error: { status: 401 },
  });
  await f.controller.start(`padelaso-dev:/${matchPath}`);
  assert.equal(f.controller.getSnapshot().pending, matchPath);
  const restored = fixture(null, f.storage);
  await restored.controller.start(null);
  assert.equal(restored.controller.getSnapshot().pending, matchPath);
  await restored.controller.signIn("google");
  assert.equal(restored.controller.getSnapshot().status, "ready");
  assert.equal(restored.controller.getSnapshot().pending, matchPath);
});

test("two sign-in taps during validation launch only one provider transaction", async () => {
  const f = fixture();
  await f.controller.start(null);
  const gate = deferred();
  f.auth.getSession = () => gate.promise;
  const checking = f.controller.validate();
  f.native.openBrowser = async () => ({ type: "cancel" });
  const first = f.controller.signIn("google");
  const second = f.controller.signIn("google");
  gate.resolve({ data: { session: null }, error: null });
  await Promise.all([checking, first, second]);
  assert.equal(f.calls.filter(([name]) => name === "oauth").length, 1);
});

test("sign-out clears credentials even when remote revocation throws", async () => {
  const f = fixture(session());
  await f.controller.start(null);
  await f.storage.setItem("auth", "persisted-token");
  f.auth.signOut = async () => {
    throw new Error("Network offline");
  };
  await f.controller.signOut();
  assert.equal(f.storage.values.has("auth"), false);
  assert.ok(f.storage.values.has("auth.signed-out"));
  assert.equal(f.controller.getSnapshot().status, "signedOut");
});

test("failure to securely clear a revoked session presents recovery instead of silently continuing", async () => {
  const f = fixture(session());
  f.auth.getUser = async () => ({
    data: { user: null },
    error: { status: 401 },
  });
  f.storage.setItem = async () => {
    throw new Error("Keychain unavailable");
  };
  await f.controller.start(null);
  assert.equal(f.controller.getSnapshot().status, "error");
  assert.equal(f.controller.getSnapshot().session, null);
  assert.equal(f.controller.getSnapshot().message, "storage");
});
