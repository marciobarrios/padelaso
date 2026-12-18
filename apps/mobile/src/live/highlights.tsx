import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import { isLoaded } from "expo-font";
import { useTranslations } from "use-intl";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import type { MatchEventType } from "@padelaso/domain/types";
import type { NativeSnapshot } from "@padelaso/data/contracts";
import { Action, Body, Card } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import type { EventType, PendingTap, ScoreIntent } from "./score-queue";

type Player = NativeSnapshot["roster"][number];

/*
 * What a deleted player's row becomes (20261201100000_keep_results_on_player_deletion.sql).
 * The snapshot has no deleted flag, and the server refuses new events for them.
 */
const isDeleted = (player: Player) => player.name === "Jugador eliminado" && player.emoji === "👤";
type Row = { id: string; type: MatchEventType; playerId: string; state: "saved" | "sending" | "removing" };

/**
 * The live match's highlights (MAR-571): pick an event, then the player, and
 * it goes out through the scorer's queue like a score tap. The feed shows the
 * newest first, unsaved ones included, and undoes only the event picked.
 */
export function Highlights({
  snapshot,
  pending,
  disabled,
  onTap,
}: {
  snapshot: NativeSnapshot;
  pending: readonly PendingTap[];
  disabled: boolean;
  onTap: (intent: ScoreIntent) => boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("native.scorer.highlights");
  const common = useTranslations("common");
  const m = useMessage();
  const [choosing, setChoosing] = useState<EventType | null>(null);

  const roster = new Map(snapshot.roster.map((player) => [player.id, player]));
  const players = [...snapshot.team1, ...snapshot.team2].flatMap((id) => {
    const player = roster.get(id);
    return player && !isDeleted(player) ? [player] : [];
  });
  const nameOf = (id: string) => {
    const player = roster.get(id);
    return player && !isDeleted(player) ? player.name : common("deletedPlayer");
  };
  const describe = (type: MatchEventType) => {
    const config = getEventConfig(type);
    return `${config.emoji} ${m(config.label)}`;
  };

  const undoing = new Set(pending.flatMap(({ intent }) => (intent.kind === "event.undo" ? [intent.eventId] : [])));
  const saved = new Set(snapshot.events.map((event) => event.id));
  // A resent event whose first try was saved shows once, as saved.
  const sending = pending.flatMap(({ intent }): Row[] =>
    intent.kind === "event.create" && !saved.has(intent.eventId)
      ? [{ id: intent.eventId, type: intent.type, playerId: intent.playerId, state: "sending" }]
      : [],
  );
  const stored = snapshot.events.map(
    (event): Row => ({ ...event, state: undoing.has(event.id) ? "removing" : "saved" }),
  );
  // Both lists are oldest first, and unsaved events are newer than saved ones.
  const rows = [...sending.reverse(), ...stored.reverse()];

  const record = (player: Player) => {
    if (!choosing) return;
    const sent = onTap({ kind: "event.create", eventId: Crypto.randomUUID(), playerId: player.id, type: choosing });
    if (sent) setChoosing(null);
  };

  const undo = (row: Row) => {
    const values = { event: describe(row.type), player: nameOf(row.playerId) };
    Alert.alert(t("undoTitle"), t("undoDescription", values), [
      { text: common("cancel"), style: "cancel" },
      { text: t("undoConfirm"), style: "destructive", onPress: () => onTap({ kind: "event.undo", eventId: row.id }) },
    ]);
  };

  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.title, !isLoaded(theme.font.heading) && { fontFamily: undefined }]}>
        {t("title")}
      </Text>
      {choosing ? (
        <>
          <Body>{t("who", { event: describe(choosing) })}</Body>
          {players.map((player) => (
            <Action key={player.id} label={`${player.emoji} ${player.name}`} disabled={disabled} onPress={() => record(player)} />
          ))}
          <Action outline label={common("cancel")} onPress={() => setChoosing(null)} />
        </>
      ) : (
        <>
          <Body muted>{t("pick")}</Body>
          <View style={styles.chips}>
            {EVENT_CONFIGS.map((config) => (
              <Pressable
                key={config.type}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => setChoosing(config.type as EventType)}
                style={({ pressed }) => [styles.chip, (pressed || disabled) && styles.pressed]}
              >
                <Text style={styles.chipText} maxFontSizeMultiplier={1.5}>
                  {describe(config.type)}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {rows.length === 0 ? (
        <Body muted>{t("empty")}</Body>
      ) : (
        rows.map((row) => {
          const event = describe(row.type);
          const player = nameOf(row.playerId);
          return (
            <View key={row.id} style={styles.row}>
              <View style={styles.what}>
                <Body>{event}</Body>
                <Body muted>
                  {row.state === "saved" ? player : t(row.state, { player })}
                </Body>
              </View>
              {row.state === "saved" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("undoLabel", { event, player })}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => undo(row)}
                  style={({ pressed }) => [styles.undo, (pressed || disabled) && styles.pressed]}
                >
                  <Text style={styles.undoText} maxFontSizeMultiplier={1.5}>
                    {t("undo")}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })
      )}
    </Card>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    title: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20, lineHeight: 26 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm },
    // Outline buttons, as on the web: a 2 px ink border on the card colour.
    chip: {
      minHeight: 44,
      paddingHorizontal: theme.space.md,
      borderRadius: theme.control,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: colors.surface,
      justifyContent: "center",
    },
    chipText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
    row: { flexDirection: "row", alignItems: "center", gap: theme.space.md },
    what: { flex: 1 },
    undo: {
      minHeight: 44,
      paddingHorizontal: theme.space.md,
      borderRadius: theme.control,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: colors.surface,
      justifyContent: "center",
    },
    undoText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
    pressed: { opacity: 0.5 },
  }),
);
