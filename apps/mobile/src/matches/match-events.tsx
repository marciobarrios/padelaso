import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import { useTranslations } from "use-intl";
import { addMatchEvents, getMatchDetail, removeMatchEvent, type PlayerSummary } from "@padelaso/data/queries";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import type { Match, MatchEventType } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { ErrorText } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import { winnerOf } from "./matches";

type Event = { id: string; playerId: string; type: string };
type Players = ReadonlyMap<string, PlayerSummary>;

const tiles = ["#c9f5e2", "#ffe14d", "#ffd0e6", "#b9c8ff"];
/** Cape's tile colours, steady per event type, as on the web. */
const tileOf = (type: string) => tiles[Math.max(EVENT_CONFIGS.findIndex((config) => config.type === type), 0) % tiles.length];

/**
 * «Eventos del partido» on the match screen: the list, newest first, and
 * «+ Añadir», which picks what happened and then who in one sheet (as the web).
 */
export function MatchEvents({ match, players, revision }: { match: Match; players: Players; revision: number }) {
  const styles = useStyles();
  const t = useTranslations("matches");
  const m = useMessage();
  const [detail, setDetail] = useState<{ events: Event[]; version: number } | null>(null);
  const [failed, setFailed] = useState<"load" | "remove" | null>(null);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    let current = true;
    getMatchDetail(supabase, match.groupId, match.id).then(
      (result) => {
        if (!current) return;
        if (result.status === "found") {
          setDetail({ events: result.events, version: result.version });
          setFailed((value) => (value === "load" ? null : value));
        } else setFailed("load");
      },
      () => current && setFailed("load"),
    );
    return () => {
      current = false;
    };
  }, [match.groupId, match.id, revision, reload]);

  const remove = async (event: Event) => {
    if (!supabase || !detail) return;
    setFailed(null);
    try {
      const result = await removeMatchEvent(supabase, {
        groupId: match.groupId, matchId: match.id, eventId: event.id, expectedVersion: detail.version,
      });
      if (result.status === "rejected") throw new Error(result.code);
      setDetail({ events: result.events, version: result.version });
    } catch {
      setFailed("remove");
      // Someone else changed the match meanwhile: show what it holds now.
      setReload((value) => value + 1);
    }
  };

  const events = detail ? [...detail.events].reverse() : [];
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.heading}>{t("detail.events")}</Text>
        <Pressable
          accessibilityRole="button"
          disabled={!detail}
          onPress={() => setOpen(true)}
          hitSlop={8}
          style={({ pressed }) => [styles.add, pressed && styles.pressed]}
        >
          <Text style={styles.addLabel}>+ {t("detail.add").toUpperCase()}</Text>
        </Pressable>
      </View>
      {detail && events.length === 0 && <Text style={styles.empty}>{t("events.empty")}</Text>}
      {events.length > 0 && (
        <View style={styles.list}>
          {events.map((event, index) => {
            const config = getEventConfig(event.type as MatchEventType);
            const player = players.get(event.playerId);
            const label = m(config.label);
            return (
              <Arrival key={event.id} active={event.id === fresh}>
                <View style={[styles.row, index > 0 && styles.rule]}>
                  <View style={[styles.tile, { backgroundColor: tileOf(event.type) }]}>
                    <Text style={styles.rowEmoji}>{config.emoji}</Text>
                  </View>
                  <Text style={[styles.text, styles.sentence]}>
                    {player
                      ? t.rich("events.by", {
                          event: label,
                          name: player.name,
                          player: (name) => <Text style={styles.label}>{player.emoji} {name}</Text>,
                        })
                      : <Text style={styles.label}>{label}</Text>}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("events.remove", { event: label })}
                    onPress={() => void remove(event)}
                    hitSlop={7}
                    style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.removeMark}>✕</Text>
                  </Pressable>
                </View>
              </Arrival>
            );
          })}
        </View>
      )}
      {failed === "remove" && <ErrorText>{t("addEvent.removeFailed")}</ErrorText>}
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        {open && detail && (
          <AddEventSheet
            match={match}
            players={players}
            events={detail.events}
            onClose={() => setOpen(false)}
            onAdded={(next, added) => {
              setDetail(next);
              setFresh(added);
              setOpen(false);
            }}
          />
        )}
      </Modal>
    </View>
  );
}

/** A just-added event drops in with a small bounce, unless the phone asks for less motion. */
function Arrival({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return;
      y.setValue(-12);
      Animated.spring(y, { toValue: 0, damping: 9, stiffness: 260, useNativeDriver: true }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [active, y]);
  return <Animated.View style={{ transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

function AddEventSheet({
  match,
  players,
  events,
  onClose,
  onAdded,
}: {
  match: Match;
  players: Players;
  events: Event[];
  onClose: () => void;
  onAdded: (detail: { events: Event[]; version: number }, added: string | null) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("matches");
  const common = useTranslations("common");
  const m = useMessage();
  const [type, setType] = useState<MatchEventType | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // One key per choice, so a retry after an unknown outcome never adds the event twice.
  const keys = useRef(new Map<string, string>());
  const config = type ? getEventConfig(type) : null;

  const counts = new Map<string, number>();
  for (const event of events) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  const winner = winnerOf(match);
  const teamOf = (team: readonly string[]) =>
    team.flatMap((id) => {
      const player = players.get(id);
      return player ? [{ ...player, id }] : [];
    });
  const groups =
    winner === null
      ? [{ label: null, players: teamOf(match.team1) }, { label: null, players: teamOf(match.team2) }]
      : [
          { label: t("card.winners"), players: teamOf(winner === 1 ? match.team1 : match.team2) },
          { label: t("addEvent.losers"), players: teamOf(winner === 1 ? match.team2 : match.team1) },
        ];

  const add = async (playerId: string) => {
    if (!supabase || !type || busy) return;
    const choice = `${type}:${playerId}`;
    const idempotencyKey = keys.current.get(choice) ?? Crypto.randomUUID();
    keys.current.set(choice, idempotencyKey);
    setBusy(true);
    setFailed(false);
    try {
      const result = await addMatchEvents(supabase, {
        groupId: match.groupId, matchId: match.id, events: [{ playerId, type }], idempotencyKey,
      });
      if (result.status === "rejected") throw new Error(result.code);
      onAdded({ events: result.events, version: result.version }, result.addedEventIds[0] ?? null);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.sheet} edges={["bottom"]}>
      <ScrollView contentContainerStyle={styles.sheetContent}>
        <View style={styles.grab} />
        <Text accessibilityRole="header" style={styles.sheetTitle}>{config ? t("who") : t("addEvent.title")}</Text>
        <Text style={styles.sheetHint}>{config ? t("addEvent.hint") : t("addEvent.what")}</Text>
        {!config ? (
          <View style={styles.grid}>
            {EVENT_CONFIGS.map((event) => {
              const count = counts.get(event.type) ?? 0;
              return (
                <Pressable
                  key={event.type}
                  accessibilityRole="button"
                  accessibilityLabel={count ? `${m(event.label)}, ${count}` : m(event.label)}
                  onPress={() => setType(event.type)}
                  style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
                >
                  <View style={[styles.tile, styles.smallTile, { backgroundColor: tileOf(event.type) }]}>
                    <Text style={styles.tileEmoji}>{event.emoji}</Text>
                  </View>
                  <Text style={styles.choiceLabel} numberOfLines={2}>{m(event.label)}</Text>
                  {count > 0 && <Text style={styles.count}>{count}</Text>}
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={[styles.players, busy && styles.busy]}>
            <View style={styles.picked}>
              <View style={[styles.tile, styles.smallTile, { backgroundColor: tileOf(config.type) }]}>
                <Text style={styles.tileEmoji}>{config.emoji}</Text>
              </View>
              <Text style={[styles.label, styles.text]} numberOfLines={1}>{m(config.label)}</Text>
              <Pressable accessibilityRole="button" onPress={() => setType(null)} hitSlop={10}>
                <Text style={styles.addLabel}>{t("addEvent.change").toUpperCase()}</Text>
              </Pressable>
            </View>
            {groups.map((group, index) => (
              <View key={index} style={styles.group}>
                {group.label && <Text style={styles.caption}>{group.label.toUpperCase()}</Text>}
                {group.players.map((player) => (
                  <Pressable
                    key={player.id}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void add(player.id)}
                    style={({ pressed }) => [styles.player, pressed && styles.pressed]}
                  >
                    <Text style={styles.playerEmoji}>{player.emoji}</Text>
                    <Text style={styles.label} numberOfLines={1}>{player.name}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
            {failed && <ErrorText>{t("addEvent.addFailed")}</ErrorText>}
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
          <Text style={styles.closeLabel}>{common("cancel")}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  section: { gap: 12 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
  heading: { flexShrink: 1, color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28 },
  add: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  addLabel: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 0.9 },
  empty: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center", paddingVertical: theme.space.md },
  list: {
    overflow: "hidden", backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 3, borderRadius: 18,
    boxShadow: colors.shadow,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  rule: { borderTopWidth: 1.5, borderColor: colors.border },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowEmoji: { fontSize: 18 },
  smallTile: { width: 38, height: 38, borderRadius: 11 },
  tileEmoji: { fontSize: 20 },
  text: { flex: 1, minWidth: 0 },
  label: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 15, lineHeight: 20 },
  sentence: { color: colors.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 20 },
  removeButton: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.tint },
  removeMark: { color: colors.muted, fontSize: 13 },
  pressed: { opacity: 0.7 },
  sheet: { flex: 1, backgroundColor: colors.surface },
  sheetContent: { padding: theme.space.md, gap: theme.space.sm, paddingBottom: theme.space.xl },
  grab: { alignSelf: "center", width: 70, height: 5, borderRadius: 3, backgroundColor: colors.tint, marginBottom: theme.space.sm },
  sheetTitle: { color: colors.text, fontFamily: theme.font.heading, fontSize: 26, textAlign: "center" },
  sheetHint: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center", marginBottom: theme.space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    width: "31.5%", minHeight: 92, alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 4,
    borderWidth: 2.5, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.surface, boxShadow: colors.shadow,
  },
  choiceLabel: { color: colors.text, fontFamily: theme.font.bold, fontSize: 12, lineHeight: 14, textAlign: "center" },
  count: {
    position: "absolute", top: -8, right: -6, minWidth: 22, height: 22, borderRadius: 11, overflow: "hidden",
    borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.sun, color: colors.ink,
    fontFamily: theme.font.mono, fontSize: 11, lineHeight: 18, textAlign: "center", paddingHorizontal: 3,
  },
  players: { gap: 12 },
  busy: { opacity: 0.6 },
  picked: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 10,
    borderWidth: 2.5, borderStyle: "dashed", borderColor: colors.muted, borderRadius: 14,
  },
  group: { gap: 8 },
  caption: { color: colors.muted, fontFamily: theme.font.mono, fontSize: 11, letterSpacing: 0.8 },
  player: {
    flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 12,
    borderWidth: 2.5, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.surface, boxShadow: colors.shadow,
  },
  playerEmoji: { fontSize: 22 },
  close: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: theme.space.md, marginTop: theme.space.sm },
  closeLabel: { color: colors.muted, fontFamily: theme.font.bold, fontSize: 15 },
}));
