// The season podium as an image (MAR-479): the top three with their medals and
// season points, from the same data and domain functions as the podium on the
// Temporada tab and the season recap, so the two always match. A closed season
// shows its latest snapshot and crowns the champion; an active or closing one
// is a «Podio provisional» with no «Campeón».

import { z } from "zod";
import { message, type Message } from "@padelaso/domain/message";
import type { SeasonAward } from "@padelaso/domain/season-awards";
import { seasonResult, type GroupSeason, type GroupSeasons } from "@padelaso/domain/season-lifecycle";
import { seasonName, seasonShortName } from "@padelaso/domain/season-copy";
import {
  championLine,
  joinNamesSorted,
  parseSeasonParam,
  seasonAwardNotes,
  seasonPodium,
  vacantPlaceNote,
} from "@padelaso/domain/season-recap";
import { seasonKeyOf, type SeasonStandingsTable } from "@padelaso/domain/seasons";
import {
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  listGroupPlayers,
  type SeasonSnapshot,
  type StoredSeasonAward,
} from "@padelaso/data/queries";
import type { CardFormat } from "@padelaso/data/cards";
import type { CardContext, CardDefinition } from "./card-route";
import { CardFrame, CardPanel, PodiumMedal, oneLine } from "./components";
import { CARD_COLORS, CARD_FONT } from "./theme";

type NameOf = (playerId: string) => string;

/** The most names one podium place shows in each size: the rest go as «+N». */
const MAX_NAMES: Record<CardFormat, number> = { story: 4, square: 3, og: 2 };

/** What the podium card draws: one season's podium as the screens compute it. */
export interface SeasonPodiumData {
  season: GroupSeason;
  /** The season's standings: the latest snapshot's once it is closed, the live table before. */
  standings: ReturnType<typeof seasonResult>["standings"];
  /** The latest snapshot's awards once closed, the live ones before. */
  awards: readonly SeasonAward[];
  /** Retroactive and «Corregido el …» notes, as under the screen's podium. */
  notes: Message[];
}

/**
 * The podium of season `key` («2026-Q4»), picked the way the Temporada tab
 * picks it. Null when the group has seasons disabled, the season doesn't
 * exist, a closed season has no snapshot yet (the screen says it isn't ready),
 * or nobody has played it: the card isn't offered then.
 */
export function seasonPodiumData(
  key: string,
  seasons: GroupSeasons,
  tables: readonly SeasonStandingsTable[],
  liveAwards: readonly { season: string; awards: StoredSeasonAward[] }[],
  snapshots: readonly SeasonSnapshot[],
  locale: string,
): SeasonPodiumData | null {
  if (!seasons.seasonsEnabled) return null;
  const season = seasons.seasons.find((s) => seasonKeyOf(s) === key);
  if (!season) return null;
  const { standings, final, versions } = seasonResult(season, tables, snapshots);
  if (season.status === "closed" && !final) return null;
  if (standings.length === 0) return null;
  const awards = final ? final.awards : (liveAwards.find((a) => a.season === key)?.awards ?? []);
  const { podiumNotes } = seasonAwardNotes(versions, Boolean(final), season.timezone, locale);
  return { season, standings, awards, notes: podiumNotes };
}

/** The card itself, for any size. `nameOf` names deleted players as the app does. */
export function SeasonPodiumImage({
  context: { group, layout, locale, t, write },
  data: { season, standings, awards, notes },
  nameOf,
}: {
  context: Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;
  data: SeasonPodiumData;
  nameOf: NameOf;
}) {
  const final = season.status === "closed";
  const champions = awards.filter((award) => award.award === "champion").map((award) => award.playerId);
  const places = seasonPodium(standings, awards, nameOf, locale);
  const short = seasonShortName(season);
  const title = final ? write(message("awards.podiumCard.title", { season: short })) : t("awards.podium.provisional");
  const crowned = final && champions.length > 0;
  const line = crowned
      ? write(
          message(champions.length === 1 ? "awards.podiumCard.champion" : "awards.podiumCard.champions", {
            names: joinNamesSorted(champions, nameOf, locale),
            season: short,
          }),
        )
      : write(championLine(champions, season.status, nameOf, locale));
  const wide = layout.direction === "row";
  // The wide link preview drops only the vacancy explanation; correction notes always show.
  const footnotes = [
    ...(!wide && places.some((place) => place.points === null) ? [write(vacantPlaceNote(final))] : []),
    ...notes.map(write),
  ];
  const { text, gap } = layout;
  const bold = { fontFamily: CARD_FONT, fontWeight: 700 } as const;

  return (
    <CardFrame layout={layout} group={group} subtitle={write(seasonName(season))}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: wide ? "flex-start" : "center",
          gap: gap * 0.4,
          ...(wide ? { flex: 1, minWidth: 0 } : {}),
        }}
      >
        {crowned && <div style={{ display: "flex", fontSize: text.hero }}>🏆</div>}
        <div style={{ ...bold, fontSize: text.hero * 0.6, lineHeight: 1.1, textAlign: wide ? "left" : "center" }}>{title}</div>
        <div
          style={{
            // Two lines at most, cut with «…»: a big tie for first can't push the podium off the card.
            display: "block",
            lineClamp: 2,
            maxWidth: "100%",
            fontSize: final ? text.body : text.small,
            color: crowned ? CARD_COLORS.primary : CARD_COLORS.muted,
            ...(final ? bold : {}),
            textAlign: wide ? "left" : "center",
            lineHeight: 1.25,
          }}
        >
          {line}
        </div>
      </div>
      <CardPanel layout={layout} style={wide ? { flex: 1 } : undefined}>
        {places.map((place) => {
          const vacant = place.points === null;
          // A shared place lists each holder on their own line, so a tie never cuts a name off the card;
          // past MAX_NAMES holders the last line counts the rest («+3»), so the card keeps its notes.
          const max = MAX_NAMES[layout.format];
          const holders = place.playerIds.map(nameOf);
          const names = vacant
            ? [final ? t("awards.vacantPlace.final") : t("awards.vacantPlace.provisional")]
            : holders.length > max
              ? [...holders.slice(0, max - 1), `+${holders.length - max + 1}`]
              : holders;
          return (
            <div key={place.rank} style={{ display: "flex", alignItems: "center", gap: gap * 0.5, minWidth: 0 }}>
              <div style={{ display: "flex", width: layout.icon, justifyContent: "center", flexShrink: 0 }}>
                <PodiumMedal layout={layout} place={place.rank as 1 | 2 | 3} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
                {names.map((name, i) => (
                  <div
                    key={i}
                    style={{
                      ...oneLine,
                      ...(vacant ? {} : bold),
                      fontSize: text.body,
                      color: vacant ? CARD_COLORS.muted : place.rank === 1 ? CARD_COLORS.primary : CARD_COLORS.text,
                    }}
                  >
                    {name}
                  </div>
                ))}
              </div>
              {!vacant && (
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexShrink: 0 }}>
                  <span style={{ ...bold, fontSize: text.body }}>{String(place.points)}</span>
                  <span style={{ fontSize: text.small, color: CARD_COLORS.muted }}>{t("seasons.pointsUnit")}</span>
                </div>
              )}
            </div>
          );
        })}
        {footnotes.map((note) => (
            <div key={note} style={{ display: "flex", fontSize: text.small * 0.8, color: CARD_COLORS.muted, lineHeight: 1.3 }}>
            {note}
          </div>
        ))}
      </CardPanel>
    </CardFrame>
  );
}

/** `GET /api/cards/season-podium?group=…&format=…&season=2026-Q4`. */
export const seasonPodiumCard: CardDefinition<{ season: string }> = {
  name: "season-podium",
  params: z.object({
    season: z.string().refine((value) => parseSeasonParam(value) !== null),
  }),
  async render(context, { season: key }) {
    const { client, group, locale, t } = context;
    // Reading the seasons first closes any season that just ended, as the screen does.
    const seasons = await getGroupSeasons(client, group.id);
    if (!seasons.seasonsEnabled) return null;
    const closed = seasons.seasons.find((s) => seasonKeyOf(s) === key)?.status === "closed";
    const [tables, awards, snapshots, players] = await Promise.all([
      closed ? [] : getGroupSeasonStandings(client, group.id),
      closed ? [] : getGroupSeasonAwards(client, group.id),
      closed ? getGroupSeasonSnapshots(client, group.id) : [],
      listGroupPlayers(client, group.id),
    ]);
    const data = seasonPodiumData(key, seasons, tables, awards, snapshots, locale);
    if (!data) return null;
    const names = new Map(players.map((player) => [player.id, player.name]));
    const nameOf = (id: string) => names.get(id) ?? t("common.deletedPlayer");
    return <SeasonPodiumImage context={context} data={data} nameOf={nameOf} />;
  },
};
