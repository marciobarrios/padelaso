// A card that shows every shared component with fixed sample data: the
// reference for building a card, and what the render tests draw. Its route,
// `/api/cards/sample`, only answers in development (`next dev`), since a card
// in production shows only what the group recorded.

import { z } from "zod";
import { getEventConfig } from "@padelaso/domain/events";
import { AWARD_LABEL } from "@padelaso/domain/season-recap";
import type { MatchEventType } from "@padelaso/domain/types";
import type { CardDefinition } from "./card-route";
import { AwardBlock, CardFrame, CardPanel, MomentChip, MomentChips, PlayerRow, PodiumMedal, SetScore } from "./components";

/** Sample players: a very long name, a deleted player (`null`), and short ones. */
export const SAMPLE_PLAYERS = [
  { name: "Maximiliano Fernández de la Torre-Villalobos", emoji: "🦅", eloChange: 18 },
  { name: "Lucía", emoji: "🐍", eloChange: 18 },
  { name: null, emoji: "👻", eloChange: -18 },
  { name: "Pablo", emoji: "🧱", eloChange: 0 },
] as const;

const SAMPLE_SETS = [
  { team1Score: 6, team2Score: 4 },
  { team1Score: 3, team2Score: 6 },
  { team1Score: 7, team2Score: 6 },
];

const SAMPLE_MOMENTS: { type: MatchEventType; count: number }[] = [
  { type: "vibora", count: 3 },
  { type: "por_debajo_piernas", count: 1 },
  { type: "remate_red", count: 2 },
  { type: "bandeja", count: 1 },
];

export const sampleCard: CardDefinition<Record<string, never>> = {
  name: "sample",
  params: z.object({}).transform(() => ({})),
  async render({ group, layout, locale, t, write }) {
    const names = SAMPLE_PLAYERS.map((player) => player.name ?? t("common.deletedPlayer"));
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
      new Date("2026-12-09T19:00:00Z"),
    );
    const wide = layout.direction === "row";
    return (
      <CardFrame layout={layout} group={group} subtitle={date}>
        <CardPanel layout={layout} style={wide ? { flex: 1 } : undefined}>
          <SetScore
            layout={layout}
            sets={SAMPLE_SETS}
            teams={[`${names[0]} · ${names[1]}`, `${names[2]} · ${names[3]}`]}
          />
          {!wide && (
            <MomentChips layout={layout}>
              {SAMPLE_MOMENTS.map(({ type, count }) => {
                const event = getEventConfig(type);
                return <MomentChip key={type} layout={layout} emoji={event.emoji} label={write(event.label)} count={count} />;
              })}
            </MomentChips>
          )}
        </CardPanel>
        <CardPanel layout={layout} style={wide ? { flex: 1 } : undefined}>
          {SAMPLE_PLAYERS.slice(0, wide ? 3 : 4).map((player, i) => (
            <PlayerRow
              key={i}
              layout={layout}
              name={names[i]}
              leading={i < 3 ? <PodiumMedal layout={layout} place={(i + 1) as 1 | 2 | 3} /> : player.emoji}
              eloChange={player.eloChange}
              highlight={i === 0}
            />
          ))}
        </CardPanel>
        {layout.format === "story" && (
          <AwardBlock
            layout={layout}
            icon={AWARD_LABEL.champion.icon}
            title={write(AWARD_LABEL.champion.name)}
            winner={names[0]}
          />
        )}
      </CardFrame>
    );
  },
};
