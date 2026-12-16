import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { castMatchVote, listMatchVotes, removeMatchVote, type PlayerSummary } from "@padelaso/data/queries";
import { MIN_VOTES_FOR_WINNER, VOTE_CONFIGS, voteWinners, type VoteConfig } from "@padelaso/domain/events";
import type { Match, MatchVote, PlayerId } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { Action, Body, Card, ErrorText, styles as ui } from "../components/ui";
import { useMessage } from "../i18n/message";
import { useMounted } from "../groups/use-mounted";
import { theme } from "../theme";

/** The categories the web's match page shows: only the MVP for now. */
const CONFIGS = VOTE_CONFIGS.filter((config) => config.type !== "jugada_del_partido");

/**
 * Match detail: vote the match's MVP, as on the web's match page (MAR-612).
 * Votes are read again whenever `revision` changes.
 */
export function MatchVoting({
  match,
  players,
  revision,
}: {
  match: Match;
  /** The group's players. A player of the match missing from it (deleted) is left out. */
  players: ReadonlyMap<string, PlayerSummary>;
  /** Changes whenever the match screen reads the match again. */
  revision: number;
}) {
  const t = useTranslations("native.match");
  const common = useTranslations("common");
  const userId = useAuth().state.session?.user.id;
  const [votes, setVotes] = useState<{ matchId: string; list: MatchVote[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    let current = true;
    listMatchVotes(supabase, match.id).then(
      (list) => {
        if (!current) return;
        setVotes({ matchId: match.id, list });
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [match.id, revision, reads]);

  const reread = () => setReads((value) => value + 1);
  const list = votes?.matchId === match.id ? votes.list : null;
  if (!list)
    return failed ? (
      <Card>
        <Body muted>{t("votesFailed")}</Body>
        <Action outline label={common("retry")} onPress={reread} />
      </Card>
    ) : null;

  // The match's players, in team order. Only a player of the match with a linked account votes.
  const matchPlayers = [...match.team1, ...match.team2].flatMap((id) => {
    const player = players.get(id);
    return player ? [player] : [];
  });
  const viewerPlayerId = userId ? (matchPlayers.find((player) => player.userId === userId)?.id ?? null) : null;

  return CONFIGS.map((config) => (
    <VoteCategory
      key={config.type}
      matchId={match.id}
      config={config}
      votes={list.filter((vote) => vote.voteType === config.type)}
      players={matchPlayers}
      viewerPlayerId={viewerPlayerId}
      onSaved={reread}
    />
  ));
}

function VoteCategory({
  matchId,
  config,
  votes,
  players,
  viewerPlayerId,
  onSaved,
}: {
  matchId: string;
  config: VoteConfig;
  /** This category's votes only. */
  votes: MatchVote[];
  players: PlayerSummary[];
  viewerPlayerId: PlayerId | null;
  onSaved: () => void;
}) {
  const voting = useTranslations("matches.voting");
  const t = useTranslations("native.match");
  const m = useMessage();
  const mounted = useMounted();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [changing, setChanging] = useState(false);

  const total = votes.length;
  const decided = total >= MIN_VOTES_FOR_WINNER;
  const winners = voteWinners(votes, config.type);
  const tally = new Map<PlayerId, number>();
  for (const vote of votes) tally.set(vote.votedForPlayerId, (tally.get(vote.votedForPlayerId) ?? 0) + 1);
  const myVote = viewerPlayerId ? votes.find((vote) => vote.voterPlayerId === viewerPlayerId) : undefined;
  const picking = viewerPlayerId !== null && (!decided || changing);

  const title =
    config.type === "mvp" ? (decided && winners.length > 0 ? voting("mvp") : voting("pickMvp")) : m(config.label);
  const winnerNames = winners.flatMap((id) => players.find((player) => player.id === id)?.name ?? []).join(", ");

  const vote = async (playerId: PlayerId) => {
    if (!supabase || !viewerPlayerId || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      // Tapping your own choice again takes the vote back, as on the web.
      if (myVote?.votedForPlayerId === playerId)
        await removeMatchVote(supabase, { matchId, voterPlayerId: viewerPlayerId, voteType: config.type });
      else
        await castMatchVote(supabase, {
          matchId,
          voterPlayerId: viewerPlayerId,
          votedForPlayerId: playerId,
          voteType: config.type,
        });
      if (mounted.current) setChanging(false);
      onSaved();
    } catch {
      if (mounted.current) setSaveFailed(true);
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <Card>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          {config.emoji} {title}
        </Text>
        {decided && winnerNames !== "" && <Text style={styles.winners}>{winnerNames}</Text>}
        {!decided && total > 0 && <Text style={styles.count}>{voting("progress", { count: total })}</Text>}
      </View>
      <View accessibilityRole={picking ? "radiogroup" : undefined} style={styles.rows}>
        {players.map((player) => {
          const count = tally.get(player.id) ?? 0;
          const countLabel = voting("votes", { count });
          if (picking) {
            const mine = myVote?.votedForPlayerId === player.id;
            return (
              <Pressable
                key={player.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: mine, disabled: saving }}
                accessibilityLabel={`${player.name}, ${countLabel}`}
                accessibilityHint={mine ? t("voteRetractHint") : undefined}
                disabled={saving}
                onPress={() => void vote(player.id)}
                style={({ pressed }) => [styles.row, styles.choice, mine && styles.mine, (pressed || saving) && ui.pressed]}
              >
                <Text style={styles.emoji} maxFontSizeMultiplier={1.5}>
                  {player.emoji}
                </Text>
                <View style={styles.text}>
                  <Text style={styles.name}>{player.name}</Text>
                  {count > 0 && <Text style={styles.count}>{countLabel}</Text>}
                </View>
                <Text style={styles.check}>{mine ? "✓" : ""}</Text>
              </Pressable>
            );
          }
          const winner = decided && winners.includes(player.id);
          return (
            <View
              key={player.id}
              accessible
              accessibilityLabel={`${player.name}, ${countLabel}`}
              style={[styles.row, winner && styles.mine]}
            >
              <Text style={styles.emoji} maxFontSizeMultiplier={1.5}>
                {player.emoji}
              </Text>
              <Text style={[styles.name, styles.text, winner && styles.winnerName]}>{player.name}</Text>
              {winner && <Text style={styles.emoji}>{config.emoji}</Text>}
              <Text style={styles.tally}>{count}</Text>
            </View>
          );
        })}
      </View>
      {picking && total > 0 && !decided && <Body muted>{voting("needed", { count: MIN_VOTES_FOR_WINNER })}</Body>}
      {viewerPlayerId !== null && decided && !changing && myVote && (
        <Action outline label={voting("change")} disabled={saving} onPress={() => setChanging(true)} />
      )}
      {saveFailed && <ErrorText>{t("voteFailed")}</ErrorText>}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.space.sm },
  title: {
    color: theme.color.muted,
    fontFamily: theme.font.body,
    fontSize: 15,
    lineHeight: 22,
    textTransform: "uppercase",
    letterSpacing: 1,
    flexShrink: 1,
  },
  winners: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24, marginLeft: "auto" },
  rows: { gap: theme.space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    minHeight: 48,
    paddingHorizontal: theme.space.sm,
    borderRadius: theme.radius,
  },
  choice: { borderWidth: 1, borderColor: theme.color.border, paddingVertical: theme.space.sm },
  mine: { borderColor: theme.color.accent, backgroundColor: "rgba(163, 230, 53, 0.12)" },
  emoji: { fontSize: 20, lineHeight: 26 },
  text: { flex: 1 },
  name: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24 },
  winnerName: { color: theme.color.accent },
  count: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
  tally: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 17, fontVariant: ["tabular-nums"] },
  check: { color: theme.color.accent, fontSize: 18, width: 20, textAlign: "center" },
});
