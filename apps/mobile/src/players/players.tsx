import { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import {
  createPlayerInvite,
  saveGroupPlayer,
  type GroupPlayer,
  type GroupSummary,
  type PlayerSaveFailure,
} from "@padelaso/data/queries";
import { personalInviteShareText } from "@padelaso/domain/invites";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH, canEditPlayer } from "@padelaso/domain/players";
import { Action, Body, Card, ErrorText, Field, Heading, Screen, TextLink, styles as ui } from "../components/ui";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { useGroupRoster, type GroupLoadState, type GroupRosterData } from "../competition/use-group-season";
import { PlayerEmojiPicker } from "../groups/emoji-picker";
import { InviteActions, inviteUrl, type InviteLink } from "../groups/invite-actions";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { useMessage } from "../i18n/message";
import { theme } from "../theme";

/** Which account a player is linked to, as the players list and its card say it. */
function useAccountLine() {
  const t = useTranslations("native.players");
  const userId = useAuth().state.session?.user.id;
  return (player: Pick<GroupPlayer, "userId">) =>
    player.userId === null ? t("unlinked") : player.userId === userId ? t("linkedToYou") : t("linkedToAccount");
}

function NotReady({ state, retry }: { state: GroupLoadState<GroupRosterData>; retry: () => void }) {
  const t = useTranslations("native");
  const common = useTranslations("common");
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{t("players.loading")}</Body>
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Body>{t("season.missingGroup")}</Body>
      </Screen>
    );
  return (
    <Screen>
      <Body>{t("players.failed")}</Body>
      <Action label={common("retry")} onPress={retry} />
    </Screen>
  );
}

/**
 * A group's players, as on the web's Jugadores tab (MAR-376): each one's
 * avatar, name and whether an account is linked, and a way to add one.
 */
export function PlayersScreen({ id }: { id: string }) {
  const { state, refreshing, refresh, retry } = useGroupRoster(id);
  // A player added or renamed here: read again, so back shows it.
  useGroupChange(id, refresh);
  const t = useTranslations("native");
  const players = useTranslations("players");
  const season = useTranslations("native.season");
  const accountLine = useAccountLine();
  if (state.status !== "ready") return <NotReady state={state} retry={retry} />;
  const { data } = state;
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={theme.color.accent}
          colors={[theme.color.accent]}
        />
      }
    >
      {state.stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{season("stale")}</Body>
        </View>
      )}
      <Action
        label={t("players.add")}
        onPress={() => router.push({ pathname: "/groups/[id]/players/new", params: { id } })}
      />
      {data.players.length === 0 ? (
        <Body muted>{players("empty")}</Body>
      ) : (
        <View style={styles.list}>
          {data.players.map((player) => (
            <Pressable
              key={player.id}
              accessibilityRole="button"
              accessibilityLabel={`${player.name}. ${accountLine(player)}`}
              accessibilityHint={t("players.rowHint")}
              onPress={() =>
                router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id, playerId: player.id } })
              }
              style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
            >
              <Text style={styles.emoji} maxFontSizeMultiplier={1.5}>
                {player.emoji}
              </Text>
              <View style={styles.middle}>
                <Text style={styles.name}>{player.name}</Text>
                <Text style={styles.detail}>{accountLine(player)}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}

/** Adds a player to the group (no `playerId`) or edits one. */
export function PlayerFormScreen({ id, playerId }: { id: string; playerId?: string }) {
  const { state, retry } = useGroupRoster(id);
  const t = useTranslations("native");
  const copy = useTranslations("players");
  const userId = useAuth().state.session?.user.id;
  if (state.status !== "ready") return <NotReady state={state} retry={retry} />;
  const { players } = state.data;
  if (!playerId) return <PlayerForm groupId={id} />;
  const player = players.find((candidate) => candidate.id === playerId);
  if (!player)
    return (
      <Screen>
        <Body>{t("elo.missingPlayer")}</Body>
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
 * The player card's account line, its way in to editing for those the
 * database lets edit this player, and a personal invite for a player no
 * account has yet.
 */
export function PlayerAccount({ group, player }: { group: GroupSummary; player: GroupPlayer }) {
  const t = useTranslations("native.players");
  const userId = useAuth().state.session?.user.id;
  const accountLine = useAccountLine();
  return (
    <View style={styles.account}>
      {/* The header clips a long name; here it wraps at any text size. */}
      <Heading>{`${player.emoji} ${player.name}`}</Heading>
      <Body muted>{accountLine(player)}</Body>
      {canEditPlayer(player, userId) && (
        <Action
          outline
          label={t("edit")}
          onPress={() =>
            router.push({ pathname: "/groups/[id]/players/[playerId]/edit", params: { id: group.id, playerId: player.id } })
          }
        />
      )}
      {player.userId === null && <PlayerInvite group={group} player={player} />}
    </View>
  );
}

/**
 * «Invitar a Juan por WhatsApp» (MAR-411), as on the web (MAR-309): whoever
 * joins with the link is linked to this player. The token is made on the
 * tap, not on render, so opening a card writes nothing; the server gives the
 * same link again while the group's code stays the same.
 */
function PlayerInvite({ group, player }: { group: GroupSummary; player: GroupPlayer }) {
  const t = useTranslations("players.invite");
  const invite = useTranslations("groups.invite");
  const m = useMessage();

  async function link(): Promise<InviteLink> {
    if (!supabase) throw new Error("Supabase is not configured");
    // Asked on every tap: the link follows a code regenerated since the card opened.
    const { token, inviteCode } = await createPlayerInvite(supabase, player.id);
    return { url: inviteUrl(inviteCode, token), text: m(personalInviteShareText(group, player.name)) };
  }

  return (
    <InviteActions
      outline
      whatsAppLabel={t("whatsapp", { name: player.name })}
      shareTitle={invite("shareTitle", { name: group.name })}
      link={link}
      failed={t("failed")}
    />
  );
}

/** The group screen's way in to its players. */
export function PlayersLink({ groupId }: { groupId: string }) {
  const t = useTranslations("native.players");
  return (
    <TextLink
      label={t("open")}
      hint={t("openHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/players", params: { id: groupId } })}
    />
  );
}

const styles = StyleSheet.create({
  note: { backgroundColor: theme.color.surface, borderRadius: theme.radius, padding: theme.space.md },
  list: { gap: theme.space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: theme.space.md, minHeight: 56 },
  emoji: { fontSize: 28 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24 },
  detail: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
  account: { gap: theme.space.sm },
});
