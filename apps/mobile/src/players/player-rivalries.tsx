import { useState } from "react";
import { Avatar } from "../components/avatar";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import type { GroupPlayer } from "@padelaso/data/queries";
import {
  MIN_MATCHES_FOR_RATE,
  getPlayerRivalries,
  getPlayerVersusMatches,
  namedRivalries,
  type PlayerRivalry,
} from "@padelaso/domain/stats";
import type { Match } from "@padelaso/domain/types";
import { useAuth } from "../auth/provider";
import { Card, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { MatchRow } from "../matches/matches";
import { theme, themedStyles } from "../theme";

type Kind = "dominates" | "nemesis";

/**
 * «Rivalidades» on a player's card (MAR-484), as on the web: «a quién dominas»
 * and «tu bestia negra» with the head-to-head record, in the second person on
 * the signed-in user's own player. Tapping one lists the matches between the
 * two. Kept in one block so a paid plan can hide it whole (MAR-247).
 */
export function PlayerRivalries({
  groupId,
  player,
  players,
  matches,
}: {
  groupId: string;
  player: GroupPlayer;
  /** The group's players. Rivals missing from it (deleted) are never named. */
  players: readonly GroupPlayer[];
  /** The player's matches. */
  matches: readonly Match[];
}) {
  const styles = useStyles();
  const t = useTranslations("players.profile.rivalries");
  const userId = useAuth().state.session?.user.id;
  const [open, setOpen] = useState<Kind | null>(null);
  const stacked = useStacked();
  const own = player.userId !== null && player.userId === userId;
  const byId = new Map(players.map((candidate) => [candidate.id, candidate]));

  let content;
  if (!getPlayerRivalries(player.id, matches, players).some((r) => r.matches >= MIN_MATCHES_FOR_RATE))
    content = (
      <Card>
        <Text style={[styles.small, styles.muted]}>{own ? t("empty") : t("emptyOf", { name: player.name })}</Text>
      </Card>
    );
  else {
    const named = namedRivalries(player.id, matches, players);
    const openRival = open ? named[open] : null;
    const label = (kind: Kind) =>
      own ? t(kind) : t(kind === "dominates" ? "dominatesOf" : "nemesisOf", { name: player.name });
    content = (
      <>
        <View key={String(stacked)} style={[styles.cards, stacked && styles.cardsStacked]}>
          {(["dominates", "nemesis"] as const).map((kind) => (
            <RivalryCard
              key={kind}
              kind={kind}
              label={label(kind)}
              rivalry={named[kind]}
              rival={named[kind] ? byId.get(named[kind].rivalId) : undefined}
              expanded={open === kind}
              onToggle={() => setOpen((current) => (current === kind ? null : kind))}
            />
          ))}
        </View>
        <WholeWords label={t("rule", { count: MIN_MATCHES_FOR_RATE })} style={[styles.small, styles.muted]} />
        {openRival && (
          <View style={styles.list}>
            <Text accessibilityRole="header" style={styles.subheading}>
              {t("headToHead", { name: byId.get(openRival.rivalId)?.name ?? "" })}
            </Text>
            {getPlayerVersusMatches(player.id, openRival.rivalId, matches).map((match) => (
              <MatchRow key={match.id} groupId={groupId} match={match} players={byId} />
            ))}
          </View>
        )}
      </>
    );
  }

  return (
    <View style={styles.section}>
      <WholeWords accessibilityRole="header" label={t("title")} style={styles.title} />
      {content}
    </View>
  );
}

function RivalryCard({
  kind,
  label,
  rivalry,
  rival,
  expanded,
  onToggle,
}: {
  kind: Kind;
  label: string;
  rivalry: PlayerRivalry | null;
  rival: GroupPlayer | undefined;
  expanded: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("players.profile.rivalries");
  const stacked = useStacked();
  const card = [ui.card, styles.card, stacked && styles.cardStacked];
  if (!rivalry || !rival)
    return (
      <View accessible accessibilityLabel={t("spokenNone", { rivalry: label })} style={card}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[ui.body, styles.muted]}>{t("noClearRival")}</Text>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={t("spoken", { rivalry: label, name: rival.name, wins: rivalry.wins, losses: rivalry.losses })}
      accessibilityHint={t("showMatches")}
      onPress={onToggle}
      style={({ pressed }) => [card, expanded && styles.expanded, pressed && ui.pressed]}
    >
      <Text style={[styles.label, expanded && styles.onSunMuted]}>{label}</Text>
      <View style={styles.rival}>
        <Avatar emoji={rival.emoji} size="sm" />
        <WholeWords label={rival.name} style={[styles.name, expanded && styles.onSun]} numberOfLines={stacked ? undefined : 2} />
      </View>
      <Text style={[styles.record, expanded && styles.onSun, kind === "dominates" && (expanded ? styles.upOnSun : styles.up)]}>
        {t("record", { wins: rivalry.wins, losses: rivalry.losses })}
      </Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  section: { gap: 12 },
  title: { paddingHorizontal: 4, color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30 },
  label: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 11, lineHeight: 16, letterSpacing: 0.9, textTransform: "uppercase" },
  cards: { flexDirection: "row", gap: theme.space.sm },
  cardsStacked: { flexDirection: "column" },
  cardStacked: { flex: 0 },
  card: { flex: 1, gap: theme.space.sm, padding: theme.space.md - 4 },
  expanded: { backgroundColor: colors.sun },
  onSun: { color: colors.ink },
  onSunMuted: { color: "rgba(20, 22, 58, 0.7)" },
  rival: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  name: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
  record: { color: colors.text, fontFamily: theme.font.heading, fontSize: 28, fontVariant: ["tabular-nums"] },
  up: { color: colors.accent },
  // The light theme's blue in both: dark mode's is too faint on yellow.
  upOnSun: { color: "#284be1" },
  list: { gap: theme.space.sm },
  subheading: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, paddingTop: theme.space.xs },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
}));
