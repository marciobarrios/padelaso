// The season recap card (MAR-480): a closed season's «ceremonia de cierre»
// as an image. It shows what the season tab's recap shows, from the same
// finalized snapshot: champion, podium, «52 partidos · 9 jugadores», every
// trophy (vacant ones as «Desierto»), the correction and retroactive notes,
// and the quarter's most repeated momentazo. Only closed seasons with a
// snapshot have one: a season in play has no final result to share yet, as
// «Compartir resumen» is only offered once the season closes.

import type { CSSProperties } from "react";
import { z } from "zod";
import {
  getGroupSeasonSnapshots,
  getGroupSeasons,
  listAllGroupMatches,
  listGroupMatchEvents,
  listGroupPlayers,
  type SeasonSnapshot,
} from "@padelaso/data/queries";
import { getEventConfig } from "@padelaso/domain/events";
import type { Message } from "@padelaso/domain/message";
import { correctedLabel, seasonShortName } from "@padelaso/domain/season-copy";
import { seasonResult, type GroupSeason } from "@padelaso/domain/season-lifecycle";
import {
  AWARD_LABEL,
  awardEvidenceText,
  awardGroups,
  championLine,
  joinNamesSorted,
  parseSeasonParam,
  seasonAwardNotes,
  seasonPodium,
  seasonRecapLine,
  vacantAwardText,
  vacantPlaceNote,
} from "@padelaso/domain/season-recap";
import { getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import type { MatchEventType } from "@padelaso/domain/types";
import type { CardContext, CardDefinition } from "./card-route";
import { CardFrame, CardPanel, MomentChip, oneLine, PodiumMedal } from "./components";
import { CARD_COLORS, CARD_FONT, type CardLayout } from "./theme";

/** The trophies a 1:1 card has room for, besides the champion and the podium. */
const SQUARE_AWARDS = 4;

/** What the card draws: a closed season, its snapshot versions (oldest first) and the quarter's facts. */
export interface SeasonRecapData {
  season: GroupSeason;
  /** The season's snapshot versions, oldest first; the last one is its result. */
  versions: readonly SeasonSnapshot[];
  /** Player names by id; a deleted player is missing. */
  names: ReadonlyMap<string, string>;
  /** The quarter's counted matches, as in the recap line. */
  matches: number;
  /** The quarter's most repeated momentazo, when it has any. */
  topMoment: { type: MatchEventType; count: number } | null;
}

export const seasonRecapCard: CardDefinition<{ season: string }> = {
  name: "season-recap",
  params: z.object({ season: z.string().refine((value) => parseSeasonParam(value) !== null) }),
  async render(context, { season }) {
    const data = await loadSeasonRecap(context, season);
    return data ? <SeasonRecapCard context={context} data={data} /> : null;
  },
};

/** The season's recap as the season tab reads it; null while it isn't closed and finalized. */
async function loadSeasonRecap({ client, group }: CardContext, key: string): Promise<SeasonRecapData | null> {
  // Reading the seasons closes any that is due, so the snapshots are read after it.
  const seasons = await getGroupSeasons(client, group.id);
  const season = seasons.seasons.find((candidate) => seasonKeyOf(candidate) === key);
  if (!seasons.seasonsEnabled || season?.status !== "closed") return null;
  const [snapshots, players, matches, events] = await Promise.all([
    getGroupSeasonSnapshots(client, group.id),
    listGroupPlayers(client, group.id),
    listAllGroupMatches(client, group.id),
    listGroupMatchEvents(client, group.id),
  ]);
  const { final, versions } = seasonResult(season, [], snapshots);
  if (!final) return null;
  const seasonMatches = getSeasonMatches(matches, { timeZone: season.timezone, season: key });
  return {
    season,
    versions,
    names: new Map(players.map((player) => [player.id, player.name])),
    matches: seasonMatches.length,
    topMoment: topMoment(events, new Set(seasonMatches.map((match) => match.id))),
  };
}

/** The most repeated momentazo in these matches; ties go to the one recorded first. */
export function topMoment(
  events: readonly { matchId: string; type: MatchEventType }[],
  matchIds: ReadonlySet<string>,
): SeasonRecapData["topMoment"] {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) {
    if (matchIds.has(event.matchId)) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  }
  let top: SeasonRecapData["topMoment"] = null;
  for (const [type, count] of counts) if (!top || count > top.count) top = { type, count };
  return top;
}

const bold: CSSProperties = { fontFamily: CARD_FONT, fontWeight: 700 };

export function SeasonRecapCard({
  context: { group, layout, locale, t, write },
  data: { season, versions, names, matches, topMoment: moment },
}: {
  context: Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;
  data: SeasonRecapData;
}) {
  const final = versions[versions.length - 1];
  const nameOf = (id: string) => names.get(id) ?? t("common.deletedPlayer");
  const awards = final.awards;
  const champions = awards.filter((award) => award.award === "champion").map((award) => award.playerId);
  const places = seasonPodium(final.standings.standings, awards, nameOf, locale);
  const { podiumNotes, correctedNotes } = seasonAwardNotes(versions, true, season.timezone, locale);
  // The season's «Corregida el …» (as under its dates on screen), then the podium's notes, each once.
  const notes = [...new Set([correctedLabel(season, locale), ...podiumNotes].filter((note): note is Message => note !== null).map(write))];
  const subtitle = `${write(seasonShortName(season))} · ${write(seasonRecapLine(matches, final.standings.standings.length))}`;
  const { format, gap, text } = layout;

  const champion = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: gap * 0.5, minWidth: 0, maxWidth: "100%" }}>
      {champions.length > 0 && <span style={{ fontSize: text.title * 1.2, flexShrink: 0 }}>🏆</span>}
      {/* Long names are cut on the tall cards (the podium lists them in full); the wide one has room to wrap. */}
      <div style={{ ...(format === "og" ? { display: "flex", minWidth: 0 } : oneLine), ...bold, fontSize: text.title, color: CARD_COLORS.primary }}>
        {write(championLine(champions, season.status, nameOf, locale))}
      </div>
    </div>
  );

  const podium = (
    <CardPanel layout={layout} style={{ gap: gap * 0.4, ...(layout.direction === "row" ? { flex: 1 } : {}) }}>
      {places.map((place) => (
        <div key={place.rank} style={{ display: "flex", alignItems: "center", gap: gap * 0.5, minWidth: 0 }}>
          <div style={{ display: "flex", width: layout.icon, justifyContent: "center", flexShrink: 0 }}>
            {place.rank <= 3 && <PodiumMedal layout={layout} place={place.rank as 1 | 2 | 3} size={layout.icon * 0.8} />}
          </div>
          <div
            style={{
              // Shared places wrap rather than lose a name.
              display: "flex",
              ...(place.points === null ? {} : bold),
              flex: 1,
              minWidth: 0,
              fontSize: text.body,
              color: place.points === null ? CARD_COLORS.muted : place.rank === 1 ? CARD_COLORS.primary : CARD_COLORS.text,
            }}
          >
            {place.points === null ? t("awards.vacantPlace.final") : write(joinNamesSorted(place.playerIds, nameOf, locale))}
          </div>
          {place.points !== null && (
            <div style={{ display: "flex", flexShrink: 0, fontSize: text.small, color: CARD_COLORS.muted }}>
              {`${place.points} ${t("seasons.pointsUnit")}`}
            </div>
          )}
        </div>
      ))}
      {places.some((place) => place.points === null) && <Footnote layout={layout}>{write(vacantPlaceNote(true))}</Footnote>}
      {notes.length > 0 && <Footnote layout={layout}>{notes.join(" · ")}</Footnote>}
    </CardPanel>
  );

  if (format === "og") {
    return (
      <CardFrame layout={layout} group={group} subtitle={subtitle}>
        <div style={{ display: "flex", flex: 1, minWidth: 0, justifyContent: "center" }}>{champion}</div>
        {podium}
      </CardFrame>
    );
  }

  // Champion and podium are on the podium; every other trophy follows, vacant ones too.
  const groups = awardGroups(awards, nameOf, locale).filter((g) => g.award !== "champion" && g.award !== "podium");
  const shown = format === "square" ? groups.filter((g) => g.holders.length > 0).slice(0, SQUARE_AWARDS) : groups;

  return (
    <CardFrame layout={layout} group={group} subtitle={subtitle}>
      {champion}
      {podium}
      {shown.length > 0 && (
        <CardPanel layout={layout} style={{ gap: gap * 0.3 }}>
          {shown.map(({ award, holders }) => {
            const label = AWARD_LABEL[award];
            // «Corregido el …» beside a trophy a correction changed, as on screen.
            const corrected = correctedNotes.get(award);
            const title = corrected ? `${write(label.name)} · ${write(corrected)}` : write(label.name);
            if (holders.length === 0)
              return <AwardLine key={award} layout={layout} icon={label.icon} title={title} detail={write(vacantAwardText(award, true))} vacant />;
            // Tied players read as one list; pairs (Pareja de oro) stay apart, so nobody seems paired with the wrong partner.
            const who = holders.every((h) => h.playerIds.length === 1)
              ? write(joinNamesSorted([...new Set(holders.flatMap((h) => h.playerIds))], nameOf, locale))
              : holders.map((h) => write(joinNamesSorted(h.playerIds, nameOf, locale))).join(" · "); // awardGroups dedupes pairs by id.
            // One reason when every holder has the same one (a tie); otherwise just the names.
            const reasons = [...new Set(holders.map((h) => write(awardEvidenceText(h.award, nameOf, locale))))];
            return (
              <AwardLine
                key={award}
                layout={layout}
                icon={label.icon}
                title={title}
                detail={reasons.length === 1 ? `${who} · ${reasons[0]}` : who}
              />
            );
          })}
        </CardPanel>
      )}
      {format === "story" && moment && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: gap * 0.4 }}>
          <Footnote layout={layout}>{t("awards.recapCard.topMoment")}</Footnote>
          <MomentChip
            layout={layout}
            emoji={getEventConfig(moment.type).emoji}
            label={write(getEventConfig(moment.type).label)}
            count={moment.count}
          />
        </div>
      )}
    </CardFrame>
  );
}

/** A trophy in one or two lines: icon, name, and who won it and why (or why nobody did). */
function AwardLine({
  layout,
  icon,
  title,
  detail,
  vacant = false,
}: {
  layout: CardLayout;
  icon: string;
  title: string;
  detail: string;
  vacant?: boolean;
}) {
  const { text } = layout;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: layout.gap * 0.5, minWidth: 0 }}>
      <div style={{ display: "flex", width: layout.icon, justifyContent: "center", flexShrink: 0, fontSize: layout.icon * 0.7 }}>
        {icon}
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ ...oneLine, fontSize: text.small * 0.75, color: CARD_COLORS.muted }}>{title}</div>
        <div style={{ ...oneLine, ...(vacant ? {} : bold), fontSize: vacant ? text.small * 0.85 : text.body * 0.72, color: vacant ? CARD_COLORS.muted : CARD_COLORS.text }}>
          {detail}
        </div>
      </div>
    </div>
  );
}

/** A note under a block; long ones wrap. */
function Footnote({ layout, children }: { layout: CardLayout; children: string }) {
  return <div style={{ display: "flex", fontSize: layout.text.small * 0.85, color: CARD_COLORS.muted }}>{children}</div>;
}
