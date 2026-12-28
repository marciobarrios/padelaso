import { useState } from "react";
import { Alert, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Stack, router, useNavigation } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { deletePlayer, linkPlayer, unlinkPlayer, type GroupPlayer } from "@padelaso/data/queries";
import { getEventConfig } from "@padelaso/domain/events";
import { isSampleGroup } from "@padelaso/domain/groups";
import { canEditPlayer } from "@padelaso/domain/players";
import { calculatePlayerStats, filterEventsToMatches, getCountedMatches, getPartnerStats } from "@padelaso/domain/stats";
import type { Match, MatchEvent, MatchEventType } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { ShareCardButton } from "../cards/share-card";
import { PlayerEloCard } from "../competition/elo";
import { useGroupElo, usePlayerRecord } from "../competition/use-group-season";
import { WeekStreakCard } from "../competition/week-streak-card";
import { Avatar } from "../components/avatar";
import { HeaderAction, headerActions, headerDanger } from "../components/header-action";
import { Icon } from "../components/icon";
import { Action, BackToAccount, Body, ErrorText, GroupNotReady, GroupScreen, Screen, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";
import { PlayerCard } from "./player-card";
import { PlayerRivalries } from "./player-rivalries";
import { PlayerInvite } from "./players";

type Failure = "deleteFailed" | "linkFailed" | "unlinkFailed";

/** A player's page, in the web's order: the card, account and share actions, results, Elo, partner, rivalries and events. */
export function PlayerScreen({ id, playerId }: { id: string; playerId: string }) {
  const styles = useStyles();
  const eloLoad = useGroupElo(id);
  const recordLoad = usePlayerRecord(id, playerId);
  const record = recordLoad.state;
  const refresh = () => {
    eloLoad.refresh();
    recordLoad.refresh();
  };
  // Renamed in its edit form, linked or unlinked: read again.
  useGroupChange(id, refresh);
  const t = useTranslations("native");
  const players = useTranslations("players");
  const common = useTranslations("common");
  const userId = useAuth().state.session?.user.id;
  const mounted = useMounted();
  const navigation = useNavigation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  // The card leads the page, so it waits for the player's matches too.
  const state = eloLoad.state.status === "ready" && record.status === "loading" ? record : eloLoad.state;
  if (state.status !== "ready")
    return (
      <GroupNotReady
        state={state}
        retry={() => {
          eloLoad.retry();
          recordLoad.retry();
        }}
        loading={t("players.loading")}
        failed={t("players.failed")}
      />
    );
  const { data } = state;
  const player = data.players.find((candidate) => candidate.id === playerId);
  if (!player)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("titles.player"), ...headerActions(null) }} />
        <Body>{t("elo.missingPlayer")}</Body>
        <BackToAccount />
      </Screen>
    );

  const matches = record.status === "ready" ? getCountedMatches(record.data.matches) : [];
  const events = record.status === "ready" && record.data.events ? filterEventsToMatches(record.data.events, matches) : null;

  // Nobody can be, invite or correct a player of the sample.
  const readOnly = isSampleGroup(id);
  const own = !!userId && player.userId === userId;
  const canLink = !readOnly && !!userId && player.userId === null && !data.players.some((candidate) => candidate.userId === userId);
  const canDelete = !!userId && player.createdBy === userId;
  const canEdit = !readOnly && canEditPlayer(player, userId);

  async function change(write: () => Promise<unknown>, failed: Failure, done?: () => void) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await write();
      if (mounted.current) done?.();
      announceGroupChange(id);
    } catch {
      if (mounted.current) setFailure(failed);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const link = () =>
    void change(async () => {
      const result = await linkPlayer(supabase!, playerId, userId!);
      if (result.status !== "linked") throw new Error(`Failed to link player: ${result.status}`);
    }, "linkFailed");
  const confirmUnlink = () =>
    Alert.alert(players("profile.unlinkTitle"), players("profile.unlinkDescription", { name: player.name }), [
      { text: common("cancel"), style: "cancel" },
      {
        text: players("profile.unlinkConfirm"),
        style: "destructive",
        onPress: () => void change(() => unlinkPlayer(supabase!, playerId, userId!), "unlinkFailed"),
      },
    ]);
  const confirmDelete = () =>
    Alert.alert(players("profile.deleteTitle"), players("profile.deleteDescription", { name: player.name }), [
      { text: common("cancel"), style: "cancel" },
      {
        text: common("delete"),
        style: "destructive",
        onPress: () =>
          void change(() => deletePlayer(supabase!, playerId), "deleteFailed", () => {
            // Another screen opened meanwhile stays: going to the list would close it.
            if (navigation.isFocused()) router.dismissTo({ pathname: "/groups/[id]/players", params: { id } });
          }),
      },
    ]);

  return (
    <GroupScreen
      stale={state.stale || (record.status === "ready" && record.stale)}
      refreshing={eloLoad.refreshing || recordLoad.refreshing}
      refresh={refresh}
    >
      <Stack.Screen
        options={{
          title: player.name,
          ...headerActions(
            canEdit || canDelete ? (
              <>
                {canEdit && (
                  <HeaderAction
                    icon="pencil"
                    label={players("edit.title")}
                    onPress={() => router.push({ pathname: "/groups/[id]/players/[playerId]/edit", params: { id, playerId } })}
                  />
                )}
                {canDelete && (
                  <HeaderAction icon="trash" label={players("profile.deleteTitle")} onPress={confirmDelete} color={headerDanger} />
                )}
              </>
            ) : null,
          ),
        }}
      />
      {events ? (
        <PlayerCard player={player} matches={matches} events={events} />
      ) : (
        <>
          <Body>{t(record.status === "ready" ? "stats.failed" : "matches.failed")}</Body>
          <Action outline label={common("retry")} onPress={recordLoad.retry} />
        </>
      )}
      {player.userId !== null && <LinkedBadge />}
      <View style={styles.actions}>
        {canLink && <Action outline short icon="userCheck" label={players("profile.itsMe")} disabled={busy} onPress={link} />}
        {player.userId === null && !readOnly && <PlayerInvite group={data.group} player={player} />}
        {own && <Action outline short icon="unlink" label={players("profile.unlink")} disabled={busy} onPress={confirmUnlink} />}
        {failure && <ErrorText>{players(`profile.${failure}`)}</ErrorText>}
        <ShareCardButton
          primary
          card="player"
          groupId={id}
          params={{ player: player.id }}
          link={{ kind: "player", groupId: id, playerId: player.id }}
        />
      </View>
      {record.status === "ready" && (
        <>
          <Results player={player} matches={matches} />
          <WeekStreakCard matches={matches} timeZone={data.seasons.timezone} />
        </>
      )}
      <PlayerEloCard data={data} player={player} />
      {record.status === "ready" && (
        <>
          <WinRateAndPartner player={player} players={data.players} matches={matches} />
          <PlayerRivalries groupId={id} player={player} players={data.players} matches={matches} />
          {events && <Events events={events} />}
        </>
      )}
    </GroupScreen>
  );
}

function LinkedBadge() {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("players.profile");
  return (
    <View style={styles.badge}>
      <Icon name="userCheck" color={colors.text} size={12} />
      <Text style={styles.badgeText}>{t("linked")}</Text>
    </View>
  );
}

/** Partidos, Victorias and Derrotas. */
function Results({ player, matches }: { player: GroupPlayer; matches: Match[] }) {
  const styles = useStyles();
  const t = useTranslations("players.profile");
  const stats = calculatePlayerStats(player.id, matches);
  // Equal tiles in one row only have room for their labels up to the default text size.
  const wrap = useWindowDimensions().fontScale > 1;
  return (
    // The key draws the tiles again when the layout changes: back in equal ones, they'd keep their old widths.
    <View key={String(wrap)} style={[styles.tiles, wrap && styles.tilesWrapped]}>
      {[
        { label: t("matches"), value: matches.length },
        { label: t("wins"), value: stats.wins, won: true },
        { label: t("losses"), value: stats.losses },
      ].map(({ label, value, won }) => (
        <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={[styles.tile, wrap ? styles.tileWrapped : styles.tileEqual, won && styles.won]}>
          <Text style={[styles.tileValue, won && styles.wonValue]}>{value}</Text>
          <Text style={[styles.tileLabel, won && styles.wonLabel]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

function WinRateAndPartner({ player, players, matches }: { player: GroupPlayer; players: GroupPlayer[]; matches: Match[] }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const format = useFormatter();
  const t = useTranslations("players.profile");
  const common = useTranslations("common");
  const stacked = useStacked();
  const top = getPartnerStats(player.id, matches)[0];
  const partner = top && players.find((candidate) => candidate.id === top.partnerId);
  return (
    <>
      {matches.length > 0 && (
        <View style={[ui.card, styles.row]}>
          <WholeWords label={t("winRate")} style={styles.rowLabel} />
          <Text style={styles.winRate}>{format.number(calculatePlayerStats(player.id, matches).winRate, { style: "percent" })}</Text>
        </View>
      )}
      {top && (
        <View style={[ui.card, styles.row]}>
          <WholeWords label={t("topPartner")} style={styles.rowLabel} />
          <View style={[styles.partner, stacked && styles.partnerWrapped]}>
            <Avatar emoji={partner?.emoji ?? null} size="sm" />
            <WholeWords label={partner?.name ?? common("deletedPlayer")} style={styles.partnerName} />
            <Text style={styles.times}>{t("timesTogether", { count: top.matches })}</Text>
          </View>
        </View>
      )}
    </>
  );
}

/** How many times each event was recorded for the player, most repeated first. */
function Events({ events }: { events: MatchEvent[] }) {
  const styles = useStyles();
  const t = useTranslations("players.profile");
  const m = useMessage();
  const stacked = useStacked();
  const counts = new Map<MatchEventType, number>();
  for (const { type } of events) counts.set(type, (counts.get(type) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) return null;
  return (
    <View style={styles.section}>
      <WholeWords accessibilityRole="header" label={t("events")} style={styles.heading} />
      <View style={styles.grid}>
        {sorted.map(([type, count]) => {
          const { emoji, label } = getEventConfig(type);
          return (
            <View key={type} style={[styles.cell, stacked && styles.cellStacked]}>
              <View accessible accessibilityLabel={`${m(label)}: ${count}`} style={styles.event}>
                <Text style={styles.eventEmoji}>{emoji}</Text>
                <WholeWords label={m(label)} style={styles.eventName} numberOfLines={stacked ? undefined : 1} />
                <Text style={styles.count}>{count}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    badge: {
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minHeight: 24,
      paddingHorizontal: 8,
      borderRadius: 999,
      backgroundColor: colors.badge,
    },
    badgeText: { flexShrink: 1, color: colors.text, fontFamily: theme.font.mono, fontSize: 11 },
    actions: { gap: 12 },
    tiles: { flexDirection: "row", gap: 10 },
    tilesWrapped: { flexWrap: "wrap" },
    tileEqual: { flex: 1, minWidth: 0 },
    // As wide as its text; the ones that don't fit go to the next row.
    tileWrapped: { flexGrow: 1, maxWidth: "100%" },
    tile: {
      borderRadius: theme.radius,
      borderWidth: 3,
      borderColor: colors.line,
      backgroundColor: colors.surface,
      boxShadow: colors.shadow,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    tileValue: { color: colors.text, fontFamily: theme.font.heading, fontSize: 30, lineHeight: 38, fontVariant: ["tabular-nums"] },
    tileLabel: { color: colors.muted, fontFamily: theme.font.body, fontSize: 12.5, lineHeight: 18 },
    won: { backgroundColor: colors.won },
    wonValue: { color: colors.onWon },
    wonLabel: { color: colors.onWonMuted },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
    rowLabel: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    winRate: { color: colors.text, fontFamily: theme.font.heading, fontSize: 34, lineHeight: 40, fontVariant: ["tabular-nums"] },
    partner: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 8 },
    partnerWrapped: { flexWrap: "wrap" },
    partnerName: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    times: {
      overflow: "hidden",
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 2,
      color: colors.ink,
      backgroundColor: colors.sun,
      fontFamily: theme.font.mono,
      fontSize: 12,
    },
    section: { gap: 12 },
    heading: { paddingHorizontal: 4, color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30 },
    // Half-width cells with the gap as padding, so a last odd one keeps its width.
    grid: { flexDirection: "row", flexWrap: "wrap", margin: -4 },
    cell: { width: "50%", padding: 4 },
    cellStacked: { width: "100%" },
    event: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 12,
      borderRadius: theme.radius,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: colors.surface,
    },
    eventEmoji: { fontSize: 20, lineHeight: 26 },
    eventName: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.body, fontSize: 14 },
    count: {
      overflow: "hidden",
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 3,
      color: colors.text,
      backgroundColor: colors.badge,
      fontFamily: theme.font.mono,
      fontSize: 11,
    },
  }),
);
