// @vitest-environment node
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@padelaso/i18n";
import { CARD_FORMATS, cardFormats, type CardFormat } from "@padelaso/data/cards";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { renderCard } from "./card-route";
import { sampleCard } from "./sample";
import { cardLayout } from "./theme";

// WhatsApp drops link previews over ~300 KB, and a heavy image is slow to send.
const MAX_BYTES = 300 * 1024;

// A long group name, so the header has to cut it.
const group = { id: "g", name: "Los del jueves por la tarde en el club de pádel de siempre", emoji: "🎾" };

async function sample(format: CardFormat, locale: Locale, groupName = group.name): Promise<ReactElement> {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const element = await sampleCard.render(
    { client: {} as SupabaseClient, group: { ...group, name: groupName }, layout: cardLayout(format), locale, t, write },
    {},
  );
  if (!element) throw new Error("no card");
  return element;
}

const text = (element: ReactElement) =>
  renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("card base", () => {
  beforeEach(() => {
    // Satori fetches each emoji's SVG (twemoji) and fonts for scripts Geist lacks.
    // Answer offline with a flat emoji-sized SVG, and nothing else.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) =>
        String(url).includes("twemoji")
          ? new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="#fc0"/></svg>')
          : new Response(null, { status: 404 }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(cardFormats)("renders %s at its size and under 300 KB", async (format) => {
    const response = await renderCard(await sample(format, "es"), format, `padelaso-sample-${format}.png`);
    const png = new Uint8Array(await response.arrayBuffer());
    const header = new DataView(png.buffer);

    expect(response.headers.get("content-type")).toBe("image/png");
    expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual(CARD_FORMATS[format]);
    expect(png.byteLength).toBeLessThan(MAX_BYTES);
  });

  it("sends no name text to Google Fonts, whatever the script", async () => {
    const element = await sample("square", "es", "Los 木曜日 del Ελλάς ש ع ไ 🎾 Àlex\u202FЖора ♥ soft\u00ADhyphen \u{1F02C}");
    await renderCard(element, "square", "card.png");
    const requested = vi.mocked(fetch).mock.calls.map(([url]) => decodeURIComponent(String(url)));
    expect(requested.filter((url) => !url.includes("twemoji"))).toEqual([]);
  });

  it("writes in the reader's language and names deleted players as the app does", async () => {
    const spanish = text(await sample("story", "es"));
    expect(spanish).toContain("9 de diciembre de 2026");
    expect(spanish).toContain("[Jugador eliminado] · Pablo");
    expect(spanish).toContain("Víbora");
    expect(spanish).toContain("Campeón de la temporada");

    const english = text(await sample("story", "en"));
    expect(english).toContain("December 9, 2026");
    expect(english).toContain("[Deleted player] · Pablo");
    expect(english).toContain("Season champion");
  });
});
