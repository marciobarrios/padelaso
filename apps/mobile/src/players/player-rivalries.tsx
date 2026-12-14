import { useState } from "react";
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
import { Body, useStyles as useUIStyles } from "../components/ui";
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
  /** The player's matches, or null when they couldn't be read. */
  matches: readonly Match[] | null;
}) {
  const styles = useStyles();
  const t = useTranslations("players.profile.rivalries");
  const userId = useAuth().state.session?.user.id;
  const [open, setOpen] = useState<Kind | null>(null);
  const own = player.userId !== null && player.userId === userId;
  const byId = new Map(players.map((candidate) => [candidate.id, candidate]));

  let content;
  if (matches === null) content = <Body muted>{t("failed")}</Body>;
  else if (!getPlayerRivalries(player.id, matches, players).some((r) => r.matches >= MIN_MATCHES_FOR_RATE))
    content = <Body muted>{own ? t("empty") : t("emptyOf", { name: player.name })}</Body>;
  else {
    const named = namedRivalries(player.id, matches, players);
    const openRival = open ? named[open] : null;
    const label = (kind: Kind) =>
      own ? t(kind) : t(kind === "dominates" ? "dominatesOf" : "nemesisOf", { name: player.name });
    content = (
      <>
        <View style={styles.cards}>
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
        <Text style={[styles.small, styles.muted]}>{t("rule", { count: MIN_MATCHES_FOR_RATE })}</Text>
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
      <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.caps]}>
        {t("title")}
      </Text>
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
  if (!rivalry || !rival)
    return (
      <View accessible accessibilityLabel={t("spokenNone", { rivalry: label })} style={[ui.card, styles.card]}>
        <Text style={[styles.small, styles.muted]}>{label}</Text>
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
      style={({ pressed }) => [ui.card, styles.card, expanded && styles.expanded, pressed && ui.pressed]}
    >
      <Text style={[styles.small, styles.muted]}>{label}</Text>
      <View style={styles.rival}>
        <Text style={styles.emoji}>{rival.emoji}</Text>
        <Text style={styles.name} numberOfLines={2}>
          {rival.name}
        </Text>
      </View>
      <Text style={[styles.record, kind === "dominates" && styles.up]}>
        {t("record", { wins: rivalry.wins, losses: rivalry.losses })}
      </Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  section: { gap: theme.space.sm },
  cards: { flexDirection: "row", gap: theme.space.sm },
  card: { flex: 1, gap: theme.space.xs, padding: theme.space.md - 4 },
  // One point thicker, one point less padding: the content stays put.
  expanded: { borderColor: colors.accent, borderWidth: 2, padding: theme.space.md - 5 },
  rival: { flexDirection: "row", alignItems: "center", gap: theme.space.xs },
  emoji: { fontSize: 22 },
  name: { flexShrink: 1, color: colors.text, fontFamily: theme.font.body, fontSize: 16, fontWeight: "600" },
  record: { color: colors.text, fontFamily: theme.font.heading, fontSize: 28, fontVariant: ["tabular-nums"] },
  up: { color: colors.accent },
  list: { gap: theme.space.sm },
  subheading: { color: colors.text, fontFamily: theme.font.body, fontSize: 16, fontWeight: "600", paddingTop: theme.space.xs },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
  caps: { textTransform: "uppercase", letterSpacing: 1, fontWeight: "600" },
}));
