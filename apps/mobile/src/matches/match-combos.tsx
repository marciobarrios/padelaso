import { useCallback, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, Dimensions, Easing, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { getEventConfig } from "@padelaso/domain/events";
import { getMatchCombos, getNewCombos, type MatchCombo } from "@padelaso/domain/stats";
import type { MatchEventType } from "@padelaso/domain/types";
import { Avatar } from "../components/avatar";
import { useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";

type Players = ReadonlyMap<string, PlayerSummary>;
const MINT = "#c9f5e2";
const comboKey = (combo: MatchCombo) => `${combo.award.id}:${combo.playerId}`;

/**
 * The match's combos and the ones the last change unlocked, as on the web.
 * `events` is null until the match's events are read: the first read is only
 * taken in, never celebrated, and so is a change of match.
 */
export function useMatchCombos(matchId: string, events: readonly { playerId: string; type: string }[] | null) {
  const combos = useMemo(() => (events ? getMatchCombos(events) : []), [events]);
  const key = `${matchId}|${combos.map(comboKey).join(",")}`;
  const [seen, setSeen] = useState<{ key: string; matchId: string; combos: MatchCombo[] } | null>(null);
  const [unlocked, setUnlocked] = useState<{ id: number; combos: MatchCombo[] } | null>(null);
  if (events && seen?.key !== key) {
    const fresh = seen?.matchId === matchId ? getNewCombos(seen.combos, combos) : [];
    setSeen({ key, matchId, combos });
    if (fresh.length > 0) setUnlocked({ id: (unlocked?.id ?? 0) + 1, combos: fresh });
  }
  const end = useCallback(() => setUnlocked(null), []);
  return { combos, unlocked, end };
}

/** «Combos del partido»: what each player pulled off in this match, high on the match screen. */
export function MatchCombos({ combos, players }: { combos: readonly MatchCombo[]; players: Players }) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("matches.combos");
  const m = useMessage();
  const stacked = useStacked();
  if (combos.length === 0) return null;
  return (
    <View style={styles.section}>
      <WholeWords accessibilityRole="header" label={t("title")} style={styles.heading} />
      {combos.map((combo) => {
        const player = players.get(combo.playerId);
        const counts = new Map<MatchEventType, number>();
        for (const type of combo.award.events) counts.set(type, (counts.get(type) ?? 0) + 1);
        const recipe = [...counts]
          .map(([type, count]) => {
            const config = getEventConfig(type);
            return `${config.emoji} ${count > 1 ? `${count}× ` : ""}${m(config.label)}`;
          })
          .join(" + ");
        return (
          <View key={comboKey(combo)} style={[ui.card, styles.combo]}>
            <View style={styles.tile}>
              <Text style={styles.tileEmoji} allowFontScaling={false}>{combo.award.emoji}</Text>
            </View>
            <View style={styles.text}>
              <WholeWords label={m(combo.award.title)} style={styles.title} />
              {player && (
                <View style={styles.playerRow}>
                  <Avatar emoji={player.emoji} size="xs" />
                  <Text style={styles.player} numberOfLines={stacked ? undefined : 1}>
                    {player.name}
                  </Text>
                </View>
              )}
              <WholeWords label={recipe} style={styles.recipe} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const CONFETTI_COLORS = ["#ffe14d", "#ff6fb5", "#2f57f5", MINT, "#14163a", "#ff8a3d"];

/**
 * «¡Combo desbloqueado!»: a banner at the bottom with confetti bursting out of
 * it and a success buzz, for a few seconds or until tapped. When the phone asks
 * for less motion, just the banner.
 */
export function ComboCelebration({
  combos,
  players,
  onDone,
}: {
  combos: readonly MatchCombo[];
  players: Players;
  onDone: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations("matches.combos");
  const m = useMessage();
  const [motion, setMotion] = useState(false);
  const [{ pieces, pop }] = useState(() => {
    const { width, height } = Dimensions.get("window");
    return {
      pop: new Animated.Value(0),
      pieces: Array.from({ length: 36 }, (_, index) => ({
        progress: new Animated.Value(0),
        color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
        x: (Math.random() - 0.5) * width * 0.9,
        rise: -(height * (0.25 + Math.random() * 0.25)),
        fall: height * 0.55,
        spin: `${Math.round((Math.random() - 0.5) * 1440)}deg`,
        duration: 1600 + Math.random() * 900,
        delay: Math.random() * 180,
        size: 6 + Math.round(Math.random() * 6),
        round: index % 3 === 0,
      })),
    };
  });

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        pop.setValue(1);
        return;
      }
      setMotion(true);
      Animated.spring(pop, { toValue: 1, damping: 9, stiffness: 220, useNativeDriver: true }).start();
      Animated.parallel(
        pieces.map((piece) =>
          Animated.timing(piece.progress, {
            toValue: 1,
            duration: piece.duration,
            delay: piece.delay,
            easing: Easing.bezier(0.2, 0.6, 0.4, 1),
            useNativeDriver: true,
          }),
        ),
      ).start();
    });
    const timer = setTimeout(onDone, 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [onDone, pieces, pop]);

  const [first, ...rest] = combos;
  const player = players.get(first.playerId);
  const label = [t("unlocked"), m(first.award.title), player?.name, rest.length > 0 ? t("more", { count: rest.length }) : null]
    .filter(Boolean)
    .join(". ");
  return (
    <Modal transparent visible animationType="none" onRequestClose={onDone}>
      <View style={styles.overlay} pointerEvents="box-none">
        {motion && (
          <View style={styles.burst} pointerEvents="none">
            {pieces.map((piece, index) => (
              <Animated.View
                key={index}
                style={{
                  position: "absolute",
                  width: piece.size,
                  height: piece.round ? piece.size : piece.size * 0.45,
                  borderRadius: piece.round ? 999 : 2,
                  backgroundColor: piece.color,
                  opacity: piece.progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
                  transform: [
                    { translateX: piece.progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, piece.x * 0.6, piece.x] }) },
                    {
                      translateY: piece.progress.interpolate({
                        inputRange: [0, 0.3, 1],
                        outputRange: [0, piece.rise, piece.fall],
                      }),
                    },
                    { rotate: piece.progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", piece.spin] }) },
                  ],
                }}
              />
            ))}
          </View>
        )}
        <Animated.View
          style={{
            width: "100%",
            maxWidth: 420,
            opacity: pop,
            transform: [
              { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
              { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
            ],
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLiveRegion="polite"
            accessibilityLabel={label}
            onPress={onDone}
            style={styles.banner}
          >
            <View style={[styles.tile, styles.bannerTile]}>
              <Text style={styles.bannerEmoji} allowFontScaling={false}>{first.award.emoji}</Text>
            </View>
            <View style={styles.text}>
              <WholeWords label={t("unlocked").toUpperCase()} style={styles.kicker} />
              <WholeWords label={m(first.award.title)} style={styles.bannerTitle} />
              <Text style={styles.bannerPlayer} numberOfLines={1}>
                {[player?.name, rest.length > 0 ? t("more", { count: rest.length }) : null].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    section: { gap: theme.space.sm },
    heading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24 },
    combo: { flexDirection: "row", gap: 12, padding: 12 },
    tile: {
      width: 48,
      height: 48,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: MINT,
      alignItems: "center",
      justifyContent: "center",
    },
    tileEmoji: { fontSize: 24 },
    text: { flex: 1, minWidth: 0, gap: 2 },
    title: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    playerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    player: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 14 },
    recipe: { color: colors.muted, fontFamily: theme.font.body, fontSize: 12 },
    overlay: { flex: 1, justifyContent: "flex-end", alignItems: "center", paddingHorizontal: 16, paddingBottom: 120 },
    burst: { position: "absolute", left: "50%", bottom: 160 },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 12,
      borderRadius: 20,
      borderWidth: 3,
      borderColor: colors.ink,
      backgroundColor: colors.sun,
      boxShadow: colors.shadow,
    },
    bannerTile: { width: 56, height: 56, borderRadius: 14, borderColor: colors.ink },
    bannerEmoji: { fontSize: 30 },
    kicker: { color: colors.ink, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.9 },
    bannerTitle: { color: colors.ink, fontFamily: theme.font.heading, fontSize: 20 },
    bannerPlayer: { color: colors.ink, fontFamily: theme.font.bold, fontSize: 14 },
  }),
);
