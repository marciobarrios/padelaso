import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FORMATS, cardFormats, cardImagePath } from "@padelaso/data/cards";
import { integrationFixtures, type TestUser } from "@/test/integration";
import { cardRoute } from "./card-route";
import { sampleCard } from "./sample";

const ORIGIN = "https://padelaso.test";
const { createUser, createGroup, cleanup } = integrationFixtures("cards");
const GET = cardRoute(sampleCard);

// Scripts Geist lacks, odd spaces, ♥ and an unassigned code point: next/og
// would send these to Google Fonts if `renderCard` let them through.
const GROUP_NAME = "Cards 木曜日 Ελλάς ש ع ไ 🦭 Àlex\u202FЖора ♥ soft\u00ADhyphen \u{1F02C}";

let groupId: string;
/**
 * Requests that left for the internet during this file: everything but the
 * local stack and data: URLs. Kept for the whole file, since next/og caches
 * its font lookups by text and asks only on the first render.
 */
const outbound: string[] = [];
let member: TestUser;
let outsider: TestUser;

function request(path: string, jwt?: string) {
  return GET(new Request(`${ORIGIN}${path}`, { headers: jwt ? { authorization: `Bearer ${jwt}` } : {} }));
}

describe("card images", () => {
  beforeAll(async () => {
    member = await createUser("member");
    outsider = await createUser("outsider");
    groupId = await createGroup(GROUP_NAME, member.id);
  });
  afterAll(cleanup);

  beforeEach(() => {
    // Satori's emoji and font downloads stay offline (a flat emoji-sized SVG
    // stands in for Twemoji); the database calls go through.
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url instanceof Request ? url.url : url);
      if (!target.startsWith("data:") && !target.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL!)) outbound.push(target);
      if (target.includes("twemoji")) {
        return Promise.resolve(new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="#fc0"/></svg>'));
      }
      return /jsdelivr|googleapis/.test(target) ? Promise.resolve(new Response(null, { status: 404 })) : realFetch(url, init);
    });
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

  // WhatsApp drops link previews over ~300 KB, and a heavy image is slow to send.
  it.each(cardFormats)("draws %s at its size, under 300 KB", async (format) => {
    const response = await request(cardImagePath({ card: "sample", groupId, format }), member.jwt);
    const png = new Uint8Array(await response.arrayBuffer());
    const header = new DataView(png.buffer);
    expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual(CARD_FORMATS[format]);
    expect(png.byteLength).toBeLessThan(300 * 1024);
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

  it("sent no name text to Google Fonts in any render, whatever the script", async () => {
    expect(outbound.length).toBeGreaterThan(0); // 🦭, which twemoji.json lacks
    expect(outbound.filter((url) => !url.includes("twemoji"))).toEqual([]);
  });
});
