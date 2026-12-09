import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cardImagePath } from "@padelaso/data/cards";
import { integrationFixtures, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { sampleCard } from "./sample";

const ORIGIN = "https://padelaso.test";
const { createUser, createGroup, cleanup } = integrationFixtures("cards");
const GET = cardRoute(sampleCard);

let groupId: string;
let member: TestUser;
let outsider: TestUser;

function request(path: string, jwt?: string) {
  return GET(new Request(`${ORIGIN}${path}`, { headers: jwt ? { authorization: `Bearer ${jwt}` } : {} }));
}

describe("card images", () => {
  beforeAll(async () => {
    member = await createUser("member");
    outsider = await createUser("outsider");
    groupId = await createGroup("Cards", member.id);
  });
  afterAll(cleanup);

  beforeEach(() => {
    // Satori's emoji and font downloads stay offline; the database calls go through.
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
      /jsdelivr|googleapis/.test(String(url instanceof Request ? url.url : url))
        ? Promise.resolve(new Response(null, { status: 404 }))
        : realFetch(url, init));
  });
  afterEach(() => vi.unstubAllGlobals());

  const path = () => cardImagePath({ card: "sample", groupId, format: "square" });

  it("gives a member of the group the PNG, with the native app's bearer session", async () => {
    const response = await request(path(), member.jwt);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it("refuses someone who isn't a member as if the group didn't exist", async () => {
    const response = await request(path(), outsider.jwt);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).not.toBe("image/png");
  });

  it("refuses a request without a valid session", async () => {
    expect((await request(path())).status).toBe(401);
    expect((await request(path(), "not-a-jwt")).status).toBe(401);
  });

  it("never reads the session from the URL", async () => {
    expect((await request(`${path()}&access_token=${member.jwt}&token=${member.jwt}`)).status).toBe(401);
  });
});
