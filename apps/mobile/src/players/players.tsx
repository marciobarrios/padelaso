import { TabFrame } from "../components/tab-frame";
import { Avatar } from "../components/avatar";
import { Ball } from "../components/ball";
import { Icon } from "../components/icon";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import {
  createPlayerInvite,
  saveGroupPlayer,
  type GroupPlayer,
  type GroupSummary,
  type PlayerSaveFailure,
} from "@padelaso/data/queries";
import { personalInviteShareText, whatsAppShareUrl } from "@padelaso/domain/invites";
import { isSampleGroup } from "@padelaso/domain/groups";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH, canEditPlayer } from "@padelaso/domain/players";
import {
  Action,
  BackToAccount,
  Body,
  Card,
  ErrorText,
  Field,
  GroupNotReady,
  GroupScreen,
  Screen,
  useStyles as useUIStyles,
  WholeWords,
} from "../components/ui";
import { Sheet } from "../components/sheet";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { useGroupRoster } from "../competition/use-group-season";
import { PlayerEmojiPicker } from "../groups/emoji-picker";
import { InviteActions, inviteUrl, type InviteLink } from "../groups/invite-actions";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";

/**
 * A group's players, as on the web's Jugadores tab (MAR-376): each one's
 * avatar and name, «Cuenta vinculada» on your own, and a way to add one.
 */
export function PlayersScreen({ id }: { id: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const { state, refreshing, refresh, retry } = useGroupRoster(id);
  // A player added or renamed here: read again, so back shows it.
  useGroupChange(id, refresh);
  const t = useTranslations("native");
  const players = useTranslations("players");
  const userId = useAuth().state.session?.user.id;
  // Above the default text size, what follows a name goes under it when both don't fit.
  const wrap = useWindowDimensions().fontScale > 1;
  if (state.status !== "ready") {
    const status = <GroupNotReady state={state} retry={retry} loading={t("players.loading")} failed={t("players.failed")} />;
    return state.status === "missing" ? status : <TabFrame tab="players" id={id}>{status}</TabFrame>;
  }
  const { data } = state;
  return (
    <TabFrame tab="players" id={id} name={data.group.name}
      action={{ label: t("players.add"), onPress: () => router.push({ pathname: "/groups/[id]/players/new", params: { id } }) }}>
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      {data.players.length === 0 ? (
        <><Ball /><Body muted>{players("empty")}</Body></>
      ) : (
        <View style={styles.list}>
          {data.players.map((player) => {
            const mine = player.userId !== null && player.userId === userId;
            return (
              <Pressable
                key={player.id}
                accessibilityRole="button"
                accessibilityLabel={mine ? `${player.name}. ${players("profile.linked")}` : player.name}
                accessibilityHint={t("players.rowHint")}
                onPress={() =>
                  router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id, playerId: player.id } })
                }
                style={({ pressed }) => [ui.card, styles.row, mine && styles.mine, pressed && ui.pressed]}
              >
                <Avatar emoji={player.emoji} size="md" />
                <View style={[styles.rowText, wrap && styles.rowTextWrapped]}>
                  <View style={wrap ? styles.nameWrapped : styles.nameBeside}>
                    <WholeWords label={player.name} style={[styles.name, mine && styles.onSun]} />
                  </View>
                  {mine && (
                    <View style={styles.linked}>
                      <Icon name="userCheck" color={colors.ink} size={14} />
                      <Text style={styles.linkedText}>{players("profile.linked")}</Text>
                    </View>
                  )}
                  {/* Players nobody has linked yet: send their owner a personal invite, as on the web. */}
                  {player.userId === null && !isSampleGroup(id) && <PlayerInviteLink group={data.group} player={player} />}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </GroupScreen>
    </TabFrame>
  );
}

/** Adds a player to the group (no `playerId`) or edits one. */
export function PlayerFormScreen({ id, playerId }: { id: string; playerId?: string }) {
  const { state, retry } = useGroupRoster(id);
  const t = useTranslations("native");
  const copy = useTranslations("players");
  const userId = useAuth().state.session?.user.id;
  if (state.status !== "ready")
    return <GroupNotReady state={state} retry={retry} loading={t("players.loading")} failed={t("players.failed")} />;
  const { players } = state.data;
  if (!playerId) return <PlayerForm groupId={id} />;
  const player = players.find((candidate) => candidate.id === playerId);
  if (!player)
    return (
      <Screen>
        <Body>{t("elo.missingPlayer")}</Body>
        <BackToAccount />
      </Screen>
    );
  if (!canEditPlayer(player, userId))
    return (
      <Screen>
        <Body>{copy("notAllowed")}</Body>
      </Screen>
    );
  return <PlayerForm groupId={id} player={player} />;
}

function PlayerForm({ groupId, player }: { groupId: string; player?: GroupPlayer }) {
  const t = useTranslations("native.players");
  const copy = useTranslations("players");
  const common = useTranslations("common");
  const userId = useAuth().state.session?.user.id;
  const mounted = useMounted();
  const [name, setName] = useState(player?.name ?? "");
  const [emoji, setEmoji] = useState(player?.emoji ?? DEFAULT_PLAYER_EMOJI);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PlayerSaveFailure | null>(null);

  async function submit() {
    if (busy || !supabase || !userId) return;
    setBusy(true);
    setError(null);
    const failure = await saveGroupPlayer(supabase, { groupId, userId, player, name, emoji });
    if (!failure) {
      // The list, the player card and the group screen read again, even if this one was closed meanwhile.
      announceGroupChange(groupId);
      if (mounted.current) router.back();
      return;
    }
    if (!mounted.current) return;
    setError(failure);
    setBusy(false);
  }

  return (
    <Screen>
      <Card>
        <Field
          label={copy("namePlaceholder")}
          value={name}
          onChangeText={(value) => {
            setName(value);
            if (error) setError(null);
          }}
          onSubmitEditing={() => void submit()}
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus
          editable={!busy}
          returnKeyType="done"
        />
        <PlayerEmojiPicker value={emoji} onChange={setEmoji} disabled={busy} />
        {error && <ErrorText>{copy(error, { max: PLAYER_NAME_MAX_LENGTH })}</ErrorText>}
        <Action
          label={busy ? t(player ? "saving" : "creating") : player ? copy("edit.save") : copy("create.submit")}
          disabled={busy}
          onPress={() => void submit()}
        />
        <Action outline label={common("cancel")} disabled={busy} onPress={() => router.back()} />
      </Card>
    </Screen>
  );
}

/**
 * «Invitar a Juan» (MAR-411): one button on the card (MAR-631); its sheet has
 * WhatsApp and the other ways to send the link. Whoever joins with the link is
 * linked to this player. The token is made on a tap in the sheet, not on
 * render, so opening a card writes nothing; the server gives the same link
 * again while the group's code stays the same.
 */
export function PlayerInvite({ group, player }: { group: GroupSummary; player: GroupPlayer }) {
  const styles = useStyles();
  const t = useTranslations("players.invite");
  const m = useMessage();
  const [open, setOpen] = useState(false);

  async function link(): Promise<InviteLink> {
    if (!supabase) throw new Error("Supabase is not configured");
    // Asked on every tap: the link follows a code regenerated since the card opened.
    const { token, inviteCode } = await createPlayerInvite(supabase, player.id);
    return { url: inviteUrl(inviteCode, token), text: m(personalInviteShareText(group, player.name)) };
  }

  const label = t("button", { name: player.name });
  return (
    <>
      <Action outline short icon="userPlus" label={label} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <View style={styles.inviteActions}>
          <InviteActions
            group={group}
            link={link}
            qrHint={t("qrHint", { name: player.name })}
            failed={t("failed")}
          />
        </View>
      </Sheet>
    </>
  );
}

/**
 * «INVITAR ↗» in a player's row: opens WhatsApp with their personal invite. The
 * row has no room for an error line, so the link says it in red instead.
 */
function PlayerInviteLink({ group, player }: { group: GroupSummary; player: GroupPlayer }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("players.invite");
  const m = useMessage();
  const mounted = useMounted();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function invite() {
    if (busy || !supabase) return;
    setBusy(true);
    setFailed(false);
    try {
      const { token, inviteCode } = await createPlayerInvite(supabase, player.id);
      await Linking.openURL(whatsAppShareUrl(m(personalInviteShareText(group, player.name)), inviteUrl(inviteCode, token)));
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const label = failed ? t("failed") : t("whatsapp", { name: player.name });
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={() => void invite()}
      hitSlop={8}
      style={({ pressed }) => [styles.invite, (pressed || busy) && styles.invitePressed]}
    >
      <Text style={[styles.inviteText, failed && styles.inviteFailed]}>{t("short")}</Text>
      <Icon name="arrowUpRight" color={failed ? colors.danger : colors.courtText} size={14} strokeWidth={2.5} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  list: { gap: 12 },
  mine: { backgroundColor: colors.sun, borderColor: colors.ink, boxShadow: colors.shadow },
  onSun: { color: colors.ink },
  row: { borderWidth: 2, boxShadow: "none", paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: theme.space.md, minHeight: 56 },
  rowText: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", columnGap: theme.space.md, rowGap: theme.space.xs },
  rowTextWrapped: { flexWrap: "wrap" },
  nameBeside: { flex: 1, minWidth: 0 },
  // Not `flexShrink`: Yoga then starts the name at zero width, and what follows it never wraps.
  nameWrapped: { flexGrow: 1, maxWidth: "100%" },
  linked: {
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: "white",
  },
  linkedText: { flexShrink: 1, color: colors.ink, fontFamily: theme.font.mono, fontSize: 11 },
  inviteActions: { gap: 12 },
  invite: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 4 },
  invitePressed: { opacity: 0.5 },
  inviteText: { color: colors.courtText, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.9, textTransform: "uppercase" },
  inviteFailed: { color: colors.danger },
  name: { color: colors.text, fontFamily: theme.font.bold, fontSize: 17, lineHeight: 24 },
}));
