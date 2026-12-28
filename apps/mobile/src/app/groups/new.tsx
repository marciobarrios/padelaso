import { Ball } from "../../components/ball";
import { useRef, useState } from "react";
import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { createGroup, newGroupCreation, type GroupCreation } from "@padelaso/data/queries";
import { DEFAULT_GROUP_EMOJI, GROUP_NAME_MAX_LENGTH } from "@padelaso/domain/groups";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH, cleanPlayerName, playerNameProblem } from "@padelaso/domain/players";
import { deviceTimeZone } from "@padelaso/domain/season-lifecycle";
import { Action, Body, ErrorText, Field, Heading, Screen, TextLink } from "../../components/ui";
import { supabase } from "../../auth/client";
import { useAuth } from "../../auth/provider";
import { stopExploring } from "../../groups/sample-group";
import { useMounted } from "../../groups/use-mounted";
import { GroupEmojiPicker, PlayerEmojiPicker } from "../../groups/emoji-picker";

export { RouteError as ErrorBoundary } from "../../components/route-error";

/**
 * Two steps, as on the web: the group, then «¿Quién eres?» (MAR-541). The group
 * is made at the end of the second, together with its creator's player.
 */
export default function CreateGroupScreen() {
  const t = useTranslations("groups");
  const native = useTranslations("native");
  const who = useTranslations("join.who");
  const players = useTranslations("players");
  const { state: auth } = useAuth();
  const mounted = useMounted();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string>(DEFAULT_GROUP_EMOJI);
  const [step, setStep] = useState<"group" | "who">("group");
  const [playerName, setPlayerName] = useState(() =>
    cleanPlayerName(String(auth.session?.user.user_metadata?.full_name ?? "")).slice(0, PLAYER_NAME_MAX_LENGTH),
  );
  const [playerEmoji, setPlayerEmoji] = useState<string>(DEFAULT_PLAYER_EMOJI);
  const [busy, setBusy] = useState(false);
  // Kept across failed tries, so a retry after a lost reply opens the group it made.
  const creation = useRef<GroupCreation | null>(null);
  const [error, setError] = useState<"nameRequired" | "playerNameRequired" | "createFailed" | null>(null);

  function next() {
    if (!name.trim()) {
      setError("nameRequired");
      return;
    }
    setError(null);
    setStep("who");
  }

  function createWithPlayer() {
    // A new group has no other players, and the field stops at the longest name.
    if (playerNameProblem(playerName, [])) {
      setError("playerNameRequired");
      return;
    }
    void create({ name: playerName, emoji: playerEmoji });
  }

  /** Without `player`, the creator is added later. */
  async function create(player?: { name: string; emoji: string }) {
    if (busy) return;
    if (!supabase) return;
    setBusy(true);
    setError(null);
    try {
      // Seasons follow the creator's calendar, like on the web.
      creation.current ??= newGroupCreation();
      const group = await createGroup(supabase, { name: name.trim(), emoji, timezone: deviceTimeZone(), player }, creation.current);
      stopExploring();
      // Next, as on the web: invite friends, or skip to the group.
      if (mounted.current) router.replace(`/groups/${group.id}/invite`);
    } catch {
      if (!mounted.current) return;
      setError("createFailed");
      setBusy(false);
    }
  }

  if (step === "who") {
    return (
      // Its own key, so the step opens at the top of the list.
      <Screen key="who">
        <Ball size={56} />
        <Heading>{who("title")}</Heading>
        <Body muted>{who("createIntro")}</Body>
        <Field
          label={who("namePlaceholder")}
          value={playerName}
          onChangeText={(value) => {
            setPlayerName(value);
            if (error === "playerNameRequired") setError(null);
          }}
          onSubmitEditing={createWithPlayer}
          maxLength={PLAYER_NAME_MAX_LENGTH}
          autoFocus
          editable={!busy}
          returnKeyType="done"
        />
        <PlayerEmojiPicker value={playerEmoji} onChange={setPlayerEmoji} disabled={busy} />
        {error && (
          <ErrorText>
            {error === "playerNameRequired" ? players("nameRequired") : native(`groupForm.${error}`)}
          </ErrorText>
        )}
        <Action label={busy ? t("creating") : t("createGroup")} disabled={busy} onPress={createWithPlayer} />
        <Action
          outline
          label={t("back")}
          disabled={busy}
          onPress={() => {
            setError(null);
            setStep("group");
          }}
        />
        <TextLink label={t("addMeLater")} disabled={busy} onPress={() => void create()} />
      </Screen>
    );
  }

  return (
    <Screen key="group">
      <Ball size={56} />
      <Field
        label={t("namePlaceholder")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          if (error === "nameRequired") setError(null);
        }}
        onSubmitEditing={next}
        maxLength={GROUP_NAME_MAX_LENGTH}
        autoFocus
        returnKeyType="next"
      />
      <GroupEmojiPicker value={emoji} onChange={setEmoji} disabled={false} />
      {error === "nameRequired" && <ErrorText>{native("groupForm.nameRequired")}</ErrorText>}
      <Action label={t("next")} onPress={next} />
    </Screen>
  );
}
