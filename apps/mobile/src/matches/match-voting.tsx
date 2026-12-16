import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { castMatchVote, listMatchVotes, removeMatchVote, type PlayerSummary } from "@padelaso/data/queries";
import { MIN_VOTES_FOR_WINNER, VOTE_CONFIGS, voteWinners } from "@padelaso/domain/events";
import type { Match, MatchVote, PlayerId, VoteType } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { Action, Body, Card, ErrorText, useStyles as useUIStyles } from "../components/ui";
import { useMounted } from "../groups/use-mounted";
import { theme, themedStyles } from "../theme";

/** The only category the web's match page shows. */
const MVP = VOTE_CONFIGS.find((config) => config.type === "mvp")!;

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
  // A saved vote shows at once, so the next tap acts on it; the read that follows confirms the tally.
  const saved = (voterPlayerId: PlayerId, voteType: VoteType, votedForPlayerId: PlayerId | null) => {
    setVotes((current) => {
      if (current?.matchId !== match.id) return current;
      const others = current.list.filter((vote) => !(vote.voterPlayerId === voterPlayerId && vote.voteType === voteType));
      const mine = votedForPlayerId
        ? [{ id: "", matchId: match.id, voterPlayerId, votedForPlayerId, voteType, createdAt: "" }]
        : [];
      return { matchId: match.id, list: [...others, ...mine] };
    });
    reread();
  };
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

  return (
    <MvpVote
      matchId={match.id}
      votes={list.filter((vote) => vote.voteType === MVP.type)}
      players={matchPlayers}
      viewerPlayerId={viewerPlayerId}
      onSaved={saved}
    />
  );
}

function MvpVote({
  matchId,
  votes,
  players,
  viewerPlayerId,
  onSaved,
}: {
  matchId: string;
  /** The MVP votes only. */
  votes: MatchVote[];
  players: PlayerSummary[];
  viewerPlayerId: PlayerId | null;
  onSaved: (voterPlayerId: PlayerId, voteType: VoteType, votedForPlayerId: PlayerId | null) => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const config = MVP;
  const voting = useTranslations("matches.voting");
  const t = useTranslations("native.match");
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

  const title = decided && winners.length > 0 ? voting("mvp") : voting("pickMvp");
  const winnerNames = winners.flatMap((id) => players.find((player) => player.id === id)?.name ?? []).join(", ");

  const vote = async (playerId: PlayerId) => {
    if (!supabase || !viewerPlayerId || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      // Tapping your own choice again takes the vote back, as on the web.
      const retract = myVote?.votedForPlayerId === playerId;
      if (retract)
        await removeMatchVote(supabase, { matchId, voterPlayerId: viewerPlayerId, voteType: config.type });
      else
        await castMatchVote(supabase, {
          matchId,
          voterPlayerId: viewerPlayerId,
          votedForPlayerId: playerId,
          voteType: config.type,
        });
      if (mounted.current) setChanging(false);
      onSaved(viewerPlayerId, config.type, retract ? null : playerId);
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
      {/* Once decided, a player of the match can still vote, or change their vote. */}
      {viewerPlayerId !== null && decided && !changing && (
        <Action
          outline
          label={myVote ? voting("change") : voting("cast")}
          disabled={saving}
          onPress={() => setChanging(true)}
        />
      )}
      {saveFailed && <ErrorText>{t("voteFailed")}</ErrorText>}
    </Card>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    header: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: theme.space.sm },
    title: {
      color: colors.muted,
      fontFamily: theme.font.body,
      fontSize: 15,
      lineHeight: 22,
      textTransform: "uppercase",
      letterSpacing: 1,
      flexShrink: 1,
    },
    winners: { color: colors.accent, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24, marginLeft: "auto" },
    rows: { gap: theme.space.sm },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.space.sm,
      minHeight: 48,
      paddingHorizontal: theme.space.sm,
      borderRadius: theme.radius,
    },
    choice: { borderWidth: 1, borderColor: colors.border, paddingVertical: theme.space.sm },
    mine: { borderColor: colors.accent, backgroundColor: "rgba(163, 230, 53, 0.12)" },
    emoji: { fontSize: 20, lineHeight: 26 },
    text: { flex: 1 },
    name: { color: colors.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 24 },
    winnerName: { color: colors.accent },
    count: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
    tally: { color: colors.muted, fontFamily: theme.font.body, fontSize: 17, fontVariant: ["tabular-nums"] },
    check: { color: colors.accent, fontSize: 18, width: 20, textAlign: "center" },
  }),
);
