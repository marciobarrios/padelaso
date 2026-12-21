import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, RefreshControl, Share, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import {
  deleteGroup,
  getGroupMembership,
  isGroupPermissionError,
  isLastAdminError,
  leaveGroup,
  listGroupPlayers,
  regenerateGroupInviteCode,
  removeGroupMember,
  setGroupMemberRole,
  updateGroupDetails,
  type GroupMembership,
  type GroupRole,
  type PlayerSummary,
} from "@padelaso/data/queries";
import { GROUP_NAME_MAX_LENGTH } from "@padelaso/domain/groups";
import { invitePath, inviteShareText, memberCountLabel } from "@padelaso/domain/invites";
import { Action, Body, LoadingStatus, MissingGroup, Card, ErrorText, Field, Heading, Screen } from "../components/ui";
import { Icon } from "../components/icon";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { webOrigin } from "../config/settings";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";
import { GroupEmojiPicker } from "./emoji-picker";
import { announceGroupChange } from "./group-changes";
import { inviteUrl } from "./invite-actions";
import { InviteQrSheet } from "./invite-qr-sheet";
import { useMounted } from "./use-mounted";

type Loaded = GroupMembership & { players: PlayerSummary[] };
type LoadState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "failed" }
  | { status: "ready"; data: Loaded };
type Failure = "nameRequired" | "notAdmin" | "saveFailed" | "regenerateFailed" | "leaveFailed" | "deleteFailed" | "lastAdmin" | "memberFailed";

/** Why a change failed: the database's refusal, or anything else (network, server). */
const failure = (error: unknown, otherwise: Failure): Failure =>
  isGroupPermissionError(error) ? "notAdmin" : otherwise;

/**
 * A group's settings, as on the web (MAR-375): its name and icon, the invite
 * code and its sharing, who belongs, and leaving. Only what the database lets
 * this person do is offered (admins: rename, new code, members' roles and
 * removal, MAR-396; deleting the group, MAR-397); it checks every change.
 */
export function GroupSettingsScreen({ id }: { id: string }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("native.groupSettings");
  const native = useTranslations("native");
  const groupsT = useTranslations("groups");
  const common = useTranslations("common");
  const m = useMessage();
  const mounted = useMounted();
  const userId = useAuth().state.session?.user.id;
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  // A refresh that failed keeps what was loaded on screen, and says so.
  const [stale, setStale] = useState(false);
  // Counts saved changes, so a read that started before one can't put old values (an old code) back.
  const changes = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [busy, setBusy] = useState<"save" | "regenerate" | "leave" | "delete" | "member" | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return null;
    const [membership, players] = await Promise.all([
      getGroupMembership(supabase, id),
      listGroupPlayers(supabase, id),
    ]);
    return membership ? { ...membership, players } : null;
  }, [id]);

  useEffect(() => {
    let current = true;
    const seen = changes.current;
    load()
      .then((data) => {
        if (!current || seen !== changes.current) return;
        setStale(false);
        setState(data ? { status: "ready", data } : { status: "missing" });
      })
      .catch(() => {
        if (!current) return;
        // Shown only while earlier data is on screen; a first load that fails shows «Reintentar».
        setStale(true);
        setState((previous) => (previous.status === "ready" ? previous : { status: "failed" }));
      })
      .finally(() => {
        if (current) setRefreshing(false);
      });
    return () => {
      current = false;
    };
  }, [load, attempt]);

  const reload = () => {
    setRefreshing(true);
    setAttempt((value) => value + 1);
  };

  if (state.status === "loading") {
    return (
      <Screen>
        <LoadingStatus label={t("loading")} />
      </Screen>
    );
  }
  if (state.status === "missing") {
    return (
      <Screen>
        <MissingGroup />
      </Screen>
    );
  }
  if (state.status === "failed") {
    return (
      <Screen>
        <Body>{t("failed")}</Body>
        <Action
          label={common("retry")}
          onPress={() => {
            setState({ status: "loading" });
            setAttempt((value) => value + 1);
          }}
        />
      </Screen>
    );
  }

  const { group, members, players } = state.data;
  const isAdmin = members.some((member) => member.userId === userId && member.role === "admin");
  const playerOf = (memberId: string) => players.find((player) => player.userId === memberId);
  const update = (change: Partial<Loaded>) =>
    setState((previous) => (previous.status === "ready" ? { status: "ready", data: { ...previous.data, ...change } } : previous));

  async function save() {
    if (busy || !supabase) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("nameRequired");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const saved = await updateGroupDetails(supabase, id, { name: trimmed, emoji });
      changes.current++;
      announceGroupChange(id);
      if (!mounted.current) return;
      update({ group: { ...group, name: saved.name, emoji: saved.emoji } });
      setEditing(false);
    } catch (cause) {
      if (mounted.current) setError(failure(cause, "saveFailed"));
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  async function regenerate() {
    if (busy || !supabase) return;
    setBusy("regenerate");
    setError(null);
    try {
      const inviteCode = await regenerateGroupInviteCode(supabase, id);
      changes.current++;
      if (mounted.current) update({ group: { ...group, inviteCode } });
    } catch (cause) {
      if (mounted.current) setError(failure(cause, "regenerateFailed"));
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  async function changeMember(change: (client: NonNullable<typeof supabase>) => Promise<void>) {
    if (busy || !supabase) return;
    setBusy("member");
    setError(null);
    try {
      await change(supabase);
    } catch (cause) {
      if (mounted.current) setError(isLastAdminError(cause) ? "lastAdmin" : failure(cause, "memberFailed"));
    } finally {
      // Refused or not, show the members as the database has them now.
      if (mounted.current) {
        setBusy(null);
        setAttempt((value) => value + 1);
      }
    }
  }

  const setRole = (memberId: string, role: GroupRole) =>
    changeMember((client) => setGroupMemberRole(client, id, memberId, role));

  const remove = (memberId: string) => changeMember((client) => removeGroupMember(client, id, memberId));

  async function leave() {
    if (busy || !supabase || !userId) return;
    setBusy("leave");
    setError(null);
    try {
      await leaveGroup(supabase, id, userId);
      // The group screen under this one finds it gone, even if this one was closed meanwhile.
      announceGroupChange(id);
      // The account screen reads the groups again and opens another one, if any.
      if (mounted.current) router.dismissTo("/");
    } catch {
      if (!mounted.current) return;
      setError("leaveFailed");
      setBusy(null);
    }
  }

  async function deleteTheGroup() {
    if (busy || !supabase) return;
    setBusy("delete");
    setError(null);
    try {
      await deleteGroup(supabase, id);
      // The group screen under this one finds it gone, even if this one was closed meanwhile.
      announceGroupChange(id);
      // The account screen reads the groups again and opens another one, if any.
      if (mounted.current) router.dismissTo("/");
    } catch (cause) {
      if (!mounted.current) return;
      const refused = failure(cause, "deleteFailed");
      setError(refused);
      setBusy(null);
      // Refused: no longer an admin, so show the group as the database has it now.
      if (refused === "notAdmin") setAttempt((value) => value + 1);
    }
  }

  function share() {
    const text = m(inviteShareText(group));
    const url = webOrigin && `${webOrigin}${invitePath(group.inviteCode)}`;
    const title = groupsT("invite.shareTitle", { name: group.name });
    // Builds without a web app (development, test) send the code itself.
    const message = url ? text : t("shareCode", { text, code: group.inviteCode });
    // iOS shares the link as its own item; Android shares one message.
    const content = !url
      ? { title, message }
      : Platform.OS === "ios"
        ? { title, message, url }
        : { title, message: `${message}\n${url}` };
    void Share.share(content).catch(() => {});
  }

  const confirmRegenerate = () =>
    Alert.alert(groupsT("regenerateCode"), t("regenerateConfirm"), [
      { text: common("cancel"), style: "cancel" },
      { text: groupsT("regenerateCode"), style: "destructive", onPress: () => void regenerate() },
    ]);
  const confirmRemove = (memberId: string, memberName: string) =>
    Alert.alert(
      groupsT("memberActions.remove"),
      groupsT("memberActions.removeConfirm", { name: memberName, group: group.name }),
      [
        { text: common("cancel"), style: "cancel" },
        { text: groupsT("memberActions.removeAction"), style: "destructive", onPress: () => void remove(memberId) },
      ],
    );
  const errorText = (value: Failure) =>
    value === "nameRequired"
      ? native("groupForm.nameRequired")
      : value === "lastAdmin"
        ? groupsT("memberActions.lastAdmin")
        : value === "memberFailed"
          ? groupsT("memberActions.failed")
          : t(value);
  const confirmLeave = () =>
    Alert.alert(groupsT("leaveGroup"), groupsT("leaveConfirm", { name: group.name }), [
      { text: common("cancel"), style: "cancel" },
      { text: groupsT("leaveAction"), style: "destructive", onPress: () => void leave() },
    ]);

  const confirmDelete = () =>
    Alert.alert(groupsT("deleteGroup"), groupsT("deleteConfirm", { name: group.name }), [
      { text: common("cancel"), style: "cancel" },
      { text: groupsT("deleteAction"), style: "destructive", onPress: () => void deleteTheGroup() },
    ]);

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={reload}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      {editing ? (
        <Card>
          <Field
            label={groupsT("namePlaceholder")}
            value={name}
            onChangeText={(value) => {
              setName(value);
              if (error === "nameRequired") setError(null);
            }}
            onSubmitEditing={() => void save()}
            maxLength={GROUP_NAME_MAX_LENGTH}
            autoFocus
            editable={!busy}
            returnKeyType="done"
          />
          <GroupEmojiPicker value={emoji} onChange={setEmoji} disabled={!!busy} />
          {error && error !== "deleteFailed" && <ErrorText>{errorText(error)}</ErrorText>}
          <Action
            label={busy === "save" ? t("saving") : groupsT("save")}
            disabled={!!busy}
            onPress={() => void save()}
          />
          <Action
            outline
            label={common("cancel")}
            disabled={!!busy}
            onPress={() => {
              setEditing(false);
              setError(null);
            }}
          />
        </Card>
      ) : (
        <View style={styles.header}>
          <Heading>{group.name}</Heading>
          <Body muted>{m(memberCountLabel(members.length))}</Body>
          {isAdmin && (
            <Action
              outline
              label={t("edit")}
              disabled={!!busy}
              onPress={() => {
                setName(group.name);
                setEmoji(group.emoji);
                setError(null);
                setEditing(true);
              }}
            />
          )}
        </View>
      )}
      {stale && <Body muted>{native("season.stale")}</Body>}
      {error && error !== "deleteFailed" && !editing && <ErrorText>{errorText(error)}</ErrorText>}
      <Card>
        <Body muted>{groupsT("inviteCode")}</Body>
        <Text selectable style={styles.code} accessibilityLabel={group.inviteCode.split("").join(" ")}>
          {group.inviteCode}
        </Text>
        <Action label={t("shareInvite")} disabled={!!busy} onPress={share} />
        <Action outline label={groupsT("invite.showQr")} disabled={!!busy} onPress={() => setQrOpen(true)} />
        <InviteQrSheet
          visible={qrOpen}
          group={group}
          url={inviteUrl(group.inviteCode)}
          hint={groupsT("invite.qrHint")}
          onClose={() => setQrOpen(false)}
        />
        {isAdmin && (
          <Action
            outline
            label={groupsT("regenerateCode")}
            disabled={!!busy}
            onPress={confirmRegenerate}
            // Any larger, «Regenerar» is wider than the button and breaks inside the word.
            maxFontSizeMultiplier={3}
          />
        )}
      </Card>
      {!isAdmin && <Body muted>{t("adminOnly")}</Body>}
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.membersTitle}>{groupsT("members").toUpperCase()}</Text>
        {members.map((member) => {
          const player = playerOf(member.userId);
          const memberName = player?.name ?? groupsT("unknownMember");
          return (
            <Card key={member.userId}>
              <View style={styles.memberRow}>
                <Text style={styles.memberEmoji} maxFontSizeMultiplier={1.5}>
                  {player?.emoji ?? "👤"}
                </Text>
                <View style={styles.memberInfo}>
                  <View style={styles.memberName}>
                    <Body>
                      {memberName}
                      {member.userId === userId && ` ${groupsT("you")}`}
                    </Body>
                  </View>
                  {member.role === "admin" && (
                    <View style={styles.badge}>
                      <Icon name="crown" size={12} color={colors.text} />
                      <Text style={styles.badgeText}>{groupsT("admin")}</Text>
                    </View>
                  )}
                </View>
              </View>
              {isAdmin && member.userId !== userId && (
                <View style={styles.memberActions}>
                  <Action
                    outline
                    short
                    inRow
                    label={groupsT(member.role === "admin" ? "memberActions.removeAdmin" : "memberActions.makeAdmin")}
                    disabled={!!busy}
                    onPress={() => void setRole(member.userId, member.role === "admin" ? "member" : "admin")}
                  />
                  <Action
                    outline
                    short
                    inRow
                    destructive
                    label={groupsT("memberActions.remove")}
                    disabled={!!busy}
                    onPress={() => confirmRemove(member.userId, memberName)}
                  />
                </View>
              )}
            </Card>
          );
        })}
      </View>
      {/* Above the buttons, so it shows where the person just tapped. */}
      {error === "deleteFailed" && <ErrorText>{t("deleteFailed")}</ErrorText>}
      <Action
        outline
        destructive
        icon="logOut"
        label={busy === "leave" ? t("leaving") : groupsT("leaveGroup")}
        disabled={!!busy}
        onPress={confirmLeave}
      />
      {isAdmin && (
        <Action
          outline
          destructive
          icon="trash"
          label={busy === "delete" ? t("deleting") : groupsT("deleteGroup")}
          disabled={!!busy}
          onPress={confirmDelete}
        />
      )}
    </Screen>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  header: { alignItems: "center", gap: theme.space.sm },
  code: {
    color: colors.text,
    fontFamily: theme.font.mono,
    fontSize: 26,
    letterSpacing: 7,
    textAlign: "center",
  },
  section: { gap: 12 },
  membersTitle: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 13, letterSpacing: 0.8 },
  memberRow: { flexDirection: "row", alignItems: "center", gap: theme.space.md },
  memberActions: { flexDirection: "row", flexWrap: "wrap", columnGap: theme.space.sm, rowGap: 12 },
  memberEmoji: { fontSize: 22 },
  // The badge goes under a name that doesn't fit beside it.
  memberInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: theme.space.md,
    rowGap: theme.space.xs,
  },
  // Not `flexShrink`: Yoga then starts the name at zero width, and the badge never wraps.
  memberName: { flexGrow: 1, maxWidth: "100%" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 24,
    paddingHorizontal: theme.space.sm,
    borderRadius: 24,
    backgroundColor: colors.badge,
  },
  badgeText: { color: colors.text, fontFamily: theme.font.mono, fontSize: 11 },
}));
