import { Ball } from "../../components/ball";
import { useEffect, useState } from "react";
import { BackHandler, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import {
  inviteCodeFailure,
  memberCountLabel,
  normalizeInviteCode,
  normalizePlayerInviteToken,
} from "@padelaso/domain/invites";
import {
  getGroupInvitePreview,
  getPlayerInvite,
  hasPlayerInGroup,
  joinGroupByCode,
  joinGroupByPlayerInvite,
  type GroupInvitePreview,
  type PlayerInvite,
} from "@padelaso/data/queries";
import { Cover } from "../../components/cover";
import { Action, Body, ErrorText, Heading, TextLink } from "../../components/ui";
import { supabase } from "../../auth/client";
import { linkedHref } from "../../auth/links";
import { useAuth } from "../../auth/provider";
import { useMessage } from "../../i18n/message";
import { announceGroupChange } from "../../groups/group-changes";
import { useMounted } from "../../groups/use-mounted";

export { RouteError as ErrorBoundary } from "../../components/route-error";

type Load =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "tooManyAttempts" }
  | { kind: "failed" }
  | { kind: "member" }
  /** personal: the personal invite behind `?p=` while it still links its player (MAR-309). */
  | { kind: "ready"; preview: GroupInvitePreview; personal: PlayerInvite | null }
  /** A member with no player here: the link offers its player instead of opening the group (MAR-641). */
  | { kind: "claim"; preview: GroupInvitePreview; personal: PlayerInvite; groupId: string };

/**
 * An invite link (`/join/CODE`), as on the web: the group's name and
 * member count, then one «Unirme al grupo». A personal invite (`?p=TOKEN`)
 * names the player and joins already linked to them; a member without a player
 * claims it instead. Only signed-in people reach it; opening the link never
 * joins or links anyone by itself.
 */
export default function InviteScreen() {
  const { code: raw, p } = useLocalSearchParams<{ code: string; p?: string }>();
  const code = normalizeInviteCode(raw ?? "");
  const playerToken = normalizePlayerInviteToken(typeof p === "string" ? p : null);
  const { controller, state } = useAuth();
  const userId = state.session?.user.id;
  const t = useTranslations("join");
  const native = useTranslations("native");
  const common = useTranslations("common");
  const invites = useTranslations("invites");
  const groups = useTranslations("groups.invite");
  const m = useMessage();
  const mounted = useMounted();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<"noLongerValid" | "joinFailed" | "who.failed" | "tooManyAttempts" | null>(null);

  // The group, or «¿Quién eres?» before it, opens over the account screen, so
  // back returns there. The link is cleared first, or the account screen would
  // open this invite again.
  async function openGroup(id: string, { ask = false } = {}) {
    await controller?.dismissPending();
    if (!mounted.current) return;
    router.replace("/");
    router.push(linkedHref(ask ? `/groups/${id}/who-are-you` : `/groups/${id}`) as Href);
  }

  useEffect(() => {
    if (!supabase || !code || !userId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the link is read again when it or the user changes
      setLoad({ kind: "invalid" });
      return;
    }
    const client = supabase;
    const abort = new AbortController();
    setLoad({ kind: "loading" });
    void Promise.all([
      getGroupInvitePreview(client, code),
      // RLS returns a group's row only to its members: a row means "already joined".
      client.from("groups").select("id").eq("invite_code", code).abortSignal(abort.signal).maybeSingle(),
      // A token that no longer links anyone leaves a plain group invite.
      playerToken ? getPlayerInvite(client, code, playerToken) : null,
    ])
      .then(async ([preview, membership, personal]) => {
        if (abort.signal.aborted) return;
        if (membership.error) throw membership.error;
        const memberGroupId = (membership.data?.id as string | undefined) ?? null;
        if (memberGroupId) {
          if (preview && personal && !(await hasPlayerInGroup(client, memberGroupId, userId))) {
            if (!abort.signal.aborted) setLoad({ kind: "claim", preview, personal, groupId: memberGroupId });
            return;
          }
          if (abort.signal.aborted) return;
          setLoad({ kind: "member" });
          void openGroup(memberGroupId);
        } else setLoad(preview ? { kind: "ready", preview, personal } : { kind: "invalid" });
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        setLoad({ kind: inviteCodeFailure(e) === "too-many-attempts" ? "tooManyAttempts" : "failed" });
      });
    return () => abort.abort();
    // openGroup only reads refs and the stable controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, playerToken, userId, attempt]);

  async function join() {
    if (!supabase || !code || joining) return;
    setJoining(true);
    setError(null);
    try {
      // The server adds the caller as a member, never an admin, and links the
      // personal invite's player while nobody else has taken it.
      const personal = (load.kind === "ready" || load.kind === "claim") && load.personal && playerToken;
      const joined = personal ? await joinGroupByPlayerInvite(supabase, code, playerToken) : null;
      const group = personal ? joined?.group : await joinGroupByCode(supabase, code);
      if (!mounted.current) return;
      if (group) {
        if (joined?.linkedPlayerId) announceGroupChange(group.id);
        // Linked already: no «¿Quién eres?». A plain join, or a player taken meanwhile: ask.
        await openGroup(group.id, { ask: !joined?.linkedPlayerId });
        return;
      }
      setError("noLongerValid");
    } catch (e) {
      if (mounted.current) setError(inviteCodeFailure(e) === "too-many-attempts" ? "tooManyAttempts" : load.kind === "claim" ? "who.failed" : "joinFailed");
    }
    if (mounted.current) setJoining(false);
  }

  const leave = () => {
    void controller?.dismissPending().then(() => router.replace("/"));
  };
  // Android's back leaves the same way: a plain back would keep the link, and the account screen would reopen it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!joining) leave();
      return true;
    });
    return () => subscription.remove();
  });
  const back = <Action label={t("goToApp")} outline onPress={leave} />;

  if (load.kind === "tooManyAttempts" || load.kind === "invalid") {
    return (
      <Cover>
        <Text style={styles.emoji} accessible={false}>
          🤔
        </Text>
        {load.kind === "invalid" ? (
          <View style={styles.copy}>
            <Heading>{t("invalid.title")}</Heading>
            <Body muted>{t("invalid.body")}</Body>
          </View>
        ) : (
          <Heading>{invites("tooManyAttempts")}</Heading>
        )}
        {back}
      </Cover>
    );
  }

  if (load.kind === "failed") {
    return (
      <Cover>
        <Ball size={96} />
        <Body>{native("invite.loadFailed")}</Body>
        <Action label={common("retry")} onPress={() => setAttempt((value) => value + 1)} />
        {back}
      </Cover>
    );
  }

  if (load.kind === "loading" || load.kind === "member") {
    return (
      <Cover>
        <Ball size={96} />
        <Body>{load.kind === "member" ? t("button.opening") : native("invite.loading")}</Body>
      </Cover>
    );
  }

  if (load.kind === "claim") {
    const { preview, personal, groupId } = load;
    return (
      <Cover>
        <Ball size={96} />
        <View style={styles.copy}>
          <Body muted>{t("alreadyMember")}</Body>
          <Heading>{preview.name}</Heading>
          <Body muted>{t("claimIntro", { player: personal.playerName })}</Body>
        </View>
        <Action
          label={joining ? t("who.linking") : t("button.claim", { player: personal.playerName })}
          disabled={joining}
          onPress={() => void join()}
        />
        {error && <ErrorText>{error === "tooManyAttempts" ? invites("tooManyAttempts") : t(error)}</ErrorText>}
        <TextLink label={t("who.later")} disabled={joining} onPress={() => void openGroup(groupId)} />
      </Cover>
    );
  }

  const { preview, personal } = load;
  return (
    <Cover>
      <Ball size={96} />
      <View style={styles.copy}>
        <Body muted>
          {personal
            ? personal.inviterName
              ? t("invitedAs", { inviter: personal.inviterName, group: preview.name, player: personal.playerName })
              : t("invitedAsNoInviter", { group: preview.name, player: personal.playerName })
            : t("invited")}
        </Body>
        <Heading>{preview.name}</Heading>
        <Body muted>{t("membersOnPadelaso", { members: m(memberCountLabel(preview.memberCount)) })}</Body>
      </View>
      <Action
        label={
          joining
            ? t("button.joining")
            : personal
              ? t("button.idleAs", { player: personal.playerName })
              : t("button.idle")
        }
        disabled={joining}
        onPress={() => void join()}
      />
      {error && <ErrorText>{error === "tooManyAttempts" ? invites("tooManyAttempts") : t(error)}</ErrorText>}
      <TextLink label={groups("notNow")} disabled={joining} onPress={leave} />
    </Cover>
  );
}

const styles = StyleSheet.create({
  emoji: { fontSize: 64, lineHeight: 76, textAlign: "center" },
  copy: { gap: 8 },
});
