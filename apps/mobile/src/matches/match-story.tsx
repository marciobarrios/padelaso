import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { RatingEvent } from "@padelaso/domain/elo";
import { getMatchRatingSummary } from "@padelaso/domain/elo-display";
import { matchStory } from "@padelaso/domain/match-story";
import type { Match, MatchEventType, MatchVote } from "@padelaso/domain/types";
import { useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";

/**
 * Match detail: the match told in a few sentences (MAR-557), as on the web.
 * Nothing for a live match or one without a score.
 */
export function MatchStory({
  match,
  events,
  votes,
  ratingEvents,
  players,
}: {
  match: Match;
  /** As the events list shows them: newest first. */
  events: readonly { playerId: string; type: string }[];
  votes: readonly MatchVote[];
  /** The group's rating history; null while it's read. */
  ratingEvents: readonly RatingEvent[] | null;
  players: ReadonlyMap<string, PlayerSummary>;
}) {
  const t = useTranslations("matches.story");
  const common = useTranslations("common");
  const m = useMessage();
  const ui = useUIStyles();
  const styles = useStyles();
  const story = matchStory({
    match,
    // The list has no times, only its order: that's all the story reads from them.
    events: events.map(({ playerId, type }, index) => ({
      playerId,
      type: type as MatchEventType,
      createdAt: new Date(events.length - index),
    })),
    votes: votes.filter((vote) => vote.matchId === match.id),
    rating: getMatchRatingSummary(ratingEvents ?? [], match.id),
    players,
    deletedLabel: common("deletedPlayer"),
  });
  if (story.length === 0) return null;
  return (
    <View style={styles.section}>
      <WholeWords accessibilityRole="header" label={t("title")} style={styles.heading} />
      <View style={ui.card}>
        <Text style={styles.text}>{story.map(m).join(" ")}</Text>
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    section: { gap: theme.space.sm },
    heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24 },
    text: { color: colors.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 23 },
  }),
);
