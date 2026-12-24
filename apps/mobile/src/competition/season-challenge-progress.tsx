import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useTranslations } from "use-intl";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import { theme, themedStyles } from "../theme";

/**
 * The season's shared goal and how far the group is, as on the web (MAR-778):
 * on Inicio's season card and the season's own. Nothing for a season without one.
 */
export function SeasonChallengeProgress({
  challenge,
  played,
  style,
}: {
  challenge: SeasonChallenge | undefined;
  /** The season's counted matches. */
  played: number;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const t = useTranslations("seasons.challenge");
  if (!challenge) return null;
  const { goal } = challenge;
  const met = played >= goal;
  const title = met ? t("met") : t("title");
  const progress = t("progress", { played, goal });
  return (
    <View accessible accessibilityLabel={`${title}. ${progress}`} style={[styles.box, style]}>
      <View style={styles.row}>
        <Text style={styles.title}>{`${met ? "🎉" : "🎯"} ${title}`}</Text>
        <Text style={styles.progress}>{progress}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(1, played / goal) * 100}%` }]} />
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    box: { gap: 6 },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 12 },
    title: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 14, lineHeight: 20 },
    progress: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] },
    track: { height: 14, overflow: "hidden", borderRadius: 99, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.tint },
    fill: { height: "100%", backgroundColor: colors.sun },
  }),
);
