import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@padelaso/i18n";

const { getRequestLocale, readInvitePreview } = vi.hoisted(() => ({
  getRequestLocale: vi.fn<() => Promise<Locale>>(),
  readInvitePreview: vi.fn(),
}));
vi.mock("@/i18n/request-locale", () => ({ getRequestLocale }));
vi.mock("./_lib/invite-preview", () => ({ readInvitePreview }));
// The image's JSX, instead of a PNG.
vi.mock("next/og", () => ({
  ImageResponse: class {
    constructor(readonly element: ReactElement) {}
  },
}));

import Image from "./opengraph-image";

async function imageText(code: string) {
  const image = (await Image({ params: Promise.resolve({ code }) })) as unknown as { element: ReactElement };
  return renderToStaticMarkup(image.element).replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ").trim();
}

describe("invite preview image", () => {
  beforeEach(() => {
    readInvitePreview.mockImplementation(async (code: string) =>
      code === "ABC123" ? { name: "Los del jueves", emoji: "🎾", memberCount: 4 } : null);
  });

  it("is in Spanish, as before, for a Spanish request or one without a language", async () => {
    getRequestLocale.mockResolvedValue("es");
    expect(await imageText("ABC123")).toBe(
      "🎾 Te han invitado a Los del jueves 4 miembros 🏸 Padelaso · Partidos, estadísticas y rankings con tus amigos",
    );
    expect(await imageText("ZZZ999")).toBe(
      "🎾 Invitación no válida Pide un enlace nuevo 🏸 Padelaso · Partidos, estadísticas y rankings con tus amigos",
    );
  });

  it("follows the request's language", async () => {
    getRequestLocale.mockResolvedValue("en");
    expect(await imageText("ABC123")).toBe(
      "🎾 You've been invited to Los del jueves 4 members 🏸 Padelaso · Matches, stats and rankings with your friends",
    );
    expect(await imageText("ZZZ999")).toBe(
      "🎾 Invalid invite Ask for a new link 🏸 Padelaso · Matches, stats and rankings with your friends",
    );
  });
});
