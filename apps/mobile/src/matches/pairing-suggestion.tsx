import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import { getGroupRatingsBefore } from "@padelaso/data/queries";
import type { PreMatchRating } from "@padelaso/domain/elo";
import {
  calibrationBadge,
  eloStakesHint,
  formatEloChange,
  shownElo,
  type EloStake,
} from "@padelaso/domain/elo-display";
import { pairWinProbability, type PairingPlayer, type PairingSuggestion } from "@padelaso/domain/pairings";
import type { PlayerId } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Icon } from "../components/icon";
import { Action, WholeWords } from "../components/ui";
import { EloHelpButton } from "../competition/elo";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";
import { dayAgo } from "./match-day";

/**
 * The group's Elo as it stood before a match played `daysAgo`, so a match from
 * an earlier day never uses later results. Null until read, or when the read
 * fails: the teams step works without it. Read again on reaching the teams
 * (`atTeams`), so a match recorded meanwhile counts (MAR-555).
 */
export function useRatingsBefore(groupId: string, daysAgo: number, enabled: boolean, atTeams: boolean, playedAt?: string): PreMatchRating[] | null {
  const [read, setRead] = useState<{ groupId: string; daysAgo: number; ratings: PreMatchRating[] } | null>(null);
  useEffect(() => {
    if (!supabase || !enabled) return;
    let current = true;
    getGroupRatingsBefore(supabase, groupId, playedAt ?? dayAgo(daysAgo).toISOString()).then(
      (ratings) => current && setRead({ groupId, daysAgo, ratings }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [groupId, daysAgo, enabled, atTeams, playedAt]);
  return read?.groupId === groupId && read.daysAgo === daysAgo ? read.ratings : null;
}

/** Short Elo label for a player in the teams step, as on the web. */
export function useEloLabel(): (player: PairingPlayer) => string {
  const t = useTranslations("matches.pairing");
  const m = useMessage();
  return (player) => {
    if (player.unrated) return t("newPlayer");
    // A rating reads as a code-like number: no digit grouping in any language.
    const rating = String(shownElo(player.rating));
    return player.provisional
      ? t("eloCalibrating", { rating, calibration: m(calibrationBadge(player.matches)) })
      : t("elo", { rating });
  };
}

/** Team 1's chance to win, in percent; team 2 gets the rest, so they add up to 100. */
const team1Percent = (players: PairingPlayer[], team1: PlayerId[], team2: PlayerId[]) =>
  Math.round(pairWinProbability(players, team1, team2) * 100);

const sameTeam = (a: PlayerId[], b: PlayerId[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * The most balanced pairing by group Elo, offered as a one-tap option (MAR-265),
 * as on the web (MAR-243). It never changes the teams by itself.
 */
export function PairingSuggestionCard({
  suggestion,
  nameOf,
  team1,
  team2,
  onUse,
}: {
  suggestion: PairingSuggestion;
  nameOf: (id: PlayerId) => string;
  team1: PlayerId[];
  team2: PlayerId[];
  onUse: (team1: PlayerId[], team2: PlayerId[]) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const format = useFormatter();
  const t = useTranslations("matches.pairing");
  const list = (items: string[]) => format.list(items, { type: "conjunction" });
  const { players, suggested } = suggestion;
  const inUse =
    (sameTeam(team1, suggested.team1) && sameTeam(team2, suggested.team2)) ||
    (sameTeam(team1, suggested.team2) && sameTeam(team2, suggested.team1));
  const percent = team1Percent(players, suggested.team1, suggested.team2);

  const namesWhere = (keep: (player: PairingPlayer) => boolean) =>
    players.filter(keep).map((player) => nameOf(player.playerId));
  const newcomers = namesWhere((player) => player.unrated);
  const calibrating = namesWhere((player) => player.provisional && !player.unrated);
  const caveats = [
    calibrating.length > 0 && t("calibrating", { names: list(calibrating), count: calibrating.length }),
    newcomers.length > 0 && t("newcomers", { names: list(newcomers), count: newcomers.length }),
  ].filter((caveat): caveat is string => Boolean(caveat));

  return (
    <View style={styles.card}>
      <View style={styles.line}>
        <Icon name="scale" size={18} color={colors.accent} />
        <WholeWords accessibilityRole="header" label={t("title")} style={styles.title} />
      </View>
      <View style={styles.odds}>
        <Text style={styles.text}>
          {t.rich("odds", {
            team1: list(suggested.team1.map(nameOf)),
            team2: list(suggested.team2.map(nameOf)),
            team1Percent: percent,
            team2Percent: 100 - percent,
            team1Names: (chunks) => <Text key="team1" style={styles.bold}>{chunks}</Text>,
            team2Names: (chunks) => <Text key="team2" style={styles.bold}>{chunks}</Text>,
            percent: (chunks) => <Text key={String(chunks)} style={styles.percent}>{chunks}</Text>,
            muted: (chunks) => <Text key="muted" style={styles.muted}>{chunks}</Text>,
          })}
        </Text>
        <Text style={styles.small}>{t("oddsHint")}</Text>
      </View>
      {inUse ? (
        <View style={styles.line}>
          <Icon name="check" size={16} color={colors.accent} />
          <Text style={styles.inUse}>{t("inUse")}</Text>
        </View>
      ) : (
        <Action outline short label={t("use")} onPress={() => onUse(suggested.team1, suggested.team2)} />
      )}
      <Text style={styles.small}>{t("disclaimer")}</Text>
      {caveats.length > 0 && <Text style={styles.small}>{t("roughEstimate", { caveats: list(caveats) })}</Text>}
    </View>
  );
}

/** The chances of the teams as they are now, under them. */
export function CurrentOdds({ players, team1, team2 }: { players: PairingPlayer[]; team1: PlayerId[]; team2: PlayerId[] }) {
  const styles = useStyles();
  const t = useTranslations("matches.wizard");
  const percent = team1Percent(players, team1, team2);
  return (
    <Text style={[styles.text, styles.centered]}>
      {t.rich("currentOdds", {
        team1Percent: percent,
        team2Percent: 100 - percent,
        muted: (chunks) => <Text key={String(chunks)} style={styles.muted}>{chunks}</Text>,
        team1: (chunks) => <Text key="team1" style={styles.bold}>{chunks}</Text>,
        team2: (chunks) => <Text key="team2" style={styles.bold}>{chunks}</Text>,
        percent: (chunks) => <Text key={String(chunks)} style={styles.percent}>{chunks}</Text>,
      })}
    </Text>
  );
}

/** «+11 / −22»: what a player's Elo gains if their team wins and drops if it loses (MAR-555). The row's label says it aloud. */
export function EloStakePills({ stake }: { stake: EloStake }) {
  const styles = useStyles();
  return (
    <View style={styles.stake}>
      <Text style={[styles.pill, styles.up]}>{formatEloChange(stake.win)}</Text>
      <Text style={styles.small}>/</Text>
      <Text style={[styles.pill, styles.down]}>{formatEloChange(stake.loss)}</Text>
    </View>
  );
}

/** What the stakes mean, with the Elo help that explains why some are bigger, as on the web. */
export function EloStakesHint({ stakes, seasonsEnabled }: { stakes: ReadonlyMap<PlayerId, EloStake>; seasonsEnabled: boolean }) {
  const styles = useStyles();
  const m = useMessage();
  return (
    <View style={styles.line}>
      <Text style={[styles.small, styles.hint]}>{m(eloStakesHint(stakes))}</Text>
      <EloHelpButton seasonsEnabled={seasonsEnabled} />
    </View>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  card: {
    gap: 12,
    padding: theme.space.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: theme.radius,
  },
  line: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  title: { flex: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
  odds: { gap: theme.space.xs },
  text: { color: colors.text, fontFamily: theme.font.body, fontSize: 16, lineHeight: 24, fontVariant: ["tabular-nums"] },
  centered: { textAlign: "center" },
  bold: { fontFamily: theme.font.bold },
  percent: { fontFamily: theme.font.semibold },
  muted: { color: colors.muted },
  small: { color: colors.muted, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  hint: { flex: 1 },
  stake: { flexDirection: "row", alignItems: "center", gap: 6 },
  // Cape's pills, as on the match page: mint up, pink down, dark ink in light and dark.
  pill: {
    overflow: "hidden", borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2,
    color: colors.ink, fontFamily: theme.font.mono, fontSize: 13, fontVariant: ["tabular-nums"],
  },
  up: { backgroundColor: "#c9f5e2" },
  down: { backgroundColor: "#ffd0e6" },
  inUse: { flex: 1, color: colors.accent, fontFamily: theme.font.bold, fontSize: 14, lineHeight: 20 },
}));
