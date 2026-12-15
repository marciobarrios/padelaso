import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { PlayerSummary } from "@padelaso/data/queries";
import type { RatingEvent } from "@padelaso/domain/elo";
import {
  eloChangeLabel,
  formatEloChange,
  getMatchRatingSummary,
  matchRatingTitle,
  matchRatingView,
} from "@padelaso/domain/elo-display";
import { correctedOnLabel } from "@padelaso/domain/season-copy";
import type { Match } from "@padelaso/domain/types";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { EloHelp } from "./elo";

/**
 * Match detail: season points and «Variación de Elo» per player, why the
 * ratings moved and what was expected (plans/seasons-elo-ux.md §4.12), as the
 * web's match card.
 */
export function MatchRatingCard({
  match,
  events,
  players,
  seasonsEnabled,
  timeZone,
}: {
  match: Pick<Match, "id" | "team1" | "team2" | "resultsCorrectedAt">;
  /** The group's rating history. */
  events: readonly RatingEvent[];
  players: Map<string, PlayerSummary>;
  seasonsEnabled: boolean;
  /** The group's timezone, for the correction date. */
  timeZone: string;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.elo");
  const common = useTranslations("common");
  const elo = useTranslations("elo");
  const m = useMessage();
  const locale = useLocale();
  const summary = useMemo(() => getMatchRatingSummary(events, match.id), [events, match.id]);
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? common("deletedPlayer");
  const view = summary ? matchRatingView(summary, match, nameOf, seasonsEnabled) : null;

  return (
    <View style={styles.section}>
      <View>
        {/* Sentence case: the copy says «Elo», never «ELO». */}
        <Text accessibilityRole="header" style={styles.heading}>
          {m(matchRatingTitle(seasonsEnabled))}
        </Text>
        {/* After the teams, score or date were edited (MAR-269), as the web's card: the numbers below changed. */}
        {match.resultsCorrectedAt && (
          <Text style={[styles.small, styles.muted]}>
            {m(correctedOnLabel(match.resultsCorrectedAt, timeZone, locale))}
          </Text>
        )}
      </View>
      {!view ? (
        <View style={ui.card}>
          <Text style={[styles.body, styles.muted]}>{elo("notCounted")}</Text>
        </View>
      ) : (
        <>
          <View style={[ui.card, styles.card]}>
          <View style={styles.rows}>
            {/* Column captions, as the web's table header; hidden from screen readers, whose row labels say it all. */}
            <View style={styles.header} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={[styles.small, styles.muted]}>{t("columnPlayer")}</Text>
              <Text style={[styles.small, styles.muted]}>{t("columnChange")}</Text>
            </View>
            {view.changes.map((change) => {
              const name = nameOf(change.playerId);
              const spoken = [
                change.provisional ? t("spokenCalibrating", { name }) : name,
                seasonsEnabled ? t("spokenSeasonPoints", { count: change.points }) : null,
                t("spokenMove", { before: change.before, after: change.after }),
                m(eloChangeLabel(change.change)),
              ]
                .filter(Boolean)
                .join(". ");
              return (
                <View key={change.playerId} accessible accessibilityLabel={spoken} style={styles.row}>
                  <Text style={styles.emoji}>{players.get(change.playerId)?.emoji ?? "👤"}</Text>
                  <View style={styles.middle}>
                    <Text style={styles.name}>
                      {name}
                      {change.provisional && <Text style={[styles.small, styles.muted]}> · {t("calibrating")}</Text>}
                    </Text>
                    <Text style={[styles.small, styles.muted, styles.tabular]}>
                      {seasonsEnabled ? `${t("pointsGained", { count: change.points })} · ` : ""}
                      {/* Non-breaking spaces in the message: the rating move wraps as one piece. */}
                      {t("move", { before: change.before, after: change.after })}
                    </Text>
                  </View>
                  <Text
                    style={[styles.change, styles.tabular, change.change > 0 ? styles.up : change.change < 0 ? styles.down : styles.flat]}
                  >
                    {formatEloChange(change.change)}
                  </Text>
                </View>
              );
            })}
          </View>

          {view.explanation.kind === "provisional" ? (
            // No reliable forecast while someone calibrates: the larger moves are explained instead.
            <View style={styles.notes}>
              <Text style={[styles.small, styles.muted]}>{m(view.explanation.intro)}</Text>
              {view.explanation.notes.map((note) => (
                <Text key={note.playerId} style={[styles.small, styles.muted]}>
                  {m(note.text)}
                </Text>
              ))}
            </View>
          ) : (
            <View style={styles.notes}>
              {view.explanation.teams.map((team) => (
                <Text key={team.team} style={[styles.small, styles.muted]}>
                  <Text style={styles.strong}>{m(team.name)}:</Text> {m(team.reason)}
                </Text>
              ))}
              <Text style={[styles.small, styles.muted]}>{m(view.explanation.expected)}</Text>
            </View>
          )}

          </View>
          <View style={styles.footer}>
            <Text style={[styles.small, styles.muted]}>ⓘ</Text>
            <Text style={[styles.small, styles.muted, styles.footerText]}>{m(view.footer)}</Text>
          </View>
        </>
      )}
      <EloHelp seasonsEnabled={seasonsEnabled} />
    </View>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  section: { gap: theme.space.md - 4 },
  card: { gap: theme.space.md - 4 },
  rows: { gap: theme.space.xs },
  header: { flexDirection: "row", justifyContent: "space-between", gap: theme.space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    minHeight: 44,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: theme.space.xs,
  },
  emoji: { fontSize: 20 },
  middle: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontFamily: theme.font.body, fontSize: 16 },
  // Cape's pills: mint up, pink down, dark ink on both in light and dark.
  change: {
    minWidth: 44, overflow: "hidden", borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2,
    textAlign: "center", color: colors.ink, fontFamily: theme.font.mono, fontSize: 13,
  },
  notes: { gap: theme.space.xs, borderTopColor: colors.border, borderTopWidth: 2, paddingTop: theme.space.sm },
  footer: {
    flexDirection: "row", gap: theme.space.sm, padding: 12, borderRadius: 14,
    borderWidth: 2.5, borderStyle: "dashed", borderColor: colors.muted, backgroundColor: colors.surface,
  },
  footerText: { flex: 1 },
  body: { color: colors.text, fontFamily: theme.font.body, fontSize: 16, lineHeight: 22 },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  strong: { color: colors.text },
  muted: { color: colors.muted },
  heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28 },
  tabular: { fontVariant: ["tabular-nums"] },
  up: { backgroundColor: "#c9f5e2" },
  down: { backgroundColor: "#ffd0e6" },
  flat: { backgroundColor: colors.tint, color: colors.muted },
}));
