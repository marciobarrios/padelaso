import { useEffect, useState } from "react";
import { Alert, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import { cancelScheduledMatch, dropOutOfMatch, listGroupPlayers, saveScheduledMatch, type GroupPlayer } from "@padelaso/data/queries";
import { DEFAULT_SPOTS, MAX_COURT_NUMBER, MAX_PLACE_LENGTH, MAX_SPOTS, withSignUps } from "@padelaso/domain/scheduled-matches";
import type { ScheduledMatch } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { Avatar } from "../components/avatar";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { Action, Body, Card, ErrorText, Field, Screen, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMounted } from "../groups/use-mounted";
import { theme, themedStyles, useColors } from "../theme";
import { inBackground, reportWriteFailure } from "../writes/background";
import { DayCalendar } from "./day-calendar";
import { dayAgo, daysFromToday } from "./match-day";
import { MATCH_DAY, MATCH_TIME, sentenceStart, useHasStarted } from "./phone-clock";

const HOURS = [0, 4, 8, 12, 16, 20].map((first) => [0, 1, 2, 3].map((hour) => first + hour));
const MINUTES = [0, 20, 40].map((first) => [0, 5, 10, 15].map((minute) => first + minute));

/** `date` at another time of its day, on this phone's clock. */
function atTime(date: Date, hours: number, minutes: number) {
  const moved = new Date(date);
  moved.setHours(hours, minutes, 0, 0);
  return moved;
}

/** Proposes a match, or edits or cancels `match` (MAR-799). Day and time are this phone's own, as on the web. */
export function ScheduleMatchForm({ groupId, match: opened }: { groupId: string; match?: ScheduledMatch }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("matches.upcoming");
  const matches = useTranslations("matches");
  const record = useTranslations("native.record");
  const common = useTranslations("common");
  const format = useFormatter();
  const mounted = useMounted();
  // Players taken off since the form opened; one whose write fails comes back.
  const [takenOff, setTakenOff] = useState<string[]>([]);
  const match = opened && withSignUps(opened, [...opened.players, ...opened.waiting].filter((id) => !takenOff.includes(id)));
  const [startsAt, setStartsAt] = useState(() => (match ? new Date(match.startsAt) : atTime(dayAgo(-1), 20, 0)));
  const [place, setPlace] = useState(match?.place ?? "");
  const [court, setCourt] = useState(match?.courtNumber ? String(match.courtNumber) : "");
  const [spots, setSpots] = useState(match?.spots ?? DEFAULT_SPOTS);
  const [picking, setPicking] = useState<"day" | "time" | null>(null);
  const [problem, setProblem] = useState<"past" | "courtInvalid" | "saveFailed" | null>(null);
  const [busy, setBusy] = useState(false);
  // The same clock the time was picked on, so what shows is what's saved.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  function pick(field: "day" | "time") {
    Keyboard.dismiss();
    setProblem(null);
    setPicking(field);
  }

  /** Home, under this screen, reads the matches again on the way back. */
  async function write(run: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await run();
      if (mounted.current) router.back();
    } catch {
      if (!mounted.current) return;
      setProblem("saveFailed");
      setBusy(false);
    }
  }

  function save() {
    const client = supabase;
    if (busy || !client) return;
    Keyboard.dismiss();
    // A match that already started keeps its time while its place or court is corrected.
    const sameTime = match && startsAt.getTime() === Date.parse(match.startsAt);
    if (!sameTime && startsAt.getTime() <= Date.now()) return setProblem("past");
    const courtNumber = court.trim() === "" ? null : Number(court);
    if (courtNumber !== null && !(Number.isInteger(courtNumber) && courtNumber >= 1 && courtNumber <= MAX_COURT_NUMBER))
      return setProblem("courtInvalid");
    const details = { startsAt: sameTime ? match.startsAt : startsAt.toISOString(), place: place.trim() || null, courtNumber, spots };
    void write(() => saveScheduledMatch(client, { groupId, id: match?.id, details }));
  }

  function confirmCancel(id: string) {
    const client = supabase;
    if (busy || !client) return;
    Alert.alert(t("cancel.title"), t("cancel.description"), [
      { text: t("cancel.keep"), style: "cancel" },
      { text: t("cancel.title"), style: "destructive", onPress: () => void write(() => cancelScheduledMatch(client, id)) },
    ]);
  }

  function takeOff(id: string, playerId: string) {
    const client = supabase;
    if (!client) return;
    setTakenOff((current) => [...current, playerId]);
    // Home waits for this write before it reads the matches again.
    void inBackground(() => dropOutOfMatch(client, id, playerId)).catch(() => {
      setTakenOff((current) => current.filter((other) => other !== playerId));
      reportWriteFailure();
    });
  }

  const moreSpots = (by: number) => setSpots((current) => Math.min(MAX_SPOTS, Math.max(1, current + by)));
  const option = (key: number, label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.selected, pressed && ui.pressed]}
    >
      <Text style={[styles.optionText, selected && styles.selectedText]} maxFontSizeMultiplier={1.4}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen
      footer={
        <>
          {problem && (
            <ErrorText>
              {problem === "past" ? t("form.past") : problem === "courtInvalid" ? record("courtInvalid") : common("saveFailed")}
            </ErrorText>
          )}
          <Action label={busy ? record("saving") : match ? matches("saveChanges") : t("form.submit")} disabled={busy} onPress={save} />
        </>
      }
    >
      <Card>
        <Picked label={t("form.day")} value={sentenceStart(format.dateTime(startsAt, { ...MATCH_DAY, timeZone }))} onPress={() => pick("day")} />
        <Picked label={t("form.time")} value={format.dateTime(startsAt, { ...MATCH_TIME, timeZone })} onPress={() => pick("time")} />
        <Field label={t("form.place")} value={place} onChangeText={setPlace} maxLength={MAX_PLACE_LENGTH} editable={!busy} returnKeyType="done" />
        <Field
          label={t("form.court")}
          value={court}
          onChangeText={(value) => {
            setCourt(value);
            setProblem(null);
          }}
          keyboardType="number-pad"
          maxLength={2}
          editable={!busy}
          returnKeyType="done"
        />
        <View style={ui.field}>
          <Body muted>{t("form.spots")}</Body>
          {/* One control for screen readers, which change it by swiping up or down. */}
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={t("form.spots")}
            accessibilityValue={{ min: 1, max: MAX_SPOTS, now: spots, text: String(spots) }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={({ nativeEvent }) => !busy && moreSpots(nativeEvent.actionName === "increment" ? 1 : -1)}
            style={styles.stepper}
          >
            <Pressable disabled={busy || spots <= 1} onPress={() => moreSpots(-1)} style={({ pressed }) => [styles.step, (pressed || spots <= 1) && ui.pressed]}>
              <Icon name="chevronLeft" color={colors.text} size={22} />
            </Pressable>
            <Text style={styles.spots}>{spots}</Text>
            <Pressable disabled={busy || spots >= MAX_SPOTS} onPress={() => moreSpots(1)} style={({ pressed }) => [styles.step, (pressed || spots >= MAX_SPOTS) && ui.pressed]}>
              <Icon name="chevronRight" color={colors.text} size={22} />
            </Pressable>
          </View>
        </View>
        {match && spots < match.players.length && (
          <View accessibilityLiveRegion="polite">
            <Body muted>{t("form.fewerSpots")}</Body>
          </View>
        )}
      </Card>
      {match && <SignUps match={match} disabled={busy} onTakeOff={(playerId) => takeOff(match.id, playerId)} />}
      {match && <Action outline destructive label={t("cancel.title")} disabled={busy} onPress={() => confirmCancel(match.id)} />}

      <DayCalendar
        visible={picking === "day"}
        upcoming
        daysAgo={daysFromToday(startsAt)}
        onPick={(days) => {
          setStartsAt(atTime(dayAgo(days), startsAt.getHours(), startsAt.getMinutes()));
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
      <Sheet visible={picking === "time"} title={t("form.time")} onClose={() => setPicking(null)}>
        <View style={styles.grid}>
          {HOURS.map((row) => (
            <View key={row[0]} style={styles.row}>
              {row.map((hour) =>
                option(
                  hour,
                  // Any day without a clock change will do: only its hour shows.
                  format.dateTime(new Date(Date.UTC(2026, 0, 1, hour)), { hour: "numeric", timeZone: "UTC" }),
                  startsAt.getHours() === hour,
                  () => setStartsAt(atTime(startsAt, hour, startsAt.getMinutes())),
                ),
              )}
            </View>
          ))}
          <View style={styles.divider} />
          {MINUTES.map((row) => (
            <View key={row[0]} style={styles.row}>
              {row.map((minute) =>
                option(minute, `:${String(minute).padStart(2, "0")}`, startsAt.getMinutes() === minute, () => {
                  setStartsAt(atTime(startsAt, startsAt.getHours(), minute));
                  setPicking(null);
                }),
              )}
            </View>
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

/**
 * Who's in and who's waiting, each a button that asks to take them off the
 * match, as on the web (MAR-811). Only the proposer and the group's admins get
 * to this form. Gone once the match starts: nobody can sign up again then, so
 * a mistake couldn't be undone.
 */
function SignUps({ match, disabled, onTakeOff }: { match: ScheduledMatch; disabled: boolean; onTakeOff: (playerId: string) => void }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("matches.upcoming");
  const common = useTranslations("common");
  const members = useTranslations("groups.memberActions");
  const hasStarted = useHasStarted(match.startsAt);
  const [players, setPlayers] = useState<GroupPlayer[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    let current = true;
    listGroupPlayers(supabase, match.groupId).then(
      (found) => current && setPlayers(found),
      () => current && setPlayers("failed"),
    );
    return () => {
      current = false;
    };
  }, [match.groupId, attempt]);

  if (hasStarted || match.players.length === 0 || !players) return null;
  if (players === "failed")
    return (
      <Card>
        <ErrorText>{t("loadFailed")}</ErrorText>
        <Action
          outline
          label={common("retry")}
          onPress={() => {
            setPlayers(null);
            setAttempt((value) => value + 1);
          }}
        />
      </Card>
    );

  const confirm = (player: GroupPlayer) =>
    Alert.alert(t("remove.title", { name: player.name }), t("remove.description"), [
      { text: common("cancel"), style: "cancel" },
      { text: members("removeAction"), style: "destructive", onPress: () => onTakeOff(player.id) },
    ]);
  const list = (label: string, ids: string[]) =>
    ids.length > 0 && (
      <View style={ui.field}>
        <Body muted>{label}</Body>
        <View style={styles.signUps}>
          {ids
            .flatMap((id) => players.find((player) => player.id === id) ?? [])
            .map((player) => (
              <Pressable
                key={player.id}
                accessibilityRole="button"
                accessibilityLabel={t("remove.title", { name: player.name })}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => confirm(player)}
                style={({ pressed }) => [styles.signUp, (pressed || disabled) && ui.pressed]}
              >
                <Avatar emoji={player.emoji} size="sm" />
                <Text numberOfLines={1} style={styles.signUpName}>{player.name}</Text>
                <Icon name="x" color={colors.text} size={16} />
              </Pressable>
            ))}
        </View>
      </View>
    );

  return (
    <Card>
      {list(t("playing"), match.players)}
      {list(t("waiting"), match.waiting)}
    </Card>
  );
}

/** A field whose value is picked in a sheet. */
function Picked({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  return (
    <View style={ui.field}>
      <Body muted>{label}</Body>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        onPress={onPress}
        style={({ pressed }) => [ui.input, styles.picked, pressed && ui.pressed]}
      >
        <WholeWords label={value} style={styles.pickedText} />
        <Icon name="chevronDown" color={colors.accent} size={18} />
      </Pressable>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    picked: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
    pickedText: { flex: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 17, lineHeight: 24 },
    stepper: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
    step: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: theme.control, borderWidth: 2, borderColor: colors.line },
    spots: { minWidth: 48, textAlign: "center", color: colors.text, fontFamily: theme.font.bold, fontSize: 20, lineHeight: 28 },
    signUps: { flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm },
    signUp: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      maxWidth: "100%",
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: theme.control,
      borderWidth: 2,
      borderColor: colors.line,
    },
    signUpName: { flexShrink: 1, color: colors.text, fontFamily: theme.font.semibold, fontSize: 16, lineHeight: 22 },
    grid: { width: "100%", maxWidth: 420, alignSelf: "center", gap: theme.space.xs },
    row: { flexDirection: "row", gap: theme.space.xs },
    divider: { height: 2, marginVertical: theme.space.sm, backgroundColor: colors.border },
    option: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: theme.control, borderWidth: 2, borderColor: "transparent" },
    optionText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
    selected: { backgroundColor: colors.sun, borderColor: colors.ink },
    selectedText: { color: colors.ink },
  }),
);
