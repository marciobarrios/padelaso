import { Animated, StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTranslations } from "use-intl";
import type { GroupPlayer } from "@padelaso/data/queries";
import { calculatePlayerCardStats } from "@padelaso/domain/player-card";
import type { Match, MatchEvent } from "@padelaso/domain/types";
import { lowEndDevice } from "../components/low-end-device";
import { useStacked, WholeWords } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import { CourtGrain } from "./grain/court-grain";
import { useCardTilt } from "./use-card-tilt";

/**
 * A player's card («cromo»), as the web's PlayerTradingCard: results, attributes,
 * streaks and their most repeated event. It leans towards a finger held on it,
 * light crosses the court and its grain runs faster (MAR-649). Plain on a low-end phone.
 */
export function PlayerCard({ player, matches, events }: { player: GroupPlayer; matches: Match[]; events: MatchEvent[] }) {
  const styles = useStyles();
  const t = useTranslations("players.card");
  const m = useMessage();
  const stacked = useStacked();
  const { held, lean, light, touches } = useCardTilt();
  const along = (value: Animated.Value, to: [number, number] | [string, string]) =>
    value.interpolate({ inputRange: [-1, 1], outputRange: to as number[], extrapolate: "clamp" });
  const { results, aciertos, fallos, espectaculo, signature } = calculatePlayerCardStats(player.id, matches, events);
  const streak = results.currentStreak;
  const attributes = [
    { key: "aciertos", emoji: "🎯", tile: "#c9f5e2", value: aciertos },
    { key: "fallos", emoji: "🫠", tile: "#ffd0e6", value: fallos },
    { key: "espectaculo", emoji: "✨", tile: "#f1f2f7", value: espectaculo },
  ] as const;
  const streaks = [
    {
      label: t("currentStreak"),
      value: streak === 0 ? t("noStreak") : t(streak > 0 ? "wins" : "losses", { count: Math.abs(streak) }),
    },
    { label: t("bestStreak"), value: t("wins", { count: results.bestStreak }) },
  ];

  return (
    <Animated.View
      {...(lowEndDevice ? null : touches)}
      accessibilityLabel={t("label", { name: player.name })}
      style={[
        styles.card,
        {
          transform: [
            { perspective: 900 },
            { rotate: "-1deg" },
            { rotateX: along(lean.y, ["7deg", "-7deg"]) },
            { rotateY: along(lean.x, ["-9deg", "9deg"]) },
          ],
        },
      ]}
    >
      {/* Clipped apart from the card, whose shadow falls outside it. */}
      <View style={styles.clip}>
        <View style={[styles.band, stacked && styles.stacked]}>
          <WholeWords accessibilityRole="header" label={player.name} style={[styles.name, stacked && styles.ownLine]} />
          <Text style={styles.sport}>{t("sport")}</Text>
        </View>

        <View style={[styles.court, stacked && styles.courtStacked]}>
          {!lowEndDevice && <CourtGrain fast={held} />}
          <View style={styles.lines}>
            <View style={styles.net} />
            <View style={styles.centre} />
          </View>
          <Animated.View
            style={[styles.portrait, { transform: [{ translateX: along(lean.x, [-7, 7]) }, { translateY: along(lean.y, [-5, 5]) }] }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.portraitEmoji} allowFontScaling={false}>
              {player.emoji}
            </Text>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.sheen, { opacity: light, transform: [{ translateX: along(lean.x, [-150, 150]) }] }]}>
            <Sheen />
          </Animated.View>
          <Text style={[styles.matches, stacked && styles.matchesStacked]}>{t("matches", { count: results.matches })}</Text>
        </View>

        <View style={styles.body}>
          <View style={[styles.line, stacked && styles.stacked]}>
            <Text style={styles.status}>{results.matches === 0 ? t("debut") : t("onCourt")}</Text>
            <Text style={styles.record}>{t("record", { wins: results.wins, losses: results.losses })}</Text>
          </View>

          <View style={styles.attributes}>
            {attributes.map(({ key, emoji, tile, value }, index) => (
              <View key={key} accessible accessibilityLabel={`${t(key)}: ${value}`} style={[styles.attribute, index > 0 && styles.rule]}>
                <View style={[styles.tile, { backgroundColor: tile }]}>
                  <Text style={styles.tileEmoji} allowFontScaling={false}>
                    {emoji}
                  </Text>
                </View>
                <View style={[styles.beside, stacked && styles.stacked]}>
                  <WholeWords label={t(key)} style={[styles.attributeName, stacked && styles.ownLine]} />
                  <Text style={styles.attributeValue}>{value}</Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.streaks}>
            {streaks.map(({ label, value }) => (
              <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={[styles.line, stacked && styles.stacked]}>
                <Text style={styles.streakLabel}>{label}</Text>
                <Text style={[styles.streakValue, stacked && styles.leftAligned]}>{value}</Text>
              </View>
            ))}
          </View>

          <View style={styles.signature}>
            <Text style={styles.caption}>{t("signature")}</Text>
            {signature ? (
              <View style={styles.stamp}>
                <View style={styles.stampEmojiBox}>
                  <Text style={styles.stampEmoji} allowFontScaling={false}>
                    {signature.event.emoji}
                  </Text>
                </View>
                <View style={[styles.beside, stacked && styles.stacked]}>
                  <WholeWords label={m(signature.event.label)} style={[styles.stampName, stacked && styles.ownLine]} />
                  <Text style={styles.stampCount}>×{signature.count}</Text>
                </View>
              </View>
            ) : (
              <WholeWords label={t("noSignature")} style={styles.noSignature} />
            )}
          </View>

          <View>
            <Text style={[styles.footnote, styles.period]}>{t("allTime")}</Text>
            <Text style={styles.footnote}>{t("footnote")}</Text>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

/** A slanted band of light, like a foil card. */
function Sheen() {
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id="sheen" x1="0.3" y1="0.4" x2="0.7" y2="0.6">
          <Stop offset="0" stopColor="white" stopOpacity={0} />
          <Stop offset="0.5" stopColor="white" stopOpacity={0.45} />
          <Stop offset="1" stopColor="white" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#sheen)" />
    </Svg>
  );
}

const courtLine = "#ffffff99";

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    card: {
      width: "100%",
      maxWidth: 448,
      alignSelf: "center",
      borderRadius: 22,
      borderWidth: 3,
      borderColor: colors.line,
      backgroundColor: colors.surface,
      boxShadow: colors.shadow,
    },
    clip: { overflow: "hidden", borderRadius: 19 },
    band: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
      backgroundColor: colors.sun,
    },
    name: { flex: 1, minWidth: 0, color: colors.ink, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30 },
    sport: { color: colors.ink, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.9 },
    court: {
      minHeight: 160,
      alignItems: "center",
      justifyContent: "center",
      borderTopWidth: 2,
      borderBottomWidth: 2,
      borderColor: colors.line,
      backgroundColor: colors.court,
    },
    lines: { position: "absolute", inset: 16, borderWidth: 2, borderColor: courtLine },
    net: { position: "absolute", left: 0, right: 0, top: "50%", height: 2, backgroundColor: courtLine },
    centre: { position: "absolute", top: 0, bottom: 0, left: "50%", width: 2, backgroundColor: courtLine },
    portrait: {
      width: 96,
      height: 96,
      borderRadius: 48,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: "#c9f5e2",
      alignItems: "center",
      justifyContent: "center",
    },
    sheen: { position: "absolute", top: 0, bottom: 0, left: -60, right: -60 },
    portraitEmoji: { fontSize: 56, lineHeight: 70 },
    matches: {
      position: "absolute",
      right: 12,
      bottom: 8,
      overflow: "hidden",
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 4,
      color: "white",
      backgroundColor: colors.ink,
      fontFamily: theme.font.mono,
      fontSize: 12,
    },
    // At the large text sizes the pill goes under the player, or it would cover them.
    courtStacked: { paddingVertical: 16, gap: 12 },
    matchesStacked: { position: "relative", right: 0, bottom: 0 },
    // At the large text sizes: one under the other, each with the whole width.
    stacked: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
    ownLine: { flex: 0 },
    leftAligned: { textAlign: "left" },
    beside: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
    body: { gap: 14, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
    line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
    status: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    record: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 12 },
    attributes: { overflow: "hidden", borderRadius: 14, borderWidth: 1.5, borderColor: colors.line },
    attribute: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9 },
    rule: { borderTopWidth: 2, borderColor: colors.border },
    tile: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    tileEmoji: { fontSize: 16, lineHeight: 22 },
    attributeName: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    attributeValue: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28, fontVariant: ["tabular-nums"] },
    streaks: { gap: 2 },
    streakLabel: { color: colors.muted, fontFamily: theme.font.body, fontSize: 13.5, lineHeight: 20 },
    streakValue: { flexShrink: 1, textAlign: "right", color: colors.text, fontFamily: theme.font.bold, fontSize: 13.5, lineHeight: 20 },
    signature: { gap: 6, paddingTop: 8 },
    caption: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.9, textTransform: "uppercase" },
    // Dark mode has no cream: the web falls back to its muted box there.
    stamp: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 14,
      paddingVertical: 8,
      paddingLeft: 8,
      paddingRight: 12,
      backgroundColor: colors.stamp,
    },
    stampEmojiBox: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
    stampEmoji: { fontSize: 22, lineHeight: 30 },
    stampName: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    stampCount: {
      overflow: "hidden",
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 2,
      color: colors.ink,
      backgroundColor: "white",
      fontFamily: theme.font.mono,
      fontSize: 12,
    },
    noSignature: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
    footnote: { color: colors.muted, fontFamily: theme.font.body, fontSize: 12.5, lineHeight: 17 },
    period: { color: colors.text, fontFamily: theme.font.bold },
  }),
);
