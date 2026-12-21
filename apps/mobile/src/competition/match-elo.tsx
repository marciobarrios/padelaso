import { useMemo } from "react";
import { Avatar } from "../components/avatar";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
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
import { useStyles as useUIStyles, WholeWords } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";
import { Icon } from "../components/icon";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { EloHelpButton } from "./elo";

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
  match: Pick<Match, "id" | "groupId" | "team1" | "team2" | "resultsCorrectedAt">;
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
  const changes = useTranslations("elo.changes");
  const colors = useColors();
  const m = useMessage();
  const locale = useLocale();
  // The columns only have room for their captions and numbers up to the default text size.
  const stacked = useWindowDimensions().fontScale > 1;
  const summary = useMemo(() => getMatchRatingSummary(events, match.id), [events, match.id]);
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? common("deletedPlayer");
  const view = summary ? matchRatingView(summary, match, nameOf, seasonsEnabled) : null;

  return (
    <View style={styles.section}>
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          {/* Sentence case: the copy says «Elo», never «ELO». */}
          <WholeWords accessibilityRole="header" label={m(matchRatingTitle(seasonsEnabled))} style={styles.heading} />
          {/* After the teams, score or date were edited (MAR-269), as the web's card: the numbers below changed. */}
          {match.resultsCorrectedAt && (
            <Text style={[styles.small, styles.muted]}>
              {m(correctedOnLabel(match.resultsCorrectedAt, timeZone, locale))}
            </Text>
          )}
        </View>
        <EloHelpButton seasonsEnabled={seasonsEnabled} />
      </View>
      {!view ? (
        <View style={ui.card}>
          <Text style={[styles.body, styles.muted]}>{elo("notCounted")}</Text>
        </View>
      ) : (
        <>
          <View style={[ui.card, styles.card]}>
            {/* Column captions, as the web's table header; hidden from screen readers, whose row labels say it all. */}
            {!stacked && (
              <View style={[styles.row, styles.captions]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Text style={[styles.caption, styles.playerCell]}>{changes("player").toUpperCase()}</Text>
                {seasonsEnabled && <Text style={[styles.caption, styles.cell, styles.pointsCell]}>{changes("points").toUpperCase()}</Text>}
                <Text style={[styles.caption, styles.cell, styles.moveCell]}>{changes("rating").toUpperCase()}</Text>
                <Text numberOfLines={1} style={[styles.caption, styles.cell, styles.lastCell]}>{changes("change").toUpperCase()}</Text>
              </View>
            )}
            {view.changes.map((change, index) => {
              const name = nameOf(change.playerId);
              const player = players.get(change.playerId);
              const spoken = [
                change.provisional ? t("spokenCalibrating", { name }) : name,
                seasonsEnabled ? t("spokenSeasonPoints", { count: change.points }) : null,
                t("spokenMove", { before: change.before, after: change.after }),
                m(eloChangeLabel(change.change)),
              ]
                .filter(Boolean)
                .join(". ");
              const who = (
                <View style={[styles.nameCell, !stacked && styles.playerCell]}>
                  <Avatar emoji={player?.emoji ?? null} size="sm" />
                  <View style={styles.nameText}>
                    <WholeWords label={name} numberOfLines={stacked ? undefined : 1} style={styles.name} />
                    {change.provisional && <Text style={[styles.small, styles.muted]}>{changes("calibrating")}</Text>}
                  </View>
                </View>
              );
              const points = `+${change.points}`;
              const move = `${change.before} → ${change.after}`;
              const delta = (
                <Text style={[styles.change, change.change > 0 ? styles.up : change.change < 0 ? styles.down : styles.flat]}>
                  {formatEloChange(change.change)}
                </Text>
              );
              const cells = stacked ? (
                // The columns' numbers under the name, each after its own caption.
                <>
                  {who}
                  {seasonsEnabled && (
                    <View style={styles.pair}>
                      <Text style={styles.caption}>{changes("points").toUpperCase()}</Text>
                      <Text style={styles.points}>{points}</Text>
                    </View>
                  )}
                  <View style={styles.pair}>
                    <Text style={styles.caption}>{changes("rating").toUpperCase()}</Text>
                    <Text style={[styles.move, styles.moveStacked]}>{move}</Text>
                  </View>
                  <View style={styles.pair}>
                    <Text style={styles.caption}>{changes("change").toUpperCase()}</Text>
                    {delta}
                  </View>
                </>
              ) : (
                <>
                  {who}
                  {seasonsEnabled && <Text style={[styles.cell, styles.pointsCell, styles.points]}>{points}</Text>}
                  <Text style={[styles.cell, styles.moveCell, styles.move]}>{move}</Text>
                  <View style={styles.lastCell}>{delta}</View>
                </>
              );
              const row = [styles.row, stacked && styles.rowStacked, index > 0 && styles.rule];
              // A player still in the group opens their page, as the web's names do.
              return player ? (
                <Pressable
                  key={change.playerId}
                  accessibilityRole="button"
                  accessibilityLabel={spoken}
                  accessibilityHint={t("playerHint")}
                  onPress={() =>
                    router.push({
                      pathname: "/groups/[id]/players/[playerId]",
                      params: { id: match.groupId, playerId: change.playerId },
                    })
                  }
                  style={({ pressed }) => [row, pressed && ui.pressed]}
                >
                  {cells}
                </Pressable>
              ) : (
                <View key={change.playerId} accessible accessibilityLabel={spoken} style={row}>
                  {cells}
                </View>
              );
            })}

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
            <Icon name="info" color={colors.muted} size={18} />
            <Text style={[styles.small, styles.muted, styles.footerText]}>{m(view.footer)}</Text>
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  section: { gap: theme.space.md - 4 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, paddingLeft: 4 },
  titleText: { flex: 1, minWidth: 0 },
  // The web's table: no inner padding, captions over a dashed rule, 2-point rules between rows.
  card: { padding: 0, gap: 0, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, gap: 8 },
  rowStacked: { flexDirection: "column", alignItems: "stretch" },
  pair: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: theme.space.sm },
  // On the right too when it doesn't fit beside its caption.
  moveStacked: { marginLeft: "auto" },
  captions: { minHeight: 0, paddingVertical: 10, borderBottomWidth: 2, borderStyle: "dashed", borderColor: colors.border },
  rule: { borderTopWidth: 2, borderColor: colors.border },
  caption: { color: colors.muted, fontFamily: theme.font.body, fontSize: 10.5, letterSpacing: 0.4 },
  playerCell: { flex: 1, minWidth: 0 },
  nameCell: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  nameText: { flexShrink: 1, minWidth: 0 },
  // Fixed widths, so each caption stands over its column.
  cell: { textAlign: "right" },
  pointsCell: { width: 48 },
  moveCell: { width: 84 },
  // Wide enough for «VARIACIÓN» on one line.
  lastCell: { width: 70, alignItems: "flex-end" },
  name: { color: colors.text, fontFamily: theme.font.bold, fontSize: 14 },
  points: { color: colors.text, fontFamily: theme.font.bold, fontSize: 15, fontVariant: ["tabular-nums"] },
  move: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 12, fontVariant: ["tabular-nums"] },
  // Cape's pills: mint up, pink down, dark ink on both in light and dark.
  change: {
    minWidth: 44, overflow: "hidden", borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2,
    textAlign: "center", color: colors.ink, fontFamily: theme.font.mono, fontSize: 13, fontVariant: ["tabular-nums"],
  },
  // borderColor, not borderTopColor: iOS drops a dashed border whose edges differ in colour.
  notes: { gap: theme.space.sm, paddingHorizontal: 14, paddingVertical: 12, borderColor: colors.border, borderTopWidth: 2, borderStyle: "dashed" },
  footer: { flexDirection: "row", alignItems: "flex-start", gap: theme.space.sm, paddingHorizontal: 4 },
  footerText: { flex: 1 },
  body: { color: colors.text, fontFamily: theme.font.body, fontSize: 16, lineHeight: 22 },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  strong: { color: colors.text, fontFamily: theme.font.bold },
  muted: { color: colors.muted },
  heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28 },
  up: { backgroundColor: "#c9f5e2" },
  down: { backgroundColor: "#ffd0e6" },
  flat: { backgroundColor: colors.tint, color: colors.muted },
}));
