import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/avatar";
import { AccessibilityInfo, Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import { useTranslations } from "use-intl";
import { addMatchEvents, getMatchDetail, removeMatchEvent, type PlayerSummary } from "@padelaso/data/queries";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { isSampleGroup } from "@padelaso/domain/groups";
import type { Match, MatchEventType } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useMessage } from "../i18n/message";
import { useMounted } from "../groups/use-mounted";
import { inBackground, reportWriteFailure, settled } from "../writes/background";
import { theme, themedStyles, useColors } from "../theme";
import { Icon } from "../components/icon";
import { useStacked, WholeWords } from "../components/ui";
import { winnerOf } from "./matches";

type Event = { id: string; playerId: string; type: string };
type Players = ReadonlyMap<string, PlayerSummary>;


/**
 * «Eventos del partido» on the match screen: the list, newest first, and
 * «+ Añadir», which picks what happened and then who in one sheet (as the web).
 */
export function MatchEvents({
  match,
  players,
  revision,
  onEvents,
  onSaved,
}: {
  match: Match;
  players: Players;
  revision: number;
  /** The events shown, each time they change (for the match's combos); not called before they're read. */
  onEvents?: (events: readonly Event[]) => void;
  /** An event was added or removed on the server, even if this screen was left meanwhile. */
  onSaved: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("matches");
  const m = useMessage();
  const stacked = useStacked();
  const readOnly = isSampleGroup(match.groupId);
  const [detail, setDetailState] = useState<{ events: Event[]; version: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Shown before the server has them (./writes/background): added events, under the ID made
  // at the tap, and the IDs of events being removed.
  const [adding, setAdding] = useState<Event[]>([]);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const mounted = useMounted();
  // What the last write or read left, for the next queued write: a remove names its version.
  const latest = useRef<{ events: Event[]; version: number } | null>(null);
  // The server's ID for each event added from here, by the ID shown until it was saved.
  const savedIds = useRef(new Map<string, string>());
  const setDetail = (next: { events: Event[]; version: number }) => {
    latest.current = next;
    if (mounted.current) setDetailState(next);
  };

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let current = true;
    settled()
      .then(() => getMatchDetail(client, match.groupId, match.id))
      .then(
        (result) => {
          if (!current) return;
          if (result.status === "found") {
            setDetail({ events: result.events, version: result.version });
          }
        },
        () => {},
      );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setDetail only writes state and a ref
  }, [match.groupId, match.id, revision, reload]);

  const add = (type: MatchEventType, playerId: string) => {
    const client = supabase;
    if (!client) return;
    const shownId = Crypto.randomUUID();
    setAdding((list) => [...list, { id: shownId, playerId, type }]);
    setFresh(shownId);
    setOpen(false);
    void inBackground(async () => {
      const result = await addMatchEvents(client, {
        groupId: match.groupId, matchId: match.id, events: [{ playerId, type }], idempotencyKey: shownId,
      });
      if (result.status === "rejected") throw new Error(result.code);
      const savedId = result.addedEventIds[0];
      if (savedId) savedIds.current.set(shownId, savedId);
      setDetail({ events: result.events, version: result.version });
      onSaved();
    }).then(
      () => mounted.current && setAdding((list) => list.filter((event) => event.id !== shownId)),
      () => {
        if (mounted.current) setAdding((list) => list.filter((event) => event.id !== shownId));
        reportWriteFailure();
      },
    );
  };

  const remove = (event: Event) => {
    const client = supabase;
    if (!client) return;
    setRemoving((ids) => new Set(ids).add(event.id));
    const unhide = () =>
      mounted.current &&
      setRemoving((ids) => {
        const next = new Set(ids);
        next.delete(event.id);
        return next;
      });
    void inBackground(async () => {
      // An event added from here is removed once it's saved, under the server's ID.
      const eventId = savedIds.current.get(event.id) ?? event.id;
      // Gone already: its add failed, or someone removed it meanwhile.
      if (!latest.current?.events.some((saved) => saved.id === eventId)) return;
      const result = await removeMatchEvent(client, {
        groupId: match.groupId, matchId: match.id, eventId, expectedVersion: latest.current.version,
      });
      if (result.status === "rejected") throw new Error(result.code);
      setDetail({ events: result.events, version: result.version });
      onSaved();
    }).then(unhide, () => {
      unhide();
      reportWriteFailure();
      // Someone else changed the match meanwhile: show what it holds now.
      if (mounted.current) setReload((value) => value + 1);
    });
  };

  // An event added from here shows under its first ID until its add settles; one being removed is hidden.
  const shownIdOf = (id: string) => [...savedIds.current].find(([, saved]) => saved === id)?.[0];
  const stillAdding = new Set(adding.map((event) => event.id));
  const events = detail
    ? // eslint-disable-next-line react-hooks/refs -- savedIds is written just before the setDetail that shows it
      [...detail.events.filter((event) => !stillAdding.has(shownIdOf(event.id) ?? "")), ...adding]
        // eslint-disable-next-line react-hooks/refs -- as above
        .filter((event) => !removing.has(event.id) && !removing.has(shownIdOf(event.id) ?? ""))
        .reverse()
    : [];
  const eventsKey = detail ? events.map((event) => `${event.playerId}:${event.type}`).join(",") : null;
  const latestEvents = useRef(events);
  useEffect(() => {
    latestEvents.current = events;
  });
  useEffect(() => {
    if (eventsKey !== null) onEvents?.(latestEvents.current);
  }, [eventsKey, onEvents]);
  return (
    <View style={styles.section}>
      <View style={[styles.header, stacked && styles.stacked]}>
        <WholeWords accessibilityRole="header" label={t("detail.events")} style={styles.heading} />
        {!readOnly && (
          <Pressable
            accessibilityRole="button"
            disabled={!detail}
            onPress={() => setOpen(true)}
            hitSlop={8}
            style={({ pressed }) => [styles.add, pressed && styles.pressed]}
          >
            <Icon name="plus" color={colors.accent} size={14} strokeWidth={3} />
            <Text style={styles.addLabel}>{t("detail.add").toUpperCase()}</Text>
          </Pressable>
        )}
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
                  <View style={styles.tile}>
                    <Text style={styles.rowEmoji} allowFontScaling={false}>{config.emoji}</Text>
                  </View>
                  <WholeWords label={`${label} ${player?.name}`} style={[styles.text, styles.sentence]}>
                    {player
                      ? t.rich("events.by", {
                          event: label,
                          name: player.name,
                          player: (name) => <Text style={styles.label}>{player.emoji} {name}</Text>,
                        })
                      : <Text style={styles.label}>{label}</Text>}
                  </WholeWords>
                  {!readOnly && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("events.remove", { event: label })}
                      onPress={() => void remove(event)}
                      hitSlop={7}
                      style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                    >
                      <Text style={styles.removeMark} allowFontScaling={false}>✕</Text>
                    </Pressable>
                  )}
                </View>
              </Arrival>
            );
          })}
        </View>
      )}
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        {open && detail && (
          <AddEventSheet
            match={match}
            players={players}
            events={events}
            onClose={() => setOpen(false)}
            onPick={add}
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
  onPick,
}: {
  match: Match;
  players: Players;
  events: Event[];
  onClose: () => void;
  /** Saves in the background; the sheet closes at once. */
  onPick: (type: MatchEventType, playerId: string) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("matches");
  const common = useTranslations("common");
  const m = useMessage();
  const stacked = useStacked();
  const [type, setType] = useState<MatchEventType | null>(null);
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

  const add = (playerId: string) => {
    if (type) onPick(type, playerId);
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
                  style={({ pressed }) => [styles.choice, stacked && styles.choiceStacked, pressed && styles.pressed]}
                >
                  <View style={[styles.tile, styles.smallTile]}>
                    <Text style={styles.tileEmoji} allowFontScaling={false}>{event.emoji}</Text>
                  </View>
                  <WholeWords label={m(event.label)} style={styles.choiceLabel} numberOfLines={stacked ? undefined : 2} />
                  {count > 0 && <Text style={styles.count} allowFontScaling={false}>{count}</Text>}
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.players}>
            <View style={styles.picked}>
              <View style={[styles.tile, styles.smallTile]}>
                <Text style={styles.tileEmoji} allowFontScaling={false}>{config.emoji}</Text>
              </View>
              <View style={[styles.pickedText, stacked && styles.stacked]}>
                <WholeWords
                  label={m(config.label)}
                  style={[styles.label, styles.text, stacked && styles.ownLine]}
                  numberOfLines={stacked ? undefined : 1}
                />
                <Pressable accessibilityRole="button" onPress={() => setType(null)} hitSlop={10}>
                  <Text style={styles.addLabel}>{t("addEvent.change").toUpperCase()}</Text>
                </Pressable>
              </View>
            </View>
            {groups.map((group, index) => (
              <View key={index} style={styles.group}>
                {group.label && <Text style={styles.caption}>{group.label.toUpperCase()}</Text>}
                {group.players.map((player) => (
                  <Pressable
                    key={player.id}
                    accessibilityRole="button"
                    onPress={() => add(player.id)}
                    style={({ pressed }) => [styles.player, pressed && styles.pressed]}
                  >
                    <Avatar emoji={player.emoji} size="sm" />
                    <Text style={styles.label} numberOfLines={stacked ? undefined : 1}>{player.name}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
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
  // At the large text sizes: one under the other, each with the whole width.
  stacked: { flexDirection: "column", alignItems: "flex-start", gap: 4 },
  ownLine: { flex: 0 },
  heading: { flexShrink: 1, color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28 },
  add: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 4 },
  addLabel: { color: colors.accent, fontFamily: theme.font.semibold, fontSize: 11, letterSpacing: 0.9 },
  empty: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center", paddingVertical: theme.space.md },
  list: {
    overflow: "hidden", backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 3, borderRadius: 18,
    boxShadow: colors.shadow,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  rule: { borderTopWidth: 1.5, borderColor: colors.border },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  rowEmoji: { fontSize: 28, lineHeight: 34 },
  smallTile: { width: 38, height: 38 },
  tileEmoji: { fontSize: 30, lineHeight: 36 },
  text: { flex: 1, minWidth: 0 },
  label: { flexShrink: 1, color: colors.text, fontFamily: theme.font.bold, fontSize: 15, lineHeight: 20 },
  sentence: { color: colors.text, fontFamily: theme.font.semibold, fontSize: 15, lineHeight: 20 },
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
    borderWidth: 2.5, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.surface, boxShadow: `3px 3px 0 ${colors.line}`,
  },
  choiceStacked: { width: "100%" },
  choiceLabel: { color: colors.text, fontFamily: theme.font.bold, fontSize: 12, lineHeight: 14, textAlign: "center" },
  count: {
    position: "absolute", top: -8, right: -6, minWidth: 22, height: 22, borderRadius: 11, overflow: "hidden",
    borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.sun, color: colors.ink,
    fontFamily: theme.font.mono, fontSize: 11, lineHeight: 18, textAlign: "center", paddingHorizontal: 3,
  },
  players: { gap: 12 },
  picked: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 10,
    borderWidth: 2.5, borderStyle: "dashed", borderColor: colors.muted, borderRadius: 14,
  },
  pickedText: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  group: { gap: 8 },
  caption: { color: colors.muted, fontFamily: theme.font.semibold, fontSize: 10.5, letterSpacing: 0.8 },
  player: {
    flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 12,
    borderWidth: 2.5, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.surface, boxShadow: `3px 3px 0 ${colors.line}`,
  },
  close: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: theme.space.md, marginTop: theme.space.sm },
  closeLabel: { color: colors.muted, fontFamily: theme.font.bold, fontSize: 15 },
}));
