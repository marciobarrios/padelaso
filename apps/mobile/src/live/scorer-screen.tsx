import { useEffect, useState } from "react";
import { AvatarStack } from "../components/avatar";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as Crypto from "expo-crypto";
import { isLoaded } from "expo-font";
import { useTranslations } from "use-intl";
import { MAX_SET_SCORE } from "@padelaso/domain/matches";
import type { NativeSnapshot } from "@padelaso/data/contracts";
import { Action, Body, Card, ErrorText, Field, Screen } from "../components/ui";
import { useTeamName } from "../i18n/team";
import { theme, themedStyles } from "../theme";
import { scoringTarget, useLiveMatch, type LiveMatch } from "./live-match";
import { errorFeedback, tapFeedback } from "./haptics";
import { Highlights } from "./highlights";
import { MAX_PENDING, pendingPoints, type ScoreIntent } from "./score-queue";
import { useScorer } from "./scorer";

/** The phone scorer for the user's live match (MAR-569). */
export function ScorerScreen({ userId }: { userId: string }) {
  const t = useTranslations("native");
  const live = useLiveMatch(userId);
  if (live === undefined)
    return (
      <Screen>
        <Body>{t("scorer.loading")}</Body>
      </Screen>
    );
  if (live === null)
    return (
      <Screen>
        <Body>{t("scorer.none")}</Body>
      </Screen>
    );
  // A new live match starts with a fresh read, never the last match's state.
  return <Scorer key={live.matchId} userId={userId} live={live} />;
}

function Scorer({ userId, live }: { userId: string; live: LiveMatch }) {
  const styles = useStyles();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const scorekeeper = useTranslations("scorekeeper");
  const teamName = useTeamName();
  const { queue, state, load, reload } = useScorer(userId, live.matchId);
  // The set being corrected and its score when the form opened: a change to that score closes
  // the form. Other changes, such as a highlight, leave it open.
  const [correcting, setCorrecting] = useState<NativeSnapshot["sets"][number] | null>(null);
  const { restored, snapshot, pending, problem, awaitingSnapshot } = state;
  // Felt as well as shown, so a problem is noticed without looking (MAR-573).
  useEffect(() => {
    if (problem) errorFeedback();
  }, [problem]);

  if (!snapshot || !queue || !restored || load === "missing" || load === "signedOut")
    return (
      <Screen>
        {load === "failed" ? (
          <>
            <Body>{t("scorer.failed")}</Body>
            <Action label={common("retry")} onPress={reload} />
          </>
        ) : load === "missing" ? (
          <>
            {/* Taps dropped earlier (removed from the group, say) are explained first. */}
            {state.problem && queue && <Status state={state} onResume={() => queue.resume()} />}
            <Body>{t("scorer.missing")}</Body>
          </>
        ) : load === "signedOut" ? (
          <Body>{t("scorer.signedOut")}</Body>
        ) : (
          <Body>{t("scorer.loading")}</Body>
        )}
      </Screen>
    );

  const roster = new Map(snapshot.roster.map((player) => [player.id, player]));
  const nameOf = (id: string) => {
    const player = roster.get(id);
    return player && !player.deleted ? player.name : common("deletedPlayer");
  };
  const team = (ids: readonly string[]) => teamName(ids.map(nameOf));
  const emoji = (ids: readonly string[]) => ids.map((id) => roster.get(id)?.emoji ?? null);
  const teams = [
    { team: 1 as const, name: team(snapshot.team1), emoji: emoji(snapshot.team1) },
    { team: 2 as const, name: team(snapshot.team2), emoji: emoji(snapshot.team2) },
  ];
  const activeIndex = snapshot.sets.findIndex((set) => set.id === snapshot.activeSetId);
  const active = activeIndex >= 0 ? snapshot.sets[activeIndex] : null;
  const unsaved = pendingPoints(state);
  // A new set or correction in flight changes what + and − would target: wait for it.
  const full = pending.length >= MAX_PENDING;
  const stopped = full || problem !== null || awaitingSnapshot;
  const blocked =
    stopped || pending.some((item) => item.intent.kind === "score.correct" || item.intent.kind === "set.create");
  const settled = pending.length === 0 && !blocked;
  const editing = snapshot.sets.some(
    (set) =>
      set.id === correcting?.id && set.team1Score === correcting.team1Score && set.team2Score === correcting.team2Score,
  )
    ? correcting?.id
    : null;
  const tap = (intent: ScoreIntent) => queue.tap(scoringTarget(userId, live), intent);
  const point = (team: 1 | 2, delta: 1 | -1) => {
    if (active && tap({ kind: "score.delta", setId: active.id, team, delta })) tapFeedback();
  };

  const startSet = () => {
    const create = () => tap({ kind: "set.create", afterSetId: active?.id ?? null, setId: Crypto.randomUUID() });
    if (!active) return create();
    Alert.alert(
      t("scorer.newSetTitle", { number: snapshot.sets.length + 1 }),
      t("scorer.newSetDescription", { current: activeIndex + 1, team1: active.team1Score, team2: active.team2Score }),
      [
        { text: common("cancel"), style: "cancel" },
        { text: t("scorer.newSetConfirm"), onPress: create },
      ],
    );
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      <Body muted>{scorekeeper("intro")}</Body>
      <Status state={state} onResume={() => queue.resume()} />
      {full && !problem && <ErrorText>{t("scorer.full", { count: MAX_PENDING })}</ErrorText>}
      {load === "failed" && (
        <Card>
          <ErrorText>{t("scorer.failed")}</ErrorText>
          <Action outline label={common("retry")} onPress={reload} />
        </Card>
      )}
      {active ? (
        <Card>
          <Body muted>{t("scorer.activeSet", { number: activeIndex + 1 })}</Body>
          {teams.map(({ team: side, name, emoji: avatars }) => {
            const games = side === 1 ? active.team1Score : active.team2Score;
            const extra = side === 1 ? unsaved.team1 : unsaved.team2;
            return (
              <View key={side} style={styles.team}>
                <View style={styles.who}>
                  <AvatarStack emojis={avatars} />
                  <Body>{name}</Body>
                  {extra !== 0 && (
                    <Body muted>{t("scorer.unsaved", { points: extra > 0 ? `+${extra}` : `−${-extra}` })}</Body>
                  )}
                </View>
                <View style={styles.controls}>
                  <ScoreButton
                    label="−"
                    accessibilityLabel={t("scorer.removePoint", { team: name })}
                    disabled={blocked}
                    onPress={() => point(side, -1)}
                  />
                  <Text style={styles.games} maxFontSizeMultiplier={1.5} accessibilityLabel={`${name}: ${games}`}>
                    {games}
                  </Text>
                  <ScoreButton
                    label="+"
                    accessibilityLabel={t("scorer.addPoint", { team: name })}
                    disabled={blocked}
                    onPress={() => point(side, 1)}
                  />
                </View>
              </View>
            );
          })}
        </Card>
      ) : (
        <Body>{t("scorer.noSets")}</Body>
      )}
      <Action outline={!!active} label={active ? t("scorer.newSet") : t("scorer.firstSet")} disabled={!settled} onPress={startSet} />
      {snapshot.sets.map((set, index) =>
        editing === set.id ? (
          <Correction
            key={set.id}
            number={index + 1}
            set={set}
            teams={[teams[0].name, teams[1].name]}
            disabled={!settled}
            onCancel={() => setCorrecting(null)}
            onSave={(score) => {
              if (tap({ kind: "score.correct", setId: set.id, score })) setCorrecting(null);
            }}
          />
        ) : (
          <Card key={set.id}>
            <Body>{t("match.set", { number: index + 1, team1: set.team1Score, team2: set.team2Score })}</Body>
            <Action
              outline
              label={t("scorer.correct", { number: index + 1 })}
              disabled={!settled}
              onPress={() => setCorrecting(set)}
            />
          </Card>
        ),
      )}
      <Highlights snapshot={snapshot} pending={pending} disabled={stopped} onTap={tap} />
      <Action outline label={t("match.open")} onPress={() => router.push(`/matches/${live.matchId}`)} />
    </Screen>
  );
}

/** What happened to the taps, in words as well as an icon, announced as it changes. */
function Status({
  state,
  onResume,
}: {
  state: ReturnType<typeof useScorer>["state"];
  onResume: () => void;
}) {
  const styles = useStyles();
  const t = useTranslations("native.scorer");
  const { pending, problem, retrying } = state;
  if (problem)
    return (
      <Card>
        <ErrorText>{t(`problem.${problem}`)}</ErrorText>
        <Action
          outline
          label={problem === "auth" ? t("retryNow") : t("dismiss")}
          onPress={onResume}
        />
      </Card>
    );
  if (retrying)
    return (
      <Card>
        <ErrorText>{t("retrying")}</ErrorText>
        <Action outline label={t("retryNow")} onPress={onResume} />
      </Card>
    );
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.status, !isLoaded(theme.font.body) && { fontFamily: undefined }]}>
      {pending.length > 0 ? t("sending", { count: pending.length }) : t("saved")}
    </Text>
  );
}

function ScoreButton({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.pressed]}
    >
      <Text style={styles.buttonText} maxFontSizeMultiplier={1.5}>
        {label}
      </Text>
    </Pressable>
  );
}

function Correction({
  number,
  set,
  teams,
  disabled,
  onCancel,
  onSave,
}: {
  number: number;
  set: NativeSnapshot["sets"][number];
  teams: readonly [string, string];
  disabled: boolean;
  onCancel: () => void;
  onSave: (score: { team1Score: number; team2Score: number }) => void;
}) {
  const t = useTranslations("native.scorer");
  const common = useTranslations("common");
  const [team1, setTeam1] = useState(String(set.team1Score));
  const [team2, setTeam2] = useState(String(set.team2Score));
  const [invalid, setInvalid] = useState(false);
  const parse = (value: string) => (/^\d{1,2}$/.test(value.trim()) ? Number(value.trim()) : null);
  const save = () => {
    const team1Score = parse(team1);
    const team2Score = parse(team2);
    if (team1Score === null || team2Score === null || team1Score > MAX_SET_SCORE || team2Score > MAX_SET_SCORE)
      return setInvalid(true);
    onSave({ team1Score, team2Score });
  };
  return (
    <Card>
      <Body>{t("correct", { number })}</Body>
      <Field label={t("games", { team: teams[0] })} value={team1} onChangeText={setTeam1} keyboardType="number-pad" maxLength={2} />
      <Field label={t("games", { team: teams[1] })} value={team2} onChangeText={setTeam2} keyboardType="number-pad" maxLength={2} />
      {invalid && <ErrorText>{t("invalid", { max: MAX_SET_SCORE })}</ErrorText>}
      <Action label={t("save")} disabled={disabled} onPress={save} />
      <Action outline label={common("cancel")} onPress={onCancel} />
    </Card>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  team: { gap: theme.space.sm },
  who: { gap: theme.space.xs },
  controls: { flexDirection: "row", alignItems: "center", gap: theme.space.md },
  games: {
    flex: 1,
    textAlign: "center",
    color: colors.text,
    fontFamily: theme.font.heading,
    fontSize: 48,
    lineHeight: 56,
    fontVariant: ["tabular-nums"],
  },
  button: {
    width: 72,
    height: 72,
    borderRadius: theme.radius,
    borderWidth: 3,
    borderColor: colors.ink,
    boxShadow: colors.shadow,
    backgroundColor: colors.sun,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: colors.ink, fontFamily: theme.font.bold, fontSize: 36, lineHeight: 42 },
  pressed: { opacity: 0.5 },
  status: { color: colors.muted, fontFamily: theme.font.body, fontSize: 17, lineHeight: 26 },
}));
