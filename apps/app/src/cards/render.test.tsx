import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { CardFormat } from "@padelaso/data/cards";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { sampleCard } from "./sample";
import { cardLayout } from "./theme";

// A long group name, so the header has to cut it.
const group = { id: "g", name: "Los del jueves por la tarde en el club de pádel de siempre", emoji: "🎾" };

async function sample(format: CardFormat, locale: Locale): Promise<ReactElement> {
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
  const element = await sampleCard.render(
    { client: {} as SupabaseClient, userId: "u", group, layout: cardLayout(format), locale, t, write },
    {},
  );
  if (!element) throw new Error("no card");
  return element;
}

const text = (element: ReactElement) =>
  renderToStaticMarkup(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// The rendered PNG (size, dimensions, no name text sent to Google Fonts) is
// checked through the route, in card-route.integration.test.ts.
describe("card base", () => {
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
