import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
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
  joinGroupByCode,
  joinGroupByPlayerInvite,
  type GroupInvitePreview,
  type PlayerInvite,
} from "@padelaso/data/queries";
import { Action, Body, ErrorText, Heading, Screen } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useAuth } from "../../auth/provider";
import { useMessage } from "../../i18n/message";
import { useMounted } from "../../groups/use-mounted";

export { RouteError as ErrorBoundary } from "../../components/route-error";

type Load =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "tooManyAttempts" }
  | { kind: "failed" }
  | { kind: "member" }
  /** personal: the personal invite behind `?p=` while it still links its player (MAR-309). */
  | { kind: "ready"; preview: GroupInvitePreview; personal: PlayerInvite | null };

/**
 * An invite link (`/join/CODE`), as on the web: the group's emoji, name and
 * member count, then one «Unirme al grupo». A personal invite (`?p=TOKEN`)
 * names the player and joins already linked to them. Only signed-in people
 * reach it; opening the link never joins anyone by itself.
 */
export default function InviteScreen() {
  const { code: raw, p } = useLocalSearchParams<{ code: string; p?: string }>();
  const code = normalizeInviteCode(raw ?? "");
  const playerToken = normalizePlayerInviteToken(typeof p === "string" ? p : null);
  const { controller } = useAuth();
  const t = useTranslations("join");
  const native = useTranslations("native");
  const common = useTranslations("common");
  const invites = useTranslations("invites");
  const m = useMessage();
  const mounted = useMounted();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<"noLongerValid" | "joinFailed" | "tooManyAttempts" | null>(null);

  // The group opens over the account screen, so back returns there. The link
  // is cleared first, or the account screen would open this invite again.
  async function openGroup(id: string) {
    await controller?.dismissPending();
    if (!mounted.current) return;
    router.replace("/");
    router.push(`/groups/${id}`);
  }

  useEffect(() => {
    if (!supabase || !code) {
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
      .then(([preview, membership, personal]) => {
        if (abort.signal.aborted) return;
        if (membership.error) throw membership.error;
        const memberGroupId = (membership.data?.id as string | undefined) ?? null;
        if (memberGroupId) {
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
  }, [code, playerToken, attempt]);

  async function join() {
    if (!supabase || !code || joining) return;
    setJoining(true);
    setError(null);
    try {
      // The server adds the caller as a member, never an admin, and links the
      // personal invite's player while nobody else has taken it.
      const personal = load.kind === "ready" && load.personal && playerToken;
      const group = personal
        ? (await joinGroupByPlayerInvite(supabase, code, playerToken))?.group
        : await joinGroupByCode(supabase, code);
      if (!mounted.current) return;
      if (group) {
        await openGroup(group.id);
        return;
      }
      setError("noLongerValid");
    } catch (e) {
      if (mounted.current) setError(inviteCodeFailure(e) === "too-many-attempts" ? "tooManyAttempts" : "joinFailed");
    }
    if (mounted.current) setJoining(false);
  }

  const back = (
    <Action
      label={native("app.backToAccount")}
      outline
      disabled={joining}
      onPress={() => {
        void controller?.dismissPending().then(() => router.replace("/"));
      }}
    />
  );

  if (load.kind === "tooManyAttempts") {
    return (
      <Screen>
        <Text style={styles.emoji} accessible={false}>
          🤔
        </Text>
        <Heading>{invites("tooManyAttempts")}</Heading>
        {back}
      </Screen>
    );
  }

  if (load.kind === "invalid") {
    return (
      <Screen>
        <Text style={styles.emoji} accessible={false}>
          🤔
        </Text>
        <Heading>{t("invalid.title")}</Heading>
        <Body>{t("invalid.body")}</Body>
        {back}
      </Screen>
    );
  }

  if (load.kind === "failed") {
    return (
      <Screen>
        <Body>{native("invite.loadFailed")}</Body>
        <Action label={common("retry")} onPress={() => setAttempt((value) => value + 1)} />
        {back}
      </Screen>
    );
  }

  if (load.kind !== "ready") {
    return (
      <Screen>
        <Body>{load.kind === "member" ? t("button.opening") : native("invite.loading")}</Body>
      </Screen>
    );
  }

  const { preview, personal } = load;
  return (
    <Screen>
      <Text style={styles.emoji} accessible={false}>
        {preview.emoji}
      </Text>
      <Body muted>
        {personal
          ? personal.inviterName
            ? t("invitedAs", { inviter: personal.inviterName, group: preview.name, player: personal.playerName })
            : t("invitedAsNoInviter", { group: preview.name, player: personal.playerName })
          : t("invited")}
      </Body>
      <Heading>{preview.name}</Heading>
      <Body muted>{t("membersOnPadelaso", { members: m(memberCountLabel(preview.memberCount)) })}</Body>
      {error && <ErrorText>{error === "tooManyAttempts" ? invites("tooManyAttempts") : t(error)}</ErrorText>}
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
      {back}
    </Screen>
  );
}

const styles = StyleSheet.create({
  emoji: { fontSize: 64, lineHeight: 76 },
});
