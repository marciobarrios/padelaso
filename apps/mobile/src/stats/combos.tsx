import type { Ref } from "react";
import { Pressable, StyleSheet, Text, View, type HostInstance } from "react-native";
import { useTranslations } from "use-intl";
import type { PlayerSummary } from "@padelaso/data/queries";
import { FUN_AWARD_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { rankUnlockedCombos, type FunAwardResult } from "@padelaso/domain/stats";
import type { MatchEventType } from "@padelaso/domain/types";
import type { WriteMessage } from "@padelaso/i18n/message";
import { Avatar } from "../components/avatar";
import { useStyles as useUIStyles } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import { StatsHeading } from "./shared";

type Named = ReadonlyMap<string, PlayerSummary>;

/** Each event type a combo needs, with how many times. */
function comboParts(events: MatchEventType[]) {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) counts.set(event, (counts.get(event) ?? 0) + 1);
  return [...counts.entries()].map(([type, count]) => ({ type, count }));
}

/** «3× Bola fuera + Pelotazo», what a screen reader says for a combo. */
function awardDescription(events: MatchEventType[], m: WriteMessage) {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) counts.set(event, (counts.get(event) ?? 0) + 1);
  return [...counts.entries()]
    .map(([type, count]) => {
      const label = m(getEventConfig(type).label);
      return count > 1 ? `${count}× ${label}` : label;
    })
    .join(" + ");
}

/**
 * «Combos»: event combos a player pulled off in one match, as on the web.
 * Only the unlocked ones, most-repeated first; each shows the combo it takes,
 * who did it most (in yellow) and everyone else as chips.
 */
export function Combos({
  awards,
  players,
  selectedPlayer,
  anchor,
}: {
  awards: readonly FunAwardResult[];
  players: Named;
  selectedPlayer: string | null;
  /** Where «Ver todos» in the top three scrolls to. */
  anchor?: Ref<HostInstance>;
}) {
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  if (unlocked.length === 0) return null;
  return (
    <View ref={anchor} collapsable={false} style={styles.section}>
      <View style={styles.between}>
        <StatsHeading>{t("combos")}</StatsHeading>
        <Text style={styles.unlocked}>
          {t("combosUnlocked", { unlocked: unlocked.length, total: FUN_AWARD_CONFIGS.length })}
        </Text>
      </View>
      <Text style={[styles.small, styles.muted]}>{t("combosIntro")}</Text>
      {unlocked.map((award) => (
        <AwardCard key={award.id} award={award} players={players} selectedPlayer={selectedPlayer} m={m} />
      ))}
    </View>
  );
}

/**
 * The season's top three combos, under the viewer's place (as on the web): small
 * cards side by side. The full list follows the season below.
 */
export function CombosPreview({
  awards,
  players,
  selectedPlayer,
  onSeeAll,
}: {
  awards: readonly FunAwardResult[];
  players: Named;
  selectedPlayer: string | null;
  /** «Ver todos (N)»: jumps to the full list below. */
  onSeeAll?: () => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  const top = unlocked.slice(0, 3);
  if (top.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.between}>
        <Text accessibilityRole="header" style={styles.sectionHeading}>
          {t("combosTop")}
        </Text>
        {onSeeAll && (
          <Pressable accessibilityRole="link" hitSlop={12} onPress={onSeeAll}>
            <Text style={styles.seeAll}>{t("combosSeeAll", { count: unlocked.length }).toUpperCase()}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.previewRow}>
        {top.map((award) => {
          const leader = award.leaders[0];
          const player = players.get(leader.playerId);
          const who =
            selectedPlayer || !player
              ? t("times", { count: leader.count })
              : t("combosLeader", { name: player.name, count: leader.count });
          // Others who pulled it off too: «+1», read out as «y 1 jugador más».
          const others = selectedPlayer ? 0 : award.leaders.length - 1;
          return (
            <View
              key={award.id}
              accessible
              accessibilityLabel={[m(award.title), who, others > 0 ? t("combosOthers", { count: others }) : null]
                .filter(Boolean)
                .join(". ")}
              style={[ui.card, styles.previewCard]}
            >
              <View style={styles.awardIcon}>
                <Text style={styles.boxEmoji}>{award.emoji}</Text>
              </View>
              {/* A one-word name too long for the narrow card shrinks rather than break mid-word. */}
              <Text
                style={[styles.boxTitle, styles.centered]}
                numberOfLines={m(award.title).includes(" ") ? 2 : 1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {m(award.title)}
              </Text>
              <Text style={[styles.small, styles.muted, styles.centered]} numberOfLines={2}>
                {who}
              </Text>
              {others > 0 && <Text style={styles.othersChip}>{`+${others}`}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function AwardCard({
  award,
  players,
  selectedPlayer,
  m,
}: {
  award: FunAwardResult;
  players: Named;
  selectedPlayer: string | null;
  m: WriteMessage;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const [leader, ...rest] = award.leaders;
  const top = players.get(leader.playerId);
  return (
    <View style={[ui.card, styles.award]}>
      <View style={styles.awardHead}>
        <View style={styles.awardIcon}>
          <Text style={styles.boxEmoji}>{award.emoji}</Text>
        </View>
        <View style={[styles.grow, styles.awardText]}>
          <Text accessibilityRole="header" style={styles.boxTitle}>
            {m(award.title)}
          </Text>
          <View accessible accessibilityLabel={awardDescription(award.events, m)} style={styles.combo}>
            {comboParts(award.events).map(({ type, count }, index) => {
              const config = getEventConfig(type);
              return (
                <View key={type} style={styles.comboItem}>
                  {index > 0 && <Text style={[styles.small, styles.muted, styles.strong]}>+</Text>}
                  <Text style={[styles.small, styles.chip]}>
                    {config.emoji} {count > 1 ? `${count}× ` : ""}
                    {m(config.label)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </View>
      {top && (
        <View style={[styles.leader, selectedPlayer ? styles.leaderMine : null]}>
          {!selectedPlayer && <Avatar emoji={top.emoji} size="sm" />}
          <Text style={[styles.name, styles.grow, !selectedPlayer && styles.onSun]} numberOfLines={2}>
            {selectedPlayer ? t("combosYours") : top.name}
          </Text>
          <Text style={[styles.figureSmall, !selectedPlayer && styles.onSun]}>{t("times", { count: leader.count })}</Text>
        </View>
      )}
      {!selectedPlayer && rest.length > 0 && (
        <View style={styles.combo}>
          {rest.map((other) => {
            const player = players.get(other.playerId);
            if (!player) return null;
            return (
              <View
                key={other.playerId}
                accessible
                accessibilityLabel={`${player.name}. ${t("times", { count: other.count })}`}
                style={styles.otherChip}
              >
                <Avatar emoji={player.emoji} size="xs" />
                <Text style={styles.small}>
                  {player.name} · {other.count}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    section: { gap: theme.space.sm },
    boxEmoji: { fontSize: 20 },
    boxTitle: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    figureSmall: {
      color: colors.text,
      fontFamily: theme.font.bold,
      fontSize: 16,
      fontVariant: ["tabular-nums"],
    },
    between: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
    grow: { flex: 1, minWidth: 0 },
    name: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    award: { gap: theme.space.sm + 4, padding: 12 },
    awardHead: { flexDirection: "row", gap: 12 },
    previewRow: { flexDirection: "row", gap: theme.space.sm },
    previewCard: { flex: 1, minWidth: 0, alignItems: "center", gap: 4, padding: 10 },
    awardText: { gap: 6 },
    awardIcon: {
      width: 48,
      height: 48,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: "#c9f5e2",
      alignItems: "center",
      justifyContent: "center",
    },
    combo: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 },
    comboItem: { flexDirection: "row", alignItems: "center", gap: 4 },
    chip: {
      backgroundColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: "hidden",
    },
    leader: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.space.sm,
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: 12,
      backgroundColor: colors.sun,
    },
    leaderMine: { backgroundColor: colors.border },
    onSun: { color: colors.ink },
    otherChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 2,
      borderColor: colors.line,
      borderRadius: 999,
      paddingLeft: 2,
      paddingRight: 10,
      paddingVertical: 2,
      overflow: "hidden",
    },
    sectionHeading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20 },
    othersChip: {
      color: colors.text,
      fontFamily: theme.font.mono,
      fontSize: 11,
      borderWidth: 2,
      borderColor: colors.line,
      borderRadius: 999,
      paddingHorizontal: 6,
      overflow: "hidden",
    },
    seeAll: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 1 },
    unlocked: {
      color: colors.ink,
      fontFamily: theme.font.mono,
      fontSize: 12,
      backgroundColor: "#c9f5e2",
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: "hidden",
    },
    small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
    strong: { color: colors.text, fontFamily: theme.font.bold },
    muted: { color: colors.muted },
    centered: { textAlign: "center" },
  }),
);
