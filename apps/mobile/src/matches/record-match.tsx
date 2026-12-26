import { Avatar } from "../components/avatar";
import { useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type HostInstance, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import * as Crypto from "expo-crypto";
import { useFormatter, useTranslations } from "use-intl";
import {
  createMatchRecord,
  recordScheduledMatch,
  saveTypedPlayers,
  updateMatch,
  type CreateMatchRequest,
  type GroupPlayer,
  type UpdateMatchRequest,
} from "@padelaso/data/queries";
import { MAX_RECORDED_SETS, MAX_SET_SCORE, matchSetsProblem, validateMatchTeams } from "@padelaso/domain/matches";
import { eloStakeLabel, eloStakes } from "@padelaso/domain/elo-display";
import { suggestPairings } from "@padelaso/domain/pairings";
import { PLAYER_NAME_MAX_LENGTH, playerWithName, typedPlayer, type TypedPlayer } from "@padelaso/domain/players";
import type { Match, MatchSet, ScheduledMatch } from "@padelaso/domain/types";
import { Icon, type IconName } from "../components/icon";
import { Action, Body, LoadingStatus, MissingGroup, Card, ErrorText, Field, Heading, Screen, useScrollIntoView, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { supabase } from "../auth/client";
import { useGroupRoster } from "../competition/use-group-season";
import { announceGroupChange, useGroupChange } from "../groups/group-changes";
import { useMounted } from "../groups/use-mounted";
import { useMessage } from "../i18n/message";
import { useTeamName } from "../i18n/team";
import { theme, themedStyles, useColors } from "../theme";
import { DayCalendar } from "./day-calendar";
import { MAX_DAYS_AGO, dayAgo, daysSince } from "./match-day";
import { MATCH_CARD, MatchCardContent } from "./matches";
import { CurrentOdds, EloStakePills, EloStakesHint, PairingSuggestionCard, useEloLabel, useRatingsBefore } from "./pairing-suggestion";
import { MATCH_DAY, MATCH_TIME, phoneTimeZone, sentenceStart } from "./phone-clock";
import { saveMatch, type RecordDraft } from "./unsaved-matches";
import { useAuth } from "../auth/provider";

/** A save that failed after the form had closed, given back to it (unsaved-matches). */
export interface FailedSave {
  draft: RecordDraft;
  request: CreateMatchRequest;
  code: string | null;
}

const STEPS = ["when", "players", "teams", "score", "confirm"] as const;
type Step = (typeof STEPS)[number];

type Failure =
  | "courtInvalid"
  | "needFour"
  | "setsCount"
  | "setScore"
  | "setEmpty"
  | "saveFailed"
  | "notMember"
  | "signedOut"
  | "playersChanged"
  | "dateInvalid"
  | "busy"
  | "playerHasEvents"
  | "matchMissing";

/** What create_match's refusals mean for the person holding the phone. */
const REFUSALS: Record<string, Failure> = {
  AUTH_REQUIRED: "signedOut",
  GROUP_NOT_FOUND: "notMember",
  INVALID_TEAMS: "playersChanged",
  PLAYER_NOT_IN_GROUP: "playersChanged",
  INVALID_DATE: "dateInvalid",
  BUSY: "busy",
  // update_match's own refusals; STALE_VERSION is handled by reading the match again.
  MATCH_NOT_FOUND: "matchMissing",
  PLAYER_HAS_EVENTS: "playerHasEvents",
};

/** Typed games, «» while empty; anything but digits stays invalid, so it is never sent as a number. */
type ScoreText = { team1: string; team2: string };

const toScore = (text: string) => (text.trim() === "" ? 0 : /^\d+$/.test(text.trim()) ? Number(text) : NaN);

/** `date` moved by `days` on this phone's calendar, at the same time of day, but never later than now. */
function shiftDays(date: string | Date, days: number) {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return new Date(Math.min(shifted.getTime(), Date.now()));
}

/** A match being corrected (MAR-451): what it holds now, and the version a save must name. */
export interface MatchEdit {
  match: Match;
  version: number;
  /** The last save was refused because someone changed the match meanwhile; this is the fresh match. */
  stale?: boolean;
  /** Reads the match again, when a save was refused as stale. */
  onStale: () => void;
  /** The match was deleted meanwhile, on another device: leaves the form. */
  onMissing: () => void;
}

const sameTeam = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * Records a finished match for the group, one step at a time: the day and
 * court, four players, the two teams, then the sets (MAR-450). Saves through
 * create_match, which checks the same rules as the web and the assistant.
 * A scheduled match's result skips the day and court, which it already has.
 */
export function RecordMatchScreen({ id, restored, scheduled }: { id: string; restored?: FailedSave | null; scheduled?: ScheduledMatch }) {
  const { state, retry, refresh } = useGroupRoster(id);
  // A player added or changed elsewhere in the app: read the roster again.
  useGroupChange(id, refresh);
  const t = useTranslations("native");
  const common = useTranslations("common");
  if (state.status === "loading")
    return (
      <Screen>
        <LoadingStatus label={t("players.loading")} />
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <MissingGroup />
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{t("players.failed")}</Body>
        <Action label={common("retry")} onPress={retry} />
      </Screen>
    );
  const { players, group } = state.data;
  return <RecordMatchForm groupId={id} players={players} seasonsEnabled={group.seasonsEnabled} onPlayersChanged={refresh} restored={restored} scheduled={scheduled} />;
}

export function RecordMatchForm({
  groupId,
  players: roster,
  seasonsEnabled,
  onPlayersChanged,
  edit,
  restored,
  scheduled,
}: {
  groupId: string;
  players: GroupPlayer[];
  /** Whether the Elo help also explains season points. */
  seasonsEnabled: boolean;
  /** Reads the roster again, so a player removed elsewhere drops out of the choices. */
  onPlayersChanged: () => void;
  /** Corrects this match through update_match instead of recording a new one. */
  edit?: MatchEdit;
  /** A save that failed after the match screen opened: the form comes back as it was, saying why. */
  restored?: FailedSave | null;
  /** Records this scheduled match's result: its players, date and court are filled in (MAR-799). */
  scheduled?: ScheduledMatch;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("native.record");
  const wizard = useTranslations("matches.wizard");
  const copy = useTranslations("matches");
  const native = useTranslations("native");
  const common = useTranslations("common");
  const format = useFormatter();
  const m = useMessage();
  const teamName = useTeamName();
  const mounted = useMounted();
  const { fontScale } = useWindowDimensions();
  const stacked = useStacked();
  const original = edit?.match;
  // Typed in the players step: they join the group when the match is saved (MAR-547).
  const [typed, setTyped] = useState<TypedPlayer[]>(restored?.draft.typed ?? []);
  const players: GroupPlayer[] = [
    ...roster,
    // A save that failed after adding them leaves them in the group too.
    ...typed
      .filter(({ id }) => !roster.some((player) => player.id === id))
      .map((player) => ({ ...player, userId: null, createdBy: null })),
    // A deleted player may stay on the team they played for, as on the web; they keep showing until taken out.
    ...[...(original?.team1 ?? []), ...(original?.team2 ?? [])]
      .filter((playerId) => !roster.some((player) => player.id === playerId))
      .map((playerId) => ({ id: playerId, name: common("deletedPlayer"), emoji: "👤", userId: null, createdBy: null })),
  ];
  const byId = new Map(players.map((player) => [player.id, player]));
  const originalDaysAgo = original ? daysSince(new Date(original.date)) : 0;
  // A match saved without a score may go back to none: a set added by mistake can be removed again (MAR-500).
  const scoreless = original?.sets.length === 0;

  const draft = restored?.draft;
  const steps = scheduled ? STEPS.slice(1) : STEPS;
  // With exactly four signed up, only the teams and the score are left.
  const [signedUp] = useState(() => (scheduled?.players ?? []).filter((playerId) => byId.has(playerId)));
  const four = signedUp.length === 4;
  const [step, setStep] = useState<Step>(edit || draft ? "confirm" : !scheduled ? "when" : four ? "teams" : "players");
  const [daysAgo, setDaysAgo] = useState(draft?.daysAgo ?? originalDaysAgo);
  const [calendar, setCalendar] = useState(false);
  const [court, setCourt] = useState(draft?.court ?? String(original?.courtNumber ?? scheduled?.courtNumber ?? ""));
  const [chosen, setSelected] = useState<string[]>(draft?.chosen ?? (original ? [...original.team1, ...original.team2] : signedUp.slice(0, 4)));
  const [team1, setTeam1] = useState<string[]>(draft?.team1 ?? original?.team1 ?? (four ? signedUp.slice(0, 2) : []));
  const [team2, setTeam2] = useState<string[]>(draft?.team2 ?? original?.team2 ?? (four ? signedUp.slice(2) : []));
  const [sets, setSets] = useState<ScoreText[]>(
    // A match saved without a score keeps none until a set is added, so other corrections don't send one.
    draft?.sets ??
      (original
        ? original.sets.map((set) => ({ team1: String(set.team1Score), team2: String(set.team2Score) }))
        : [{ team1: "", team2: "" }]),
  );
  const [error, setError] = useState<{ failure: Failure; set?: number } | null>(
    restored ? { failure: (restored.code && REFUSALS[restored.code]) || "saveFailed" } : null,
  );
  const [busy, setBusy] = useState(false);
  // One retry key per request: a retry of the same match replays it, a changed one is a new match.
  const receipt = useRef<{ signature: string; request: CreateMatchRequest; resultId: string } | null>(
    restored ? { signature: restored.draft.signature, request: restored.request, resultId: restored.draft.resultId } : null,
  );
  const userId = useAuth().state.session?.user.id;
  const editReceipt = useRef<{ signature: string; request: UpdateMatchRequest } | null>(null);

  // A player removed from the group since they were picked is no longer picked.
  const selected = chosen.filter((playerId) => byId.has(playerId));
  // Advice for a new match only, as on the web: the teams change only when the user taps it (MAR-265).
  const ratings = useRatingsBefore(groupId, daysAgo, !edit && step !== "when", step === "teams", scheduled?.startsAt);
  const pairing = ratings && selected.length === 4 ? suggestPairings(selected, ratings) : null;
  // What each player's Elo gains or loses with these teams (MAR-555).
  const stakes = ratings && !validateMatchTeams(team1, team2) ? eloStakes(ratings, team1, team2) : null;
  const eloLabel = useEloLabel();
  const elo = new Map(pairing?.players.map((player) => [player.playerId, eloLabel(player)]));
  const index = steps.indexOf(step);
  const courtNumber = court.trim() === "" ? null : /^\d+$/.test(court.trim()) ? Number(court) : NaN;
  const scores: MatchSet[] = sets.map((set) => ({ team1Score: toScore(set.team1), team2Score: toScore(set.team2) }));
  const names = (team: string[]) => teamName(team.map((playerId) => byId.get(playerId)?.name ?? ""));
  const dayLabel =
    daysAgo === 0 ? t("today") : daysAgo === 1 ? t("yesterday") : format.dateTime(dayAgo(daysAgo), MATCH_DAY);
  /** The match's date: a new match at the current time; an edited one keeps its time of day, never in the future. */
  const matchDate = () => {
    if (scheduled) return new Date(scheduled.startsAt);
    if (!original) return dayAgo(daysAgo);
    return shiftDays(original.date, originalDaysAgo - daysAgo);
  };

  const go = (next: Step) => {
    setError(null);
    setStep(next);
  };

  /** The problem that keeps this step from moving on, or null. */
  function problem(at: Step): { failure: Failure; set?: number } | null {
    if (at === "when" && courtNumber !== null && !(Number.isInteger(courtNumber) && courtNumber >= 1 && courtNumber <= 99))
      return { failure: "courtInvalid" };
    if (at === "players" && selected.length !== 4) return { failure: "needFour" };
    if (at === "teams" && validateMatchTeams(team1, team2)) return { failure: "needFour" };
    if (at === "teams" && ![...team1, ...team2].every((playerId) => byId.has(playerId))) return { failure: "playersChanged" };
    if (at === "score" && !(scoreless && scores.length === 0)) {
      const issue = matchSetsProblem(scores);
      if (issue)
        return issue.problem === "count"
          ? { failure: "setsCount" }
          : { failure: issue.problem === "score" ? "setScore" : "setEmpty", set: issue.set };
    }
    return null;
  }

  function next() {
    const issue = problem(step);
    if (issue) {
      // The reason grows the pinned bar. Left focused, the field would jump by that much on the next digit.
      Keyboard.dismiss();
      setError(issue);
      return;
    }
    // Two of the chosen four per team, in the order they were picked, unless the same four are already split.
    if (step === "players" && !(team1.length === 2 && [...team1, ...team2].every((p) => selected.includes(p)))) {
      setTeam1(selected.slice(0, 2));
      setTeam2(selected.slice(2, 4));
    }
    // When editing, each change goes back to the summary; picking players still goes on to the teams.
    go(edit && step !== "players" ? "confirm" : steps[index + 1]);
  }

  function togglePlayer(playerId: string) {
    setError(null);
    // Nothing is saved for a typed player yet: taking them out forgets them.
    setTyped(typed.filter((player) => player.id !== playerId));
    setSelected(
      selected.includes(playerId)
        ? selected.filter((id) => id !== playerId)
        : selected.length < 4
          ? [...selected, playerId]
          : selected,
    );
  }

  function addTyped(name: string) {
    setError(null);
    const player = typedPlayer(Crypto.randomUUID(), name, players);
    setTyped([...typed, player]);
    setSelected([...selected, player.id]);
  }

  /** Swaps the player with the first player of the other team, as the web's team picker does. */
  function switchTeam(playerId: string) {
    const [from, to, setFrom, setTo] = team1.includes(playerId)
      ? [team1, team2, setTeam1, setTeam2]
      : [team2, team1, setTeam2, setTeam1];
    const other = to[0];
    setFrom(from.map((id) => (id === playerId ? other : id)));
    setTo(to.map((id) => (id === other ? playerId : id)));
  }

  // Typing leaves a refusal in place until «Siguiente» checks again: it sits in the pinned bar, and
  // clearing it mid-typing would resize the bar and move the fields under the finger.
  function setScore(setIndex: number, team: keyof ScoreText, value: string) {
    setSets((current) => current.map((set, i) => (i === setIndex ? { ...set, [team]: value } : set)));
  }

  async function saveEdit(match: Match, current: MatchEdit) {
    if (busy || !supabase) return;
    // Only what changed, so a field nobody touched is never written back over someone else's change,
    // and only what changed is checked: an old match that breaks today's rules can still get its court fixed.
    const patch: UpdateMatchRequest["patch"] = {};
    if (daysAgo !== originalDaysAgo) patch.date = matchDate().toISOString();
    if (courtNumber !== match.courtNumber) patch.courtNumber = courtNumber;
    if (!sameTeam(team1, match.team1) || !sameTeam(team2, match.team2)) Object.assign(patch, { team1, team2 });
    if (JSON.stringify(scores) !== JSON.stringify(match.sets)) patch.sets = scores;
    const issue =
      ("courtNumber" in patch ? problem("when") : null) ??
      (patch.team1 ? problem("teams") : null) ??
      (patch.sets ? problem("score") : null);
    if (issue) {
      setError(issue);
      return;
    }
    if (Object.keys(patch).length === 0) {
      router.back();
      return;
    }
    const choices = { groupId, matchId: match.id, expectedVersion: current.version, patch };
    const signature = JSON.stringify({ ...choices, patch: { ...patch, date: daysAgo } });
    if (editReceipt.current?.signature !== signature)
      editReceipt.current = { signature, request: { ...choices, idempotencyKey: Crypto.randomUUID() } };
    const { request } = editReceipt.current;
    setBusy(true);
    setError(null);
    try {
      const result = await updateMatch(supabase, request);
      if (result.status === "rejected") {
        if (!mounted.current) return;
        // Someone changed the match meanwhile: show theirs and let this person decide again.
        if (result.code === "STALE_VERSION") {
          current.onStale();
          return;
        }
        const failure = REFUSALS[result.code] ?? "saveFailed";
        if (failure === "matchMissing") {
          current.onMissing();
          return;
        }
        if (failure === "playersChanged") onPlayersChanged();
        setError({ failure });
        setBusy(false);
        return;
      }
      // The match, the list and the season read again, even if this screen was closed meanwhile.
      announceGroupChange(groupId);
      if (mounted.current) router.back();
    } catch {
      if (!mounted.current) return;
      setError({ failure: "saveFailed" });
      setBusy(false);
    }
  }

  async function save() {
    if (edit && original) return saveEdit(original, edit);
    if (busy || !supabase) return;
    const issue = problem("when") ?? problem("teams") ?? problem("score");
    if (issue) {
      setError(issue);
      return;
    }
    if (!userId) {
      setError({ failure: "signedOut" });
      return;
    }
    const choices: CreateMatchRequest = {
      groupId,
      team1,
      team2,
      sets: scores,
      ...(scheduled ? { date: scheduled.startsAt } : daysAgo > 0 ? { date: dayAgo(daysAgo).toISOString() } : {}),
      ...(courtNumber !== null ? { courtNumber } : {}),
    };
    // A retry of the same choices resends the very request, past date included, so the
    // server replays a save whose reply was lost instead of refusing a reused key.
    const signature = JSON.stringify({ ...choices, date: daysAgo });
    if (receipt.current?.signature !== signature)
      receipt.current = { signature, request: { ...choices, idempotencyKey: Crypto.randomUUID() }, resultId: Crypto.randomUUID() };
    const { request, resultId } = receipt.current;
    setError(null);
    // The match screen opens at once with the match; create_match runs behind it
    // (unsaved-matches). A refusal or a failed save brings this form back.
    const at = new Date().toISOString();
    const key = saveMatch(
      {
        match: {
          id: request.idempotencyKey!,
          groupId,
          date: request.date ?? at,
          createdAt: at,
          courtNumber,
          team1,
          team2,
          sets: scores,
          createdBy: userId,
          finishedAt: at,
        },
        players: byId,
        request,
        draft: { daysAgo, court, typed, chosen: selected, team1, team2, sets, signature, scheduled, resultId },
      },
      async (choices) => {
        const savedId = await saveTypedPlayers(supabase!, { groupId, userId, typed });
        const teams = { team1: choices.team1.map(savedId), team2: choices.team2.map(savedId) };
        return scheduled
          ? recordScheduledMatch(supabase!, { id: resultId, groupId, userId, scheduled, ...teams, sets: scores })
          : createMatchRecord(supabase!, { ...choices, ...teams });
      },
      // The list, the season and the players read again, even if this screen was closed meanwhile.
      () => announceGroupChange(groupId),
    );
    router.replace({ pathname: "/matches/[id]", params: { id: key, group: groupId } });
  }

  const preview: Match = {
    id: original?.id ?? "draft",
    groupId,
    date: matchDate().toISOString(),
    createdAt: new Date().toISOString(),
    // An edit keeps who recorded it; a new match is the viewer's.
    createdBy: original ? original.createdBy : userId,
    courtNumber,
    team1,
    team2,
    sets: scores,
  };

  // Two equal halves: above the default text size, both buttons as tall and with the same text size.
  // Up to 1.8×, «Siguiente» fits its half of a 390 pt iPhone.
  const hasBack = edit ? step !== "confirm" : index > 0;
  const sideBySide = hasBack && fontScale > 1 ? { inRow: true, maxScale: 1.8 } : {};
  const back = hasBack && (
    <View style={styles.footerButton}>
      <Action
        outline
        label={wizard("back")}
        {...sideBySide}
        disabled={busy}
        onPress={() => go(edit && step !== "teams" ? "confirm" : steps[index - 1])}
      />
    </View>
  );

  return (
    <Screen
      footer={
        <>
          {/* Next to the buttons, so a refused step says why where it was tapped. */}
          {error && (
            <ErrorText>
              {t(error.failure, { number: error.set ?? 0, max: MAX_SET_SCORE, sets: MAX_RECORDED_SETS })}
            </ErrorText>
          )}
          <View style={styles.footerRow}>
            {back}
            <View style={styles.footerButton}>
              {step === "confirm" ? (
                <Action
                  label={busy ? t("saving") : edit ? copy("saveChanges") : wizard("save")}
                  {...sideBySide}
                  disabled={busy}
                  onPress={() => void save()}
                />
              ) : (
                <Action label={edit && step !== "players" ? t("done") : wizard("next")} {...sideBySide} onPress={next} />
              )}
            </View>
          </View>
        </>
      }
    >
      {edit?.stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body>{t("stale")}</Body>
        </View>
      )}
      {!edit && (
        <View style={styles.progress}>
          {steps.map((item, i) => <View key={item} style={[styles.segment, i <= index && styles.complete]} />)}
        </View>
      )}
      {!edit && (
        <Heading>
          {t("progress", { current: index + 1, total: steps.length, step: step === "when" ? t("when") : wizard(`steps.${step}`) })}
        </Heading>
      )}
      {scheduled && (
        <Body muted>
          {[
            sentenceStart(format.dateTime(new Date(scheduled.startsAt), { ...MATCH_DAY, ...MATCH_TIME, timeZone: phoneTimeZone() })),
            scheduled.place,
            scheduled.courtNumber && copy("card.court", { number: scheduled.courtNumber }),
          ].filter(Boolean).join(" · ")}
        </Body>
      )}

      {step === "when" && (
        <Card>
          <Body muted>{t("day")}</Body>
          <View style={styles.stepper}>
            <StepperButton
              icon="chevronLeft"
              accessibilityLabel={t("earlierDay")}
              disabled={daysAgo >= MAX_DAYS_AGO}
              onPress={() => setDaysAgo((days) => Math.min(MAX_DAYS_AGO, days + 1))}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityHint={t("openCalendar")}
              accessibilityLiveRegion="polite"
              onPress={() => {
                // The court's keyboard would cover the calendar.
                Keyboard.dismiss();
                setCalendar(true);
              }}
              style={({ pressed }) => [styles.day, pressed && ui.pressed]}
            >
              <WholeWords label={dayLabel} style={styles.dayText} />
              <Icon name="chevronDown" color={colors.accent} size={18} />
            </Pressable>
            <StepperButton
              icon="chevronRight"
              accessibilityLabel={t("laterDay")}
              disabled={daysAgo === 0}
              onPress={() => setDaysAgo((days) => Math.max(0, Math.min(MAX_DAYS_AGO, days - 1)))}
            />
          </View>
          <DayCalendar
            visible={calendar}
            daysAgo={daysAgo}
            onPick={(days) => {
              setDaysAgo(days);
              setCalendar(false);
            }}
            onClose={() => setCalendar(false)}
          />
          <Field
            label={t("court")}
            value={court}
            onChangeText={setCourt}
            keyboardType="number-pad"
            maxLength={2}
            returnKeyType="done"
          />
        </Card>
      )}

      {step === "players" && (
        <View style={styles.list}>
          <Body>{wizard("pickPlayers", { selected: selected.length })}</Body>
          {edit && players.length < 4 && (
            <Action
              outline
              label={native("players.add")}
              onPress={() => router.push({ pathname: "/groups/[id]/players/new", params: { id: groupId } })}
            />
          )}
          {/* Two columns, as on the web; an odd last player keeps half the width. One at the largest text sizes, for whole names. */}
          {pairs(players).map((pair) => (
            <View key={`${pair[0].id} ${stacked}`} style={[styles.gridRow, stacked && styles.gridRowStacked]}>
              {pair.map((player) => {
                const picked = selected.includes(player.id);
                const full = !picked && selected.length === 4;
                return (
                  <Pressable
                    key={player.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: picked, disabled: full }}
                    accessibilityLabel={player.name}
                    disabled={full}
                    onPress={() => togglePlayer(player.id)}
                    style={({ pressed }) => [styles.tile, stacked && styles.tileStacked, picked && styles.chosen, (pressed || full) && ui.pressed]}
                  >
                    <Avatar emoji={player.emoji} size="md" />
                    <WholeWords
                      label={player.name}
                      style={[styles.tileName, picked && styles.chosenText]}
                      numberOfLines={stacked ? undefined : 1}
                    />
                    {picked && <Text style={styles.tick}>✓</Text>}
                  </Pressable>
                );
              })}
              {pair.length === 1 && !stacked && <View style={styles.gridGap} />}
            </View>
          ))}
          {!edit && selected.length < 4 && (
            <NewPlayerField players={players} selected={selected} onPick={togglePlayer} onAdd={addTyped} />
          )}
          {typed.length > 0 && <Body muted>{wizard("newPlayer.hint")}</Body>}
        </View>
      )}

      {step === "teams" && (
        <View style={styles.list}>
          {pairing && (
            <PairingSuggestionCard
              suggestion={pairing}
              nameOf={(playerId) => byId.get(playerId)?.name ?? common("deletedPlayer")}
              team1={team1}
              team2={team2}
              onUse={(suggested1, suggested2) => {
                setTeam1(suggested1);
                setTeam2(suggested2);
              }}
            />
          )}
          <Body muted>{copy("teamPicker.hint")}</Body>
          {([
            [copy("team1"), team1],
            [copy("team2"), team2],
          ] as const).map(([label, team]) => (
            <Card key={label}>
              <Text style={styles.teamLabel} accessibilityRole="header">
                {label}
              </Text>
              {team.map((playerId) => {
                const player = byId.get(playerId);
                const level = elo.get(playerId);
                const stake = stakes?.get(playerId);
                return (
                  <Pressable
                    key={playerId}
                    accessibilityRole="button"
                    accessibilityLabel={[player?.name ?? "", level, stake && m(eloStakeLabel(stake)), label].filter(Boolean).join(". ")}
                    accessibilityHint={t("switchTeam")}
                    onPress={() => switchTeam(playerId)}
                    style={({ pressed }) => [styles.row, styles.teamRow, pressed && ui.pressed]}
                  >
                    <Avatar emoji={player?.emoji ?? null} size="md" />
                    <View style={styles.teamPlayer}>
                      <Text style={styles.teamPlayerName}>{player?.name}</Text>
                      {level && <Text style={styles.level}>{level}</Text>}
                      {stake && <EloStakePills stake={stake} />}
                    </View>
                    <Text style={styles.check}>⇅</Text>
                  </Pressable>
                );
              })}
            </Card>
          ))}
          {pairing && <CurrentOdds players={pairing.players} team1={team1} team2={team2} />}
          {stakes && <EloStakesHint stakes={stakes} seasonsEnabled={seasonsEnabled} />}
        </View>
      )}

      {step === "score" && (
        <View style={styles.list}>
          {sets.map((set, setIndex) => (
            <Card key={setIndex}>
              <View style={styles.setHeader}>
                <Text style={styles.setLabel} accessibilityRole="header">
                  {copy("set", { number: setIndex + 1 })}
                </Text>
                {(sets.length > 1 || scoreless) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("removeSet", { number: setIndex + 1 })}
                    onPress={() => {
                      setError(null);
                      setSets((current) => current.filter((_, i) => i !== setIndex));
                    }}
                    style={({ pressed }) => [styles.remove, pressed && ui.pressed]}
                  >
                    <Text style={styles.removeText}>✕</Text>
                  </Pressable>
                )}
              </View>
              {(["team1", "team2"] as const).map((team) => (
                <View key={team} style={styles.scoreRow}>
                  <Text style={[styles.name, styles.scoreName]}>{names(team === "team1" ? team1 : team2)}</Text>
                  <TextInput
                    accessibilityLabel={t("games", {
                      team: names(team === "team1" ? team1 : team2),
                      number: setIndex + 1,
                    })}
                    value={set[team]}
                    onChangeText={(value) => setScore(setIndex, team, value)}
                    keyboardType="number-pad"
                    maxLength={2}
                    placeholder="0"
                    // Two digits fit the field, which doesn't grow.
                    maxFontSizeMultiplier={1.8}
                    placeholderTextColor={colors.muted}
                    style={[ui.input, styles.scoreInput]}
                  />
                </View>
              ))}
            </Card>
          ))}
          {sets.length < MAX_RECORDED_SETS && (
            <Action
              outline
              label={copy("addSet")}
              onPress={() => {
                setError(null);
                setSets((current) => [...current, { team1: "", team2: "" }]);
              }}
            />
          )}
        </View>
      )}

      {step === "confirm" && (
        // The match as the lists will show it.
        <View style={[ui.card, MATCH_CARD]}>
          <MatchCardContent match={preview} players={byId} />
        </View>
      )}

      {edit && step === "confirm" && (
        <View style={styles.actions}>
          {(["when", "players", "score"] as const).map((section) => (
            <Action
              key={section}
              outline
              label={t(`change.${section}`)}
              disabled={busy}
              onPress={() => go(section)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

/**
 * Types a player the group doesn't have yet into the match (MAR-547), as on the
 * web. A name the group already has, in any spelling, offers that player instead.
 */
function NewPlayerField({
  players,
  selected,
  onPick,
  onAdd,
}: {
  players: GroupPlayer[];
  selected: string[];
  onPick: (playerId: string) => void;
  onAdd: (name: string) => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("matches.wizard.newPlayer");
  const block = useRef<HostInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const scrollIntoView = useScrollIntoView();
  const [name, setName] = useState("");
  const existing = playerWithName(name, players);
  const picked = !!existing && selected.includes(existing.id);
  function submit() {
    if (!name.trim() || picked) return;
    if (existing) onPick(existing.id);
    else onAdd(name);
    setName("");
  }
  return (
    <View
      ref={block}
      collapsable={false}
      style={styles.newPlayer}
      // A player added above moves the field down, behind the bottom bar while the keyboard is open.
      onLayout={() => {
        if (input.current?.isFocused()) scrollIntoView?.(block.current);
      }}
    >
      {/* The message takes the label's place and the button sits beside the field, so whatever keeps
          the field above the keyboard keeps them too. */}
      <View accessibilityLiveRegion="polite">
        <Body muted>{existing ? t(picked ? "picked" : "exists", { name: existing.name }) : t("label")}</Body>
      </View>
      <View style={styles.newPlayerRow}>
        <TextInput
          ref={input}
          accessibilityLabel={t("label")}
          value={name}
          onChangeText={setName}
          onSubmitEditing={submit}
          // The keyboard stays up for the next name.
          submitBehavior="submit"
          maxLength={PLAYER_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          style={[ui.input, styles.newPlayerInput]}
        />
        <View style={styles.newPlayerButton}>
          <Action
            outline
            label={existing && !picked ? t("pick", { name: existing.name }) : t("add")}
            disabled={!name.trim() || picked}
            onPress={submit}
          />
        </View>
      </View>
    </View>
  );
}

/** The list in twos, for a two-column grid. */
function pairs<T>(items: readonly T[]): T[][] {
  return items.flatMap((item, i) => (i % 2 === 0 ? [items.slice(i, i + 2)] : []));
}

function StepperButton({
  icon,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.stepperButton, (pressed || disabled) && ui.pressed]}
    >
      <Icon name={icon} color={disabled ? colors.muted : colors.text} size={24} strokeWidth={2.5} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  note: { backgroundColor: colors.surface, borderRadius: theme.radius, padding: theme.space.md },
  list: { gap: theme.space.sm },
  newPlayer: { gap: theme.space.sm, marginTop: theme.space.sm },
  newPlayerRow: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  newPlayerInput: { flex: 1, minWidth: 0 },
  newPlayerButton: { maxWidth: "50%" },
  row: { flexDirection: "row", alignItems: "center", gap: theme.space.md, minHeight: 56 },
  progress: { backgroundColor: colors.court, flexDirection: "row", gap: 6, marginTop: -22, marginHorizontal: -16, padding: 16, borderBottomWidth: colors.headerRule, borderBottomColor: colors.line },
  segment: { height: 9, borderRadius: 5, flex: 1, backgroundColor: "#ffffff50" },
  complete: { backgroundColor: colors.sun },
  gridRow: { flexDirection: "row", gap: theme.space.sm },
  gridRowStacked: { flexDirection: "column" },
  tileStacked: { flex: 0 },
  // The empty half of an odd last row: Yoga sizes a tile's padding and border before sharing
  // the row, so this needs the same ones to keep the tile at half width.
  gridGap: { flex: 1, padding: 10, borderWidth: 2, borderColor: "transparent" },
  // Unselected on the card colour without a shadow; selected in yellow with the print shadow.
  tile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    minHeight: 68,
    padding: 10,
    borderRadius: theme.control,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chosen: { backgroundColor: colors.sun, borderColor: colors.ink, boxShadow: colors.shadow },
  tileName: { flex: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 15, lineHeight: 20 },
  chosenText: { color: colors.ink },
  tick: { color: colors.ink, fontFamily: theme.font.bold, fontSize: 16 },
  teamRow: { minHeight: 48 },
  name: { flex: 1, color: colors.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24 },
  teamPlayer: { flex: 1, gap: 2 },
  teamPlayerName: { color: colors.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24 },
  level: { color: colors.muted, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  check: { color: colors.accent, fontFamily: theme.font.body, fontSize: 20, minWidth: 24, textAlign: "center" },
  teamLabel: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20, lineHeight: 26 },
  stepper: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
  stepperButton: {
    width: 48,
    height: 48,
    borderRadius: theme.radius,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  day: { flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.space.xs },
  dayText: {
    flexShrink: 1,
    textAlign: "center",
    color: colors.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    lineHeight: 24,
  },
  // The set's name centred over its scores; removing it sits at the right.
  setHeader: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 44 },
  setLabel: { color: colors.text, fontFamily: theme.font.bold, fontSize: 17, lineHeight: 22, textAlign: "center" },
  remove: { position: "absolute", right: -8, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  removeText: { color: colors.muted, fontSize: 18 },
  scoreRow: { flexDirection: "row", alignItems: "center", gap: theme.space.md },
  scoreName: { minWidth: 0 },
  scoreInput: { width: 72, paddingHorizontal: 4, fontFamily: theme.font.heading, fontSize: 26, textAlign: "center", fontVariant: ["tabular-nums"] },
  actions: { gap: theme.space.sm },
  footerRow: { flexDirection: "row", gap: 12 },
  footerButton: { flex: 1 },
}));
