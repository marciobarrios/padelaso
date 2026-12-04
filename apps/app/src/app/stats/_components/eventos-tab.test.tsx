import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Locale } from "@padelaso/i18n";
import type { Player } from "@padelaso/domain/types";
import { IntlClientProvider } from "@/i18n/intl-client-provider";
import { loadMessages } from "@/i18n/messages";
import { EventosTab } from "./eventos-tab";

const ana: Player = { id: "ana", name: "Ana", emoji: "🎾", groupId: "g", createdAt: "2026-01-01T00:00:00Z", userId: null };

describe("EventosTab events per match (MAR-344)", () => {
  it.each<[Locale, string]>([
    ["es", "1,5/p"],
    ["en", "1.5/m"],
  ])("writes the rate with the %s decimal separator", async (locale, expected) => {
    render(
      <IntlClientProvider locale={locale} messages={await loadMessages(locale)}>
        <EventosTab
          leaderboards={[{
            type: "bola_fuera",
            totalCount: 6,
            entries: [{ playerId: "ana", count: 6, matchesPlayed: 4, perMatch: 1.5, eligible: true }],
          }]}
          eventRecords={new Map()}
          playerMap={new Map([["ana", ana]])}
          selectedPlayer="ana"
        />
      </IntlClientProvider>,
    );
    expect(screen.getByText(expected).textContent).toBe(expected);
  });
});
