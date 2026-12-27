import { useEffect, useState } from "react";
import { BackHandler, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { getScheduledMatchAsMember, getScheduledMatchInvite, joinGroupByScheduledMatch, type ScheduledMatchInvite } from "@padelaso/data/queries";
import { inviteCodeFailure, invitePath, normalizeInviteCode } from "@padelaso/domain/invites";
import { cleanPlayerName, DEFAULT_PLAYER_EMOJI, playerNameProblem } from "@padelaso/domain/players";
import type { ScheduledMatchState } from "@padelaso/domain/scheduled-matches";
import { supabase } from "../../../auth/client";
import { useAuth } from "../../../auth/provider";
import { Ball } from "../../../components/ball";
import { Cover } from "../../../components/cover";
import { Action, Body, ErrorText, Heading, TextLink } from "../../../components/ui";
import { rememberGroup } from "../../../groups/active-group";
import { useMounted } from "../../../groups/use-mounted";
import { MATCH_DAY, MATCH_TIME, sentenceStart } from "../../../matches/phone-clock";
import { showOnHome } from "../../../matches/upcoming-matches";
import { theme, useColors } from "../../../theme";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

type Load =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "tooManyAttempts" }
  | { kind: "failed" }
  | { kind: "opening" }
  /** A member, for a match that was cancelled or already started. */
  | { kind: "closed"; state: Exclude<ScheduledMatchState, "open"> }
  | { kind: "ready"; match: ScheduledMatchInvite };

/**
 * A scheduled match's link (`/partido/CODE/MATCH`), as on the web: members go
 * to the match on Home; anyone else sees it, and one tap joins the group and
 * takes a spot (MAR-799). Only signed-in people reach it.
 */
export default function MatchInviteScreen() {
  const params = useLocalSearchParams<{ code?: string; matchId: string }>();
  const code = normalizeInviteCode(params.code ?? "");
  const { matchId } = params;
  const { controller, state } = useAuth();
  const user = state.session?.user;
  const userId = user?.id;
  const colors = useColors();
  const t = useTranslations();
  const format = useFormatter();
  const mounted = useMounted();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<"join.noLongerValid" | "join.joinFailed" | "invites.tooManyAttempts" | null>(null);

  // The link is cleared first, or Home would open it again.
  async function openHome(then?: Href) {
    await controller?.dismissPending();
    if (!mounted.current) return;
    router.replace("/");
    if (then) router.push(then);
  }

  useEffect(() => {
    if (!supabase || !userId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the link is read again when it or the user changes
      setLoad({ kind: "invalid" });
      return;
    }
    const client = supabase;
    let current = true;
    setLoad({ kind: "loading" });
    void (async () => {
      const member = await getScheduledMatchAsMember(client, matchId);
      if (!current) return;
      if (member) {
        rememberGroup(userId, member.groupId);
        if (member.state !== "open") return setLoad({ kind: "closed", state: member.state });
        showOnHome(matchId);
        setLoad({ kind: "opening" });
        return openHome();
      }
      const match = code ? await getScheduledMatchInvite(client, code, matchId) : null;
      if (current) setLoad(match ? { kind: "ready", match } : { kind: "invalid" });
    })().catch((cause: unknown) => {
      if (current) setLoad({ kind: inviteCodeFailure(cause) === "too-many-attempts" ? "tooManyAttempts" : "failed" });
    });
    return () => {
      current = false;
    };
    // openHome only reads refs and the stable controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, matchId, userId, attempt]);

  async function join() {
    if (!supabase || !code || !userId || joining) return;
    setJoining(true);
    setError(null);
    // Without a name that works, the app asks who they are.
    const name = String(user?.user_metadata?.full_name ?? "");
    try {
      const joined = await joinGroupByScheduledMatch(supabase, code, matchId, {
        name: playerNameProblem(name, []) ? null : cleanPlayerName(name),
        emoji: DEFAULT_PLAYER_EMOJI,
      });
      if (!mounted.current) return;
      if (joined) {
        const { group, playerId, spot } = joined;
        rememberGroup(userId, group.id);
        // Cancelled or started since the screen loaded: load it again, to say so.
        if (spot === "closed") setAttempt((value) => value + 1);
        else {
          showOnHome(matchId);
          // Full: Home offers the waiting list once they've said who they are.
          const ask = `/groups/${group.id}/who-are-you?home=1${spot === "free" ? `&match=${matchId}` : ""}` as Href;
          await openHome(playerId ? undefined : ask);
          return;
        }
      } else setError("join.noLongerValid");
    } catch (cause) {
      if (mounted.current) setError(inviteCodeFailure(cause) === "too-many-attempts" ? "invites.tooManyAttempts" : "join.joinFailed");
    }
    if (mounted.current) setJoining(false);
  }

  const leave = () => void openHome();
  // Android's back leaves the same way: a plain back would keep the link, and Home would open it again.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!joining) leave();
      return true;
    });
    return () => subscription.remove();
  });
  const back = <Action label={t("join.goToApp")} outline onPress={leave} />;

  if (load.kind === "loading" || load.kind === "opening")
    return (
      <Cover>
        <Ball size={96} />
        <Body>{t(load.kind === "opening" ? "join.button.opening" : "native.invite.loading")}</Body>
      </Cover>
    );

  if (load.kind === "failed")
    return (
      <Cover>
        <Ball size={96} />
        <Body>{t("native.invite.loadFailed")}</Body>
        <Action label={t("common.retry")} onPress={() => setAttempt((value) => value + 1)} />
        {back}
      </Cover>
    );

  if (load.kind === "invalid" || load.kind === "tooManyAttempts")
    return (
      <Cover>
        <Text style={styles.emoji} accessible={false}>🤔</Text>
        {load.kind === "invalid" ? (
          <View style={styles.copy}>
            <Heading>{t("join.invalid.title")}</Heading>
            <Body muted>{t("join.invalid.body")}</Body>
          </View>
        ) : (
          <Heading>{t("invites.tooManyAttempts")}</Heading>
        )}
        {back}
      </Cover>
    );

  if (load.kind === "closed")
    return (
      <Cover>
        <Ball size={96} />
        <Heading>{t(`join.match.${load.state}`)}</Heading>
        <Action label={t("join.goToApp")} onPress={leave} />
      </Cover>
    );

  const { group, startsAt, place, courtNumber, spotsLeft, state: matchState } = load.match;
  if (matchState !== "open")
    return (
      <Cover>
        <Ball size={96} />
        <View style={styles.copy}>
          <Heading>{t(`join.match.${matchState}`)}</Heading>
          <Body muted>{t("join.match.closedIntro", { group: group.name })}</Body>
        </View>
        {/* The invite screen clears the link itself. */}
        <Action label={t("join.button.idle")} onPress={() => router.replace(invitePath(code!) as Href)} />
        <TextLink label={t("groups.invite.notNow")} onPress={leave} />
      </Cover>
    );

  // The group's time: a new friend plays where the group does.
  const date = new Date(startsAt);
  const where = [place, courtNumber && t("matches.card.court", { number: courtNumber })].filter(Boolean).join(" · ");
  return (
    <Cover>
      <Ball size={96} />
      <View style={styles.copy}>
        <Body muted>{t("join.match.invited", { group: group.name })}</Body>
        <Heading>{sentenceStart(format.dateTime(date, { ...MATCH_DAY, timeZone: group.timezone }))}</Heading>
        <Text style={[styles.time, { backgroundColor: colors.sun, color: colors.ink }]}>
          {format.dateTime(date, { ...MATCH_TIME, timeZone: group.timezone })}
        </Text>
        {!!where && <Body>{where}</Body>}
        <Body>{spotsLeft > 0 ? t("matches.upcoming.spotsLeft", { count: spotsLeft }) : t("matches.upcoming.full")}</Body>
      </View>
      <Action
        label={t(joining ? "join.button.joining" : spotsLeft > 0 ? "matches.upcoming.signUp" : "join.button.idle")}
        disabled={joining}
        onPress={() => void join()}
      />
      <Body muted>{t(spotsLeft > 0 ? "join.match.spotIntro" : "join.match.fullIntro")}</Body>
      {error && <ErrorText>{t(error)}</ErrorText>}
      <TextLink label={t("groups.invite.notNow")} disabled={joining} onPress={leave} />
    </Cover>
  );
}

const styles = StyleSheet.create({
  emoji: { fontSize: 64, lineHeight: 76, textAlign: "center" },
  copy: { gap: 8 },
  time: { alignSelf: "center", overflow: "hidden", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 6, fontFamily: theme.font.mono, fontSize: 20 },
});
