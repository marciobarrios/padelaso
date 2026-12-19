import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ownEmojis, twemojiCode } from "../../scripts/twemoji.mjs";
import { renderCard } from "./card-route";
import twemoji from "./twemoji.json";

afterEach(() => vi.unstubAllGlobals());

// MAR-487: next/og downloads each emoji from jsDelivr, and a failed request failed the card.
it("draws a card while jsDelivr can't be reached", async () => {
  const outbound: string[] = [];
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url instanceof Request ? url.url : url);
    if (target.startsWith("data:") || target.startsWith("file:")) return realFetch(url, init);
    outbound.push(target);
    return Promise.reject(new TypeError("fetch failed"));
  });

  // 🎾 and 🦵🏽 are Padelaso's own; a group can be named with any emoji, such as 🦭.
  const card = createElement("div", { style: { display: "flex" } }, "🎾 🦵🏽 Los del jueves 🦭");
  const response = await renderCard(card, "og", "card.png");

  expect(response.headers.get("content-type")).toBe("image/png");
  expect(outbound).toEqual([expect.stringMatching(/1f9ad\.svg$/)]);
});

it("has a drawing for every emoji Padelaso itself uses", () => {
  // Missing some? Run `pnpm --filter @padelaso/app twemoji`.
  expect(ownEmojis().filter((emoji) => !(twemojiCode(emoji) in twemoji))).toEqual([]);
});
