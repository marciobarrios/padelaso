// The match card (MAR-477): the result, the pairs, the match's highlights, the
// MVP and each player's Elo change, as the match detail shows them. Built on the
// shared base in this folder (README.md).

import type { CSSProperties } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { TIME_ZONE } from "@padelaso/i18n";
import { getMatchRatingSummary, type MatchRatingSummary } from "@padelaso/domain/elo-display";
import { getEventConfig, matchHighlights, voteWinners, type MatchHighlight } from "@padelaso/domain/events";
import { matchStory } from "@padelaso/domain/match-story";
import { getMatchTeamSlots, getSetWins } from "@padelaso/domain/matches";
import { yearIfEarlier } from "@padelaso/domain/seasons";
import { getMatchCombos, pickRivalryMoments, rivalryLine, rivalryMomentForMatch, RIVALRY_MOMENT_EMOJI, type RivalryMoment } from "@padelaso/domain/stats";
import type { Match, MatchEvent, MatchVote, PlayerId } from "@padelaso/domain/types";
import { mapMatch, mapMatchEvent, mapMatchVote } from "@padelaso/data/mappers";
import { getGroupElo, getMemberGroupSettings, listAllGroupMatches, listGroupPlayers, type PlayerSummary } from "@padelaso/data/queries";
import { matchDay, shortMatchDay } from "@/i18n/config";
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
  rating: MatchRatingSummary | null;
  seasonsEnabled: boolean;
  /** The rivalry line's moment (MAR-485): the one the match detail shows first to the caller. */
  rivalry: RivalryMoment | null;
}

/**
 * The match with its events, votes, players and rating changes, or null when
 * it isn't one of the group's finished matches. Reads the same rows as the
 * match detail, so a corrected match shows its corrected result.
 */
export async function loadMatchCard(
  client: SupabaseClient,
  userId: string,
  groupId: string,
  matchId: string,
): Promise<MatchCardData | null> {
  const [settings, matchRow, events, votes, players, elo, matches] = await Promise.all([
    getMemberGroupSettings(client, groupId),
    client.from("matches").select("*").eq("id", matchId).eq("group_id", groupId).maybeSingle(),
    client.from("match_events").select("*").eq("match_id", matchId),
    client.from("match_votes").select("*").eq("match_id", matchId),
    listGroupPlayers(client, groupId),
    getGroupElo(client, groupId),
    listAllGroupMatches(client, groupId),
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
    rating: getMatchRatingSummary(elo.events, match.id),
    seasonsEnabled: settings.seasonsEnabled,
    rivalry:
      pickRivalryMoments(
        rivalryMomentForMatch(match, matches, players),
        players.find((player) => player.userId === userId)?.id ?? null,
        1,
      )[0] ?? null,
  };
}

/** Seven lines: what fits in 9:16 in place of the MVP, the combos or rivalry, and the highlights. */
const MAX_STORY_LENGTH = 300;

/** Up to `lines` lines, cut with «…» after them. */
const clampLines = (lines: number): CSSProperties => ({ display: "block", lineClamp: lines, maxWidth: "100%", wordBreak: "break-word" });

// For a deleted player, who has no emoji of their own.
const DELETED_PLAYER_EMOJI = "👤";

/** The card's drawing, from data already read. Separate from the loading so fixtures can draw it. */
export function MatchCardView({
  data,
  context: { group, layout: roomy, locale, t, write },
}: {
  data: MatchCardData;
  context: Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;
}) {
  const { match, events, votes, rating: summary, seasonsEnabled, rivalry } = data;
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

  // The long day with a year doesn't fit the story's one line in Spanish, so an earlier year's day is short.
  const year = yearIfEarlier(match.date, TIME_ZONE);
  const day = new Intl.DateTimeFormat(locale, { ...(year.year ? shortMatchDay : matchDay), ...year, timeZone: TIME_ZONE }).format(new Date(match.date));
  const subtitle = match.courtNumber ? `${day} · ${t("matches.card.court", { number: match.courtNumber })}` : day;

  const mvps = new Set(voteWinners(votes, "mvp"));
  const roster = [...match.team1, ...match.team2];
  // First names where space is short (beside the sets, the MVP line); the rows below give full names.
  const firstName = (player: { name: string } | null | undefined) =>
    player ? player.name.trim().split(/\s+/)[0] : DELETED_PLAYER_EMOJI;
  const mvpNames = roster.filter((id) => mvps.has(id)).map((id) => firstName(playerMap.get(id)));
  const pairLabel = (slots: typeof team1, full: boolean) =>
    slots.map(({ player }) => (full && player ? player.name : firstName(player))).join(" · ");
  // Two pairs with the same first names: full names, which are unique in a group.
  const sameFirstNames = pairLabel(team1, false) === pairLabel(team2, false);
  const ratingOf = new Map((summary?.changes ?? []).map((rating) => [rating.playerId, rating]));
  // The link preview (1.91:1) puts the score and the players side by side and leaves out the rest.
  const wide = roomy.direction === "row";
  const panel = wide ? { flex: 1 } : undefined;
  const story = roomy.format === "story" ? storyText() : null;
  const highlights = wide || story ? [] : matchHighlights(events);
  // «Combos: 🔫 Francotirador (Ana)»: the match's most fun line, under the MVP, in place of the rivalry.
  const combos = wide || story
    ? []
    : getMatchCombos(events).map(({ award, playerId }) => `${award.emoji} ${write(award.title)} (${firstName(playerMap.get(playerId))})`);
  const showMvp = !wide && !story && mvpNames.length > 0;
  const showRivalry = !wide && !story && combos.length === 0 && rivalry !== null;
  // The usual spacing doesn't fit both the combos or rivalry and the highlights once there's an MVP or
  // the names are long: the card would be cut at the top and bottom (MAR-791).
  const crowded = (combos.length > 0 || showRivalry) && highlights.length > 0;
  const layout = crowded ? { ...roomy, gap: roomy.gap * 0.7 } : roomy;
  const square = layout.format === "square";
  const mvpWraps = !crowded && !(square && (showRivalry || highlights.length > 0));

  return (
    <CardFrame layout={roomy} blockGap={layout.gap} group={group} subtitle={subtitle}>
      <CardPanel layout={layout} style={panel}>
        <SetScore
          layout={layout}
          sets={match.sets}
          teams={[pairLabel(team1, sameFirstNames), pairLabel(team2, sameFirstNames)]}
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
        {showMvp && (
          // On a tie everyone tied is MVP, so it takes a second line when there's room for one.
          <div style={{ ...(mvpWraps ? clampLines(2) : oneLine), fontSize: layout.text.body }}>
            {`🏆 ${t("events.votes.mvp")} · ${mvpNames.join(", ")}`}
          </div>
        )}
        {combos.length > 0 ? (
          // Takes the rivalry line's place: the card has room for one of them. 1:1 keeps it to one
          // line, cut with «…»; the story gives it three.
          <div
            style={{
              ...(square ? oneLine : clampLines(3)),
              fontSize: layout.text.body,
              fontWeight: 700,
            }}
          >
            {t("matches.combos.cardLine", { combos: combos.join(" · ") })}
          </div>
        ) : (
          showRivalry && (
            // About both players, never «you»: the image is for the group chat. The story gives it
            // three lines; 1:1 has no room for a second, so it's cut with «…» to keep the highlights.
            <div style={{ ...(square ? oneLine : clampLines(3)), fontSize: layout.text.body }}>
              {`${RIVALRY_MOMENT_EMOJI[rivalry.code]} ${write(rivalryLine(rivalry, null, name))}`}
            </div>
          )
        )}
      </CardPanel>

      <CardPanel layout={layout} style={panel}>
        {roster.map((id, i) => {
          const rating = ratingOf.get(id);
          const detail = [
            rating && seasonsEnabled ? t("matches.shareCard.seasonPoints", { points: rating.points }) : null,
            rating?.provisional ? t("elo.changes.calibrating") : null,
          ].filter(Boolean);
          return (
            <div key={`${id}-${i}`} style={{ display: "flex", flexDirection: "column", gap: layout.gap * 0.6 }}>
              {/* A line between the pairs. */}
              {i === match.team1.length && <div style={{ display: "flex", height: 2, background: CARD_COLORS.border }} />}
              <PlayerRow
                layout={layout}
                leading={playerMap.get(id)?.emoji ?? DELETED_PLAYER_EMOJI}
                name={name(id)}
                detail={!wide && detail.length > 0 ? detail.join(" · ") : undefined}
                eloChange={rating?.change}
                highlight={mvps.has(id)}
              />
            </div>
          );
        })}
      </CardPanel>

      {story && (
        <CardPanel layout={layout}>
          <div style={{ display: "block", fontSize: layout.text.small * 0.9, lineHeight: 1.3 }}>{story}</div>
        </CardPanel>
      )}

      {highlights.length > 0 &&
        (square ? (
          // No room for a second line in 1:1: one row, each chip cut with «…» when the names are long.
          <div style={{ display: "flex", gap: layout.gap * 0.4, minWidth: 0 }}>
            {highlights.map((highlight) => (
              <div key={`${highlight.playerId}-${highlight.type}`} style={{ display: "flex", flexShrink: 1, minWidth: 0 }}>
                {chip(highlight)}
              </div>
            ))}
          </div>
        ) : (
          <MomentChips layout={layout}>{highlights.map(chip)}</MomentChips>
        ))}
    </CardFrame>
  );

  /** The match's story (MAR-557), or null when there's only the result to tell or it's too long for the space. */
  function storyText(): string | null {
    // First names, unless two of the match's players share one.
    const full = new Set(roster.map((id) => firstName(playerMap.get(id)))).size < roster.length;
    const shortNames = new Map(data.players.map((player) => [player.id, { ...player, name: full ? player.name : firstName(player) }]));
    const sentences = matchStory({ match, events, votes, rating: summary, players: shortNames, deletedLabel: t("common.deletedPlayer") });
    const text = sentences.map(write).join(" ");
    return sentences.length > 1 && text.length <= MAX_STORY_LENGTH ? text : null;
  }

  /** «🐍 Víbora · Lucía ×2»; just the event's name for a deleted player, as the match's event feed shows it. */
  function chip(highlight: MatchHighlight) {
    const event = getEventConfig(highlight.type);
    const label = write(event.label);
    const player = playerMap.get(highlight.playerId);
    return (
      <MomentChip
        key={`${highlight.playerId}-${highlight.type}`}
        layout={layout}
        emoji={event.emoji}
        label={player ? `${label} · ${player.name}` : label}
        count={highlight.count}
      />
    );
  }
}

export const matchCard: CardDefinition<{ match: string }> = {
  name: "match",
  params: z.object({ match: z.uuid() }),
  async render(context, { match }) {
    const data = await loadMatchCard(context.client, context.userId, context.group.id, match);
    return data ? <MatchCardView data={data} context={context} /> : null;
  },
};
