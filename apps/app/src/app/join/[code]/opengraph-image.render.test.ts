import { afterEach, expect, it, vi } from "vitest";

const { readInvitePreview } = vi.hoisted(() => ({ readInvitePreview: vi.fn() }));
vi.mock("@/i18n/request-locale", () => ({ getRequestLocale: async () => "es" }));
vi.mock("./_lib/invite-preview", () => ({ readInvitePreview }));

import Image from "./opengraph-image";

afterEach(() => vi.unstubAllGlobals());

// A real render: for a character its fonts lack, next/og asks Google Fonts
// with that character in the URL (MAR-486).
it("draws a group name in any script without sending it to Google Fonts", async () => {
  readInvitePreview.mockResolvedValue({ name: "Los 木曜日 Ελλάς ש ع ไ Àlex Жора ♥ 🦭", emoji: "🎾", memberCount: 4 });
  const outbound: string[] = [];
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url instanceof Request ? url.url : url);
    if (target.startsWith("data:") || target.startsWith("file:")) return realFetch(url, init);
    outbound.push(target);
    return Promise.resolve(
      target.includes("twemoji")
        ? new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="#fc0"/></svg>')
        : new Response(null, { status: 404 }),
    );
  });

  const image = await Image({ params: Promise.resolve({ code: "ABC123" }) });
  expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(0);

  expect(outbound.length).toBeGreaterThan(0); // 🦭, which twemoji.json lacks
  expect(outbound.filter((url) => !url.includes("twemoji"))).toEqual([]);
});
