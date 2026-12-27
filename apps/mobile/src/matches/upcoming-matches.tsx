import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View, type HostInstance } from "react-native";
import { router } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { dropOutOfMatch, getGroupMembership, listUpcomingMatches, signUpForMatch, type GroupPlayer } from "@padelaso/data/queries";
import { scheduledMatchPath, whatsAppShareUrl } from "@padelaso/domain/invites";
import { withSignUps } from "@padelaso/domain/scheduled-matches";
import type { ScheduledMatch } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Avatar } from "../components/avatar";
import { Icon } from "../components/icon";
import { Action, Card, ErrorText, useKeepAtTop, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useGroupChange } from "../groups/group-changes";
import { appLink } from "../groups/invite-actions";
import { theme, themedStyles, useColors } from "../theme";
import { NotificationPrompt } from "../notifications/notification-prompt";
import { inBackground, reportWriteFailure, settled } from "../writes/background";
import { MATCH_DAY, MATCH_TIME, phoneTimeZone, sentenceStart, useHasStarted } from "./phone-clock";

type Group = { id: string; name: string; emoji: string; timezone: string };

/** The match a link brought the user to: Home scrolls to it once. */
let linkedMatch: string | null = null;
export function showOnHome(matchId: string) {
  linkedMatch = matchId;
}

/**
 * Inicio's scheduled matches, as on the web: who's coming, signing up, and
 * proposing the next one (MAR-799). Once a match starts, its card asks for the
 * result. Hidden until read, or until that fails; pulling Inicio down reads it again.
 */
export function UpcomingMatches({
  group,
  players,
  userId,
  played,
  revision,
  onUnknownPlayer,
}: {
  group: Group;
  players: ReadonlyMap<string, GroupPlayer>;
  userId: string;
  /** The group has recorded a match. */
  played: boolean;
  /** A new value reads the matches again. */
  revision: number;
  /** Someone who joined after the players were read signed up. */
  onUnknownPlayer: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations("matches.upcoming");
  const [matches, setMatches] = useState<ScheduledMatch[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [membership, setMembership] = useState<Awaited<ReturnType<typeof getGroupMembership>>>(null);
  const me = [...players.values()].find((player) => player.userId === userId)?.id;

  // Only the latest read counts, and a sign-up makes the ones in flight old.
  const latest = useRef(0);
  const read = useCallback(() => {
    const client = supabase;
    if (!client) return;
    const request = ++latest.current;
    settled()
      .then(() => Promise.all([listUpcomingMatches(client, group.id), getGroupMembership(client, group.id)]))
      .then(([upcoming, members]) => {
        if (request !== latest.current) return;
        setMatches(upcoming);
        setMembership(members);
        setFailed(false);
      })
      // What was read before stays; Inicio shows the rest.
      .catch(() => {
        if (request === latest.current) setFailed(true);
      });
  }, [group.id]);
  useEffect(() => read(), [read, revision]);
  // A result recorded in the background can land after that read.
  useGroupChange(group.id, read);

  const unknown = (matches ?? []).flatMap((match) => [...match.players, ...match.waiting]).filter((id) => !players.has(id)).join();
  const refreshPlayers = useRef(onUnknownPlayer);
  useEffect(() => {
    refreshPlayers.current = onUnknownPlayer;
  });
  useEffect(() => {
    if (unknown) refreshPlayers.current();
  }, [unknown]);

  const loaded = matches && membership;
  if (!loaded && !failed) return null;

  const isAdmin = !!membership?.members.some((member) => member.userId === userId && member.role === "admin");
  const signUp = (match: ScheduledMatch, signedUp: boolean) => {
    const client = supabase;
    if (!client) return;
    if (!me) {
      router.push({ pathname: "/groups/[id]/who-are-you", params: { id: group.id, home: "1", match: match.id } });
      return;
    }
    latest.current++;
    const others = [...match.players, ...match.waiting].filter((id) => id !== me);
    setMatches((current) => current && current.map((item) => (item.id === match.id ? withSignUps(item, signedUp ? [...others, me] : others) : item)));
    void inBackground(() => (signedUp ? signUpForMatch : dropOutOfMatch)(client, match.id, me))
      .catch(() => reportWriteFailure())
      .then(read);
  };

  return (
    <>
      {/* Once there is something to hear about. */}
      {loaded && (played || matches.length > 0) && <NotificationPrompt />}
      <View style={styles.section}>
        {(!loaded || matches.length > 0) && <WholeWords accessibilityRole="header" label={t("title")} style={styles.title} />}
        {!loaded && <ErrorText>{t("loadFailed")}</ErrorText>}
        {loaded && matches.map((match) => (
          <UpcomingMatchCard
            key={match.id}
            match={match}
            group={group}
            inviteCode={membership.group.inviteCode}
            players={players}
            me={me}
            canManage={isAdmin || match.createdBy === userId}
            onSignUp={(signedUp) => signUp(match, signedUp)}
          />
        ))}
        <Action
          outline
          icon="calendarPlus"
          label={t("propose")}
          onPress={() => router.push({ pathname: "/groups/[id]/schedule", params: { id: group.id } })}
        />
      </View>
    </>
  );
}

function UpcomingMatchCard({
  match,
  group,
  inviteCode,
  players,
  me,
  canManage,
  onSignUp,
}: {
  match: ScheduledMatch;
  group: Group;
  inviteCode: string;
  players: ReadonlyMap<string, GroupPlayer>;
  me: string | undefined;
  canManage: boolean;
  onSignUp: (signedUp: boolean) => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const stacked = useStacked();
  const t = useTranslations("matches.upcoming");
  const card = useTranslations("matches.card");
  const invite = useTranslations("groups.invite");
  const format = useFormatter();
  const view = useRef<HostInstance>(null);
  const keepAtTop = useKeepAtTop();
  useEffect(() => {
    if (linkedMatch !== match.id) return;
    linkedMatch = null;
    return keepAtTop?.(view.current);
  }, [match.id, keepAtTop]);
  const hasStarted = useHasStarted(match.startsAt);
  const startsAt = new Date(match.startsAt);
  const timeZone = phoneTimeZone();
  const day = format.dateTime(startsAt, { ...MATCH_DAY, timeZone });
  const where = [match.place, match.courtNumber && card("court", { number: match.courtNumber })].filter(Boolean).join(" · ");
  const isIn = !!me && match.players.includes(me);
  const waitingPlace = me ? match.waiting.indexOf(me) + 1 : 0;

  function share() {
    // The group's time, whatever the sender's: it is read where the match is played.
    const text = t("shareText", {
      name: group.name,
      emoji: group.emoji,
      day: format.dateTime(startsAt, { ...MATCH_DAY, timeZone: group.timezone }),
      time: format.dateTime(startsAt, { ...MATCH_TIME, timeZone: group.timezone }),
    });
    void Linking.openURL(whatsAppShareUrl(text, appLink(scheduledMatchPath(inviteCode, match.id)))).catch(() => {});
  }

  return (
    <View ref={view} collapsable={false}>
      <Card>
        <View style={[styles.top, stacked && styles.stacked]}>
          <View style={!stacked && styles.when}>
            <WholeWords accessibilityRole="header" label={sentenceStart(day)} style={styles.day} />
            {!!where && <Text style={[ui.body, ui.muted, styles.small]}>{where}</Text>}
          </View>
          <View style={styles.corner}>
            <Text style={styles.time}>{format.dateTime(startsAt, { ...MATCH_TIME, timeZone })}</Text>
            {canManage && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("editMatch", { day })}
                onPress={() => router.push({ pathname: "/groups/[id]/schedule", params: { id: match.groupId, match: match.id } })}
                style={({ pressed }) => [styles.edit, pressed && ui.pressed]}
              >
                <Icon name="pencil" color={colors.text} size={18} />
              </Pressable>
            )}
          </View>
        </View>

        <PlayerRow ids={match.players} players={players} label={t("playing")} />
        {hasStarted ? (
          <Action
            label={t("recordResult")}
            onPress={() => router.push({ pathname: "/groups/[id]/matches/new", params: { id: match.groupId, scheduled: match.id } })}
          />
        ) : (
          <>
            <Text style={styles.status}>{match.spotsLeft > 0 ? t("spotsLeft", { count: match.spotsLeft }) : t("full")}</Text>
            {match.waiting.length > 0 && (
              <View style={styles.waiting}>
                <Text style={[ui.body, ui.muted, styles.small]}>{t("waiting")}</Text>
                <PlayerRow ids={match.waiting} players={players} label={t("waiting")} />
              </View>
            )}
            {isIn || waitingPlace > 0 ? (
              <View style={[styles.mine, stacked && styles.stacked]}>
                <View style={[styles.mineStatus, !stacked && styles.when]} accessible accessibilityLiveRegion="polite">
                  <Icon name={isIn ? "check" : "hourglass"} color={colors.text} size={16} />
                  <Text style={[styles.status, styles.shrink]}>{isIn ? t("youAreIn") : t("youAreWaiting", { place: waitingPlace })}</Text>
                </View>
                <Action outline short label={isIn ? t("dropOut") : t("leaveWaiting")} onPress={() => onSignUp(false)} />
              </View>
            ) : (
              <Action label={match.spotsLeft > 0 ? t("signUp") : t("joinWaiting")} onPress={() => onSignUp(true)} />
            )}
            <Action outline icon="messageCircle" label={invite("whatsapp")} onPress={share} />
          </>
        )}
      </Card>
    </View>
  );
}

function PlayerRow({ ids, players, label }: { ids: string[]; players: ReadonlyMap<string, GroupPlayer>; label: string }) {
  const styles = useStyles();
  const known = ids.flatMap((id) => players.get(id) ?? []);
  if (known.length === 0) return null;
  return (
    <View accessible accessibilityLabel={`${label}: ${known.map((player) => player.name).join(", ")}`} style={styles.players}>
      {known.map((player) => (
        <View key={player.id} style={styles.player}>
          <Avatar emoji={player.emoji} size="sm" />
          <Text numberOfLines={1} style={[styles.name, styles.shrink]}>{player.name}</Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    section: { gap: theme.space.md },
    title: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
    top: { flexDirection: "row", alignItems: "flex-start", gap: theme.space.sm },
    stacked: { flexDirection: "column", alignItems: "stretch" },
    when: { flex: 1, minWidth: 0 },
    day: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20, lineHeight: 26 },
    small: { fontSize: 14, lineHeight: 20 },
    corner: { flexDirection: "row", alignItems: "center", gap: theme.space.xs },
    time: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 14,
      overflow: "hidden",
      backgroundColor: colors.sun,
      color: colors.ink,
      fontFamily: theme.font.mono,
      fontSize: 14,
    },
    edit: { width: 44, height: 44, marginVertical: -8, marginRight: -8, alignItems: "center", justifyContent: "center" },
    players: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: theme.space.sm },
    player: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
    name: { color: colors.text, fontFamily: theme.font.semibold, fontSize: 16, lineHeight: 22 },
    shrink: { flexShrink: 1 },
    status: { color: colors.text, fontFamily: theme.font.semibold, fontSize: 14, lineHeight: 20 },
    waiting: { gap: theme.space.sm, borderTopWidth: 2, borderStyle: "dashed", borderColor: colors.border, paddingTop: 12 },
    mine: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
    mineStatus: { flexDirection: "row", alignItems: "center", gap: 6 },
  }),
);
