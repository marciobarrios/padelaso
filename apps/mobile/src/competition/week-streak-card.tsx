import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import type { Match } from "@padelaso/domain/types";
import { weekStreak } from "@padelaso/domain/week-streak";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles } from "../theme";

/**
 * Weeks in a row with a match, and the record, as on the web: the group's on
 * Inicio, a player's on their page (MAR-777). Nothing before the first match; a
 * broken streak only invites to start another.
 */
export function WeekStreakCard({ matches, timeZone }: { matches: Match[]; timeZone: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("matches.weekStreak");
  const { current, record } = weekStreak(matches, timeZone);
  if (record === 0) return null;
  const streak = current ? t("current", { count: current }) : t("restart");
  const best = t("record", { count: record });
  return (
    <View accessible accessibilityLabel={`${streak}. ${best}`} style={[ui.card, styles.row]}>
      <Text style={styles.streak}>{`${current ? "🔥" : "🎾"} ${streak}`}</Text>
      <Text style={styles.record}>{best}</Text>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12, rowGap: 4 },
    streak: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    record: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, fontVariant: ["tabular-nums"] },
  }),
);
