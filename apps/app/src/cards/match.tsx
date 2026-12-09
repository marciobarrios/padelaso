// The match card (MAR-477): the result, the pairs, the match's highlights, the
// MVP and each player's Elo change, as the match detail shows them. Built on the
// shared base in this folder (README.md).

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { TIME_ZONE } from "@padelaso/i18n";
import { getMatchRatingSummary, type MatchRatingChange } from "@padelaso/domain/elo-display";
import { getEventConfig, matchHighlights, voteWinners, type MatchHighlight } from "@padelaso/domain/events";
import { getMatchTeamLabel, getMatchTeamSlots, getSetWins } from "@padelaso/domain/matches";
import type { Match, MatchEvent, MatchVote, PlayerId } from "@padelaso/domain/types";
import { mapMatch, mapMatchEvent, mapMatchVote } from "@padelaso/data/mappers";
import { getGroupElo, getMemberGroupSettings, listGroupPlayers, type PlayerSummary } from "@padelaso/data/queries";
import { matchDay } from "@/i18n/config";
import type { CardContext, CardDefinition } from "./card-route";
import { CardFrame, CardPanel, MomentChip, MomentChips, PlayerRow, SetScore, oneLine } from "./components";
import { CARD_COLORS, CARD_FONT } from "./theme";

/** Everything the card shows, read as the caller. */
export interface MatchCardData {
  match: Match;
  events: MatchEvent[];
  votes: MatchVote[];
  /** The group's players; a match player missing here was deleted. */
  players: Pick<PlayerSummary, "id" | "name" | "emoji">[];
  /** Each player's rating change, or null when the match isn't rated (void, not projected yet). */
  ratings: MatchRatingChange[] | null;
  seasonsEnabled: boolean;
}

/**
 * The match with its events, votes, players and rating changes, or null when
 * it isn't one of the group's finished matches. Reads the same rows as the
 * match detail, so a corrected match shows its corrected result.
 */
export async function loadMatchCard(client: SupabaseClient, groupId: string, matchId: string): Promise<MatchCardData | null> {
  const [settings, matchRow, events, votes, players, elo] = await Promise.all([
    getMemberGroupSettings(client, groupId),
    client.from("matches").select("*").eq("id", matchId).eq("group_id", groupId).maybeSingle(),
    client.from("match_events").select("*").eq("match_id", matchId),
    client.from("match_votes").select("*").eq("match_id", matchId),
    listGroupPlayers(client, groupId),
    getGroupElo(client, groupId),
  ]);
  for (const result of [matchRow, events, votes]) if (result.error) throw result.error;
  if (!settings || !matchRow.data) return null;
  const match = mapMatch(matchRow.data);
  // Live scoring still open: the result isn't final yet.
  if (match.finishedAt === null) return null;
  return {
    match,
    events: (events.data ?? []).map(mapMatchEvent),
    votes: (votes.data ?? []).map(mapMatchVote),
    players,
    ratings: getMatchRatingSummary(elo.events, match.id)?.changes ?? null,
    seasonsEnabled: settings.seasonsEnabled,
  };
}

// For a deleted player, who has no emoji of their own.
const DELETED_PLAYER_EMOJI = "👤";

/** The card's drawing, from data already read. Separate from the loading so fixtures can draw it. */
export function MatchCardView({
  data,
  context: { group, layout, locale, t, write },
}: {
  data: MatchCardData;
  context: Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;
}) {
  const { match, events, votes, ratings, seasonsEnabled } = data;
  const playerMap = new Map(data.players.map((player) => [player.id, player]));
  const name = (id: PlayerId) => playerMap.get(id)?.name ?? t("common.deletedPlayer");
  const team1 = getMatchTeamSlots(match.team1, playerMap);
  const team2 = getMatchTeamSlots(match.team2, playerMap);

  const { team1Wins, team2Wins } = getSetWins(match.sets);
  const pairName = (slots: typeof team1) =>
    slots
      .map(({ player }) => player?.name ?? t("matches.detail.deletedPlayer"))
      .reduce((first, second) => t("matches.detail.pair", { first, second }));
  const outcome =
    team1Wins === team2Wins
      ? `🤝 ${t("matches.shareCard.draw")}`
      : `🏆 ${pairName(team1Wins > team2Wins ? team1 : team2)}`;

  const day = new Intl.DateTimeFormat(locale, { ...matchDay, timeZone: TIME_ZONE }).format(new Date(match.date));
  const subtitle = match.courtNumber ? `${day} · ${t("matches.card.court", { number: match.courtNumber })}` : day;

  const mvps = new Set(voteWinners(votes, "mvp"));
  const roster = [...match.team1, ...match.team2];
  const ratingOf = new Map((ratings ?? []).map((rating) => [rating.playerId, rating]));
  // The link preview (1.91:1) puts the score and the players side by side and leaves out the rest.
  const wide = layout.direction === "row";
  const panel = wide ? { flex: 1 } : undefined;
  const highlights = wide ? [] : matchHighlights(events);

  return (
    <CardFrame layout={layout} group={group} subtitle={subtitle}>
      <CardPanel layout={layout} style={panel}>
        <SetScore
          layout={layout}
          sets={match.sets}
          teams={[getMatchTeamLabel(team1, t("common.deletedPlayer")), getMatchTeamLabel(team2, t("common.deletedPlayer"))]}
        />
        <div
          style={{
            ...oneLine,
            fontFamily: CARD_FONT,
            fontWeight: 700,
            fontSize: layout.text.body,
            color: team1Wins === team2Wins ? CARD_COLORS.text : CARD_COLORS.primary,
          }}
        >
          {outcome}
        </div>
      </CardPanel>

      <CardPanel layout={layout} style={panel}>
        {roster.map((id, i) => {
          const rating = ratingOf.get(id);
          const detail = [
            mvps.has(id) ? `🏆 ${t("events.votes.mvp")}` : null,
            rating && seasonsEnabled ? t("matches.shareCard.seasonPoints", { points: rating.points }) : null,
            rating?.provisional ? t("elo.changes.calibrating") : null,
          ].filter(Boolean);
          return (
            <PlayerRow
              key={`${id}-${i}`}
              layout={layout}
              leading={playerMap.get(id)?.emoji ?? DELETED_PLAYER_EMOJI}
              name={name(id)}
              detail={!wide && detail.length > 0 ? detail.join(" · ") : undefined}
              eloChange={rating?.change}
              highlight={mvps.has(id)}
            />
          );
        })}
      </CardPanel>

      {highlights.length > 0 && (
        <MomentChips layout={layout}>
          {highlights.map((highlight) => (
            <MomentChip
              key={`${highlight.playerId}-${highlight.type}`}
              layout={layout}
              emoji={getEventConfig(highlight.type).emoji}
              label={highlightLabel(highlight)}
              count={highlight.count}
            />
          ))}
        </MomentChips>
      )}
    </CardFrame>
  );

  /** «Víbora · Lucía»; just the event's name for a deleted player, as the match's event feed shows it. */
  function highlightLabel(highlight: MatchHighlight) {
    const label = write(getEventConfig(highlight.type).label);
    const player = playerMap.get(highlight.playerId);
    return player ? `${label} · ${player.name}` : label;
  }
}

export const matchCard: CardDefinition<{ match: string }> = {
  name: "match",
  params: z.object({ match: z.uuid() }),
  async render(context, { match }) {
    const data = await loadMatchCard(context.client, context.group.id, match);
    return data ? <MatchCardView data={data} context={context} /> : null;
  },
};
