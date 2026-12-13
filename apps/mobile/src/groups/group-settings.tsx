import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, RefreshControl, Share, StyleSheet, Text, View } from "react-native";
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
import { Action, Body, Card, ErrorText, Field, Heading, Screen, TextLink } from "../components/ui";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { webOrigin } from "../config/settings";
import { useMessage } from "../i18n/message";
import { theme } from "../theme";
import { GroupEmojiPicker } from "./emoji-picker";
import { announceGroupChange } from "./group-changes";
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
        <Body>{t("loading")}</Body>
      </Screen>
    );
  }
  if (state.status === "missing") {
    return (
      <Screen>
        <Body>{native("season.missingGroup")}</Body>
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
          tintColor={theme.color.accent}
          colors={[theme.color.accent]}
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
          <Text style={styles.headerEmoji} maxFontSizeMultiplier={1.5}>
            {group.emoji}
          </Text>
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
        {isAdmin && (
          <Action
            outline
            label={groupsT("regenerateCode")}
            disabled={!!busy}
            onPress={confirmRegenerate}
          />
        )}
      </Card>
      {!isAdmin && <Body muted>{t("adminOnly")}</Body>}
      <View style={styles.section}>
        <Body muted>{groupsT("members")}</Body>
        {members.map((member) => {
          const player = playerOf(member.userId);
          const memberName = player?.name ?? groupsT("unknownMember");
          return (
            <View key={member.userId} style={styles.member}>
              <View style={styles.memberRow}>
                <Text style={styles.memberEmoji} maxFontSizeMultiplier={1.5}>
                  {player?.emoji ?? "👤"}
                </Text>
                <View style={styles.memberName}>
                  <Body>
                    {memberName}
                    {member.userId === userId && ` ${groupsT("you")}`}
                  </Body>
                </View>
                {member.role === "admin" && <Text style={styles.badge}>{groupsT("admin")}</Text>}
              </View>
              {isAdmin && member.userId !== userId && (
                <View style={styles.memberActions}>
                  <View style={styles.memberAction}>
                    <Action
                      outline
                      label={groupsT(member.role === "admin" ? "memberActions.removeAdmin" : "memberActions.makeAdmin")}
                      disabled={!!busy}
                      onPress={() => void setRole(member.userId, member.role === "admin" ? "member" : "admin")}
                    />
                  </View>
                  <View style={styles.memberAction}>
                    <Action
                      outline
                      label={groupsT("memberActions.remove")}
                      disabled={!!busy}
                      onPress={() => confirmRemove(member.userId, memberName)}
                    />
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>
      {/* Above the buttons, so it shows where the person just tapped. */}
      {error === "deleteFailed" && <ErrorText>{t("deleteFailed")}</ErrorText>}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!busy }}
        disabled={!!busy}
        onPress={confirmLeave}
        style={({ pressed }) => [styles.leave, (pressed || !!busy) && styles.pressed]}
      >
        <Text style={styles.leaveText}>{busy === "leave" ? t("leaving") : groupsT("leaveGroup")}</Text>
      </Pressable>
      {isAdmin && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !!busy }}
          disabled={!!busy}
          onPress={confirmDelete}
          style={({ pressed }) => [styles.leave, (pressed || !!busy) && styles.pressed]}
        >
          <Text style={styles.leaveText}>{busy === "delete" ? t("deleting") : groupsT("deleteGroup")}</Text>
        </Pressable>
      )}
    </Screen>
  );
}

/** The group screen's way in to its settings. */
export function GroupSettingsLink({ groupId }: { groupId: string }) {
  const t = useTranslations("native.groupSettings");
  return (
    <TextLink
      label={t("open")}
      hint={t("openHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/settings", params: { id: groupId } })}
    />
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: theme.space.sm },
  headerEmoji: { fontSize: 48 },
  code: {
    color: theme.color.text,
    fontFamily: theme.font.heading,
    fontSize: 28,
    letterSpacing: 6,
    textAlign: "center",
  },
  section: { gap: theme.space.sm },
  member: {
    gap: theme.space.md,
    backgroundColor: theme.color.surface,
    borderColor: theme.color.border,
    borderWidth: 1,
    borderRadius: theme.radius,
    padding: theme.space.md,
  },
  memberRow: { flexDirection: "row", alignItems: "center", gap: theme.space.md },
  memberActions: { flexDirection: "row", gap: theme.space.sm },
  memberAction: { flex: 1 },
  memberEmoji: { fontSize: 22 },
  memberName: { flex: 1, minWidth: 0 },
  badge: {
    color: theme.color.accent,
    fontFamily: theme.font.heading,
    fontSize: 13,
    borderColor: theme.color.accent,
    borderWidth: 1,
    borderRadius: theme.radius,
    paddingHorizontal: theme.space.sm,
    paddingVertical: 2,
    overflow: "hidden",
  },
  leave: {
    borderColor: theme.color.danger,
    borderWidth: 1,
    borderRadius: theme.radius,
    padding: theme.space.md,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  leaveText: { color: theme.color.danger, fontFamily: theme.font.body, fontSize: 17 },
  pressed: { opacity: 0.75 },
});
