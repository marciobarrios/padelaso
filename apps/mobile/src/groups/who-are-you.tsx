import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type HostInstance } from "react-native";
import { router, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import {
  createLinkedPlayer,
  isDuplicatePlayerNameError,
  linkPlayer,
  listGroupPlayers,
  signUpForMatch,
  type GroupPlayer,
  type LinkPlayerResult,
} from "@padelaso/data/queries";
import { DEFAULT_PLAYER_EMOJI, PLAYER_NAME_MAX_LENGTH, cleanPlayerName, playerNameProblem } from "@padelaso/domain/players";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { Avatar } from "../components/avatar";
import { Ball } from "../components/ball";
import {
  Action,
  Body,
  ErrorText,
  Field,
  LoadingStatus,
  Screen,
  TextLink,
  useScrollIntoView,
  useStyles as useUIStyles,
} from "../components/ui";
import { theme, themedStyles } from "../theme";
import { rememberGroup } from "./active-group";
import { PlayerEmojiPicker } from "./emoji-picker";
import { announceGroupChange } from "./group-changes";
import { inBackground, reportWriteFailure } from "../writes/background";
import { useMounted } from "./use-mounted";

/** Home is already under this screen: back to it, instead of opening another. */
const goOn = (next: Href) => (next === "/" ? router.dismissTo(next) : router.replace(next));

type Failure = { kind: "failed" | "nameRequired" | "duplicateName" } | { kind: "taken"; name: string };

/**
 * «¿Quién eres?» after joining a group, as on the web (MAR-307): pick the
 * player the organiser already made, or create one, so their matches and stats
 * count as theirs. Whoever already has a player here goes straight to `next`,
 * the group. `scheduledMatchId`: they came to sign up for that match, so
 * picking does it, and so does already having a player.
 */
export function WhoAreYouScreen({ groupId, next, scheduledMatchId }: { groupId: string; next: Href; scheduledMatchId?: string }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("join.who");
  const copy = useTranslations("players");
  const native = useTranslations("native.players");
  const common = useTranslations("common");
  const user = useAuth().state.session?.user;
  const userId = user?.id;
  const mounted = useMounted();
  const [players, setPlayers] = useState<GroupPlayer[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<"pick" | "create">("pick");
  const [name, setName] = useState(() =>
    cleanPlayerName(String(user?.user_metadata?.full_name ?? "")).slice(0, PLAYER_NAME_MAX_LENGTH),
  );
  const [emoji, setEmoji] = useState<string>(DEFAULT_PLAYER_EMOJI);
  /** The player being linked, or "create". */
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  const signUp = useCallback((playerId: string | undefined) => {
    if (scheduledMatchId && playerId)
      void inBackground(() => signUpForMatch(supabase!, scheduledMatchId, playerId)).catch(() => reportWriteFailure());
  }, [scheduledMatchId]);

  useEffect(() => {
    if (!supabase || !userId) return;
    let stale = false;
    // The group just joined is the active one, so going back shows it too.
    rememberGroup(userId, groupId);
    listGroupPlayers(supabase, groupId)
      .then((loaded) => {
        if (stale) return;
        const own = loaded.find((player) => player.userId === userId);
        if (!own) return setPlayers(loaded);
        signUp(own.id);
        goOn(next);
      })
      .catch(() => {
        if (!stale) setLoadFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [userId, groupId, next, attempt, signUp]);

  const leave = () => goOn(next);

  async function link(key: string, write: () => Promise<LinkPlayerResult>, takenName: string) {
    if (busy || !supabase) return;
    setBusy(key);
    setFailure(null);
    try {
      const result = await write();
      if (result.status === "taken") {
        // If the list can't be read again, at least that player goes.
        const fresh = await listGroupPlayers(supabase, groupId).catch(() => null);
        if (!mounted.current) return;
        setPlayers((current) => fresh ?? current?.filter((player) => player.id !== key) ?? null);
        setFailure({ kind: "taken", name: takenName });
        setBusy(null);
        return;
      }
      // Linked now, or already had a player here: either way this step is done.
      announceGroupChange(groupId);
      signUp(result.playerId);
      if (mounted.current) leave();
    } catch (cause) {
      if (!mounted.current) return;
      setFailure({ kind: isDuplicatePlayerNameError(cause) ? "duplicateName" : "failed" });
      setBusy(null);
    }
  }

  function create() {
    if (!supabase || !userId || !players) return;
    const problem = playerNameProblem(name, players);
    // The field stops at the longest name.
    if (problem) {
      setFailure({ kind: problem === "duplicate" ? "duplicateName" : "nameRequired" });
      return;
    }
    const client = supabase;
    const player = { name: cleanPlayerName(name), emoji, userId, groupId };
    void link("create", () => createLinkedPlayer(client, player), player.name);
  }

  function show(step: "pick" | "create") {
    setFailure(null);
    setMode(step);
  }

  const later = <TextLink label={t("later")} disabled={!!busy} onPress={leave} />;

  if (!players) {
    return (
      <Screen>
        {loadFailed ? (
          <>
            <Body>{native("failed")}</Body>
            <Action
              label={common("retry")}
              onPress={() => {
                setLoadFailed(false);
                setAttempt((value) => value + 1);
              }}
            />
            {later}
          </>
        ) : (
          <LoadingStatus label={native("loading")} />
        )}
      </Screen>
    );
  }

  const error = failure && (
    <ErrorText>
      {failure.kind === "taken" ? t("taken", { name: failure.name }) : failure.kind === "failed" ? t("failed") : copy(failure.kind)}
    </ErrorText>
  );

  if (mode === "create") {
    return (
      // Its own key, so the step opens at the top of the list.
      <Screen key="create">
        <Ball size={56} />
        <Body muted>{t("createIntro")}</Body>
        <Field
          label={t("namePlaceholder")}
          value={name}
          onChangeText={(value) => {
            setName(value);
            setFailure(null);
          }}
          onSubmitEditing={create}
          maxLength={PLAYER_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus
          editable={!busy}
          returnKeyType="done"
        />
        <PlayerEmojiPicker value={emoji} onChange={setEmoji} disabled={!!busy} />
        {error}
        <Action label={busy ? t("creating") : t("create")} disabled={!!busy} onPress={create} />
        <Action outline label={t("back")} disabled={!!busy} onPress={() => show("pick")} />
        {later}
      </Screen>
    );
  }

  const free = players.filter((player) => !player.userId);
  return (
    <Screen key="pick">
      <Ball size={56} />
      <Body muted>{free.length === 0 ? t("noneFree") : scheduledMatchId ? t("signUpIntro") : t("intro")}</Body>
      {error && <InView>{error}</InView>}
      {free.length > 0 && (
        <View style={styles.list}>
          {free.map((player) => (
            <Pressable
              key={player.id}
              accessibilityRole="button"
              accessibilityLabel={player.name}
              accessibilityState={{ disabled: !!busy, busy: busy === player.id }}
              disabled={!!busy}
              onPress={() => void link(player.id, () => linkPlayer(supabase!, player.id, userId!), player.name)}
              style={({ pressed }) => [ui.card, styles.row, (pressed || !!busy) && ui.pressed]}
            >
              <Avatar emoji={player.emoji} size="md" />
              <Text style={styles.name}>{player.name}</Text>
              {busy === player.id && <Body muted>{t("linking")}</Body>}
            </Pressable>
          ))}
        </View>
      )}
      <Action outline icon="userPlus" label={t("notListed")} disabled={!!busy} onPress={() => show("create")} />
      {later}
    </Screen>
  );
}

/** Scrolls to the error when it appears: the player tapped may be far down a long list. */
function InView({ children }: { children: ReactNode }) {
  const scrollIntoView = useScrollIntoView();
  const view = useRef<HostInstance>(null);
  useEffect(() => {
    scrollIntoView?.(view.current);
  }, [scrollIntoView]);
  return (
    <View ref={view} collapsable={false}>
      {children}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    list: { gap: 12 },
    row: { borderWidth: 2, boxShadow: "none", paddingVertical: 10, flexDirection: "row", alignItems: "center", minHeight: 56 },
    name: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.bold, fontSize: 17, lineHeight: 24 },
  }),
);
