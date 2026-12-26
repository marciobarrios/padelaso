import { useEffect, useState } from "react";
import { Avatar } from "../components/avatar";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { castMatchVote, listMatchVotes, removeMatchVote, type PlayerSummary } from "@padelaso/data/queries";
import { MIN_VOTES_FOR_WINNER, VOTE_CONFIGS, voteWinners } from "@padelaso/domain/events";
import type { Match, MatchVote, PlayerId, VoteType } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { Action, Body, Card, useStacked, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMounted } from "../groups/use-mounted";
import { inBackground, reportWriteFailure, settled } from "../writes/background";
import { theme, themedStyles, useColors } from "../theme";
import { Icon } from "../components/icon";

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
  onVotes,
  onVoted,
}: {
  match: Match;
  /** The group's players. A player of the match missing from it (deleted) is left out. */
  players: ReadonlyMap<string, PlayerSummary>;
  /** Changes whenever the match screen reads the match again. */
  revision: number;
  /** The votes shown, each time they change (for the match's story); not called before they're read. */
  onVotes: (votes: readonly MatchVote[]) => void;
  /** A vote was saved or taken back, even if this screen was left meanwhile. */
  onVoted: () => void;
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
    const client = supabase;
    // After the votes being saved, so a read never brings back the tally from before one.
    settled().then(() => listMatchVotes(client, match.id)).then(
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

  useEffect(() => {
    if (votes?.matchId === match.id) onVotes(votes.list);
  }, [votes, match.id, onVotes]);

  const reread = () => setReads((value) => value + 1);
  // A vote shows at once, so the next tap acts on it; the read after the write confirms the tally.
  const show = (voterPlayerId: PlayerId, voteType: VoteType, votedForPlayerId: PlayerId | null) => {
    setVotes((current) => {
      if (current?.matchId !== match.id) return current;
      const others = current.list.filter((vote) => !(vote.voterPlayerId === voterPlayerId && vote.voteType === voteType));
      const mine = votedForPlayerId
        ? [{ id: "", matchId: match.id, voterPlayerId, votedForPlayerId, voteType, createdAt: "" }]
        : [];
      return { matchId: match.id, list: [...others, ...mine] };
    });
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
      onShow={show}
      onSettled={reread}
      onVoted={onVoted}
    />
  );
}

function MvpVote({
  matchId,
  votes,
  players,
  viewerPlayerId,
  onShow,
  onSettled,
  onVoted,
}: {
  matchId: string;
  /** The MVP votes only. */
  votes: MatchVote[];
  players: PlayerSummary[];
  viewerPlayerId: PlayerId | null;
  /** Shows a vote, or none, for the voter before it's saved. */
  onShow: (voterPlayerId: PlayerId, voteType: VoteType, votedForPlayerId: PlayerId | null) => void;
  /** The write finished, whether it worked or not: read the votes again. */
  onSettled: () => void;
  /** The write worked: the group's other screens read again. */
  onVoted: () => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const stacked = useStacked();
  const colors = useColors();
  const config = MVP;
  const voting = useTranslations("matches.voting");
  const t = useTranslations("native.match");
  const mounted = useMounted();
  const [changing, setChanging] = useState(false);
  const [open, setOpen] = useState(false);

  const total = votes.length;
  const decided = total >= MIN_VOTES_FOR_WINNER;
  const winners = voteWinners(votes, config.type);
  const tally = new Map<PlayerId, number>();
  for (const vote of votes) tally.set(vote.votedForPlayerId, (tally.get(vote.votedForPlayerId) ?? 0) + 1);
  const myVote = viewerPlayerId ? votes.find((vote) => vote.voterPlayerId === viewerPlayerId) : undefined;
  const picking = viewerPlayerId !== null && (!decided || changing);

  const title = decided && winners.length > 0 ? voting("mvp") : voting("pickMvp");
  const winnerNames = winners.flatMap((id) => players.find((player) => player.id === id)?.name ?? []).join(", ");

  const vote = (playerId: PlayerId) => {
    const client = supabase;
    if (!client || !viewerPlayerId) return;
    const voterPlayerId = viewerPlayerId;
    // Tapping your own choice again takes the vote back, as on the web.
    const retract = myVote?.votedForPlayerId === playerId;
    const before = myVote?.votedForPlayerId ?? null;
    onShow(voterPlayerId, config.type, retract ? null : playerId);
    setChanging(false);
    void inBackground(() =>
      retract
        ? removeMatchVote(client, { matchId, voterPlayerId, voteType: config.type })
        : castMatchVote(client, { matchId, voterPlayerId, votedForPlayerId: playerId, voteType: config.type }),
    ).then(
      () => {
        onVoted();
        if (mounted.current) onSettled();
      },
      () => {
        if (mounted.current) {
          onShow(voterPlayerId, config.type, before);
          onSettled();
        }
        reportWriteFailure();
      },
    );
  };

  const summary = decided && winnerNames !== "" ? winnerNames : !decided && total > 0 ? voting("progress", { count: total }) : null;

  return (
    <View style={[ui.card, styles.card]}>
      {/* Folded until tapped, as on the web: the emoji tile, the title, who won or how many voted. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary ? `${title}, ${summary}` : title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.header, pressed && ui.pressed]}
      >
        <View style={styles.tile}>
          <Text style={styles.tileEmoji} allowFontScaling={false}>{config.emoji}</Text>
        </View>
        <View style={[styles.heading, stacked && styles.headingStacked]}>
          <WholeWords accessibilityRole="header" label={title} style={[styles.title, stacked && styles.ownLine]} />
          {decided && winnerNames !== "" && (
            <Text numberOfLines={stacked ? undefined : 1} style={styles.winners}>
              {winnerNames}
            </Text>
          )}
          {!decided && total > 0 && <Text style={styles.count}>{voting("progress", { count: total })}</Text>}
        </View>
        <View style={open && styles.flipped}>
          <Icon name="chevronDown" color={colors.text} size={20} strokeWidth={3} />
        </View>
      </Pressable>
      {open && (
        <View style={styles.body}>
          <View accessibilityRole={picking ? "radiogroup" : undefined} style={picking ? styles.grid : styles.rows}>
            {players.map((player) => {
              const count = tally.get(player.id) ?? 0;
              const countLabel = voting("votes", { count });
              if (picking) {
                const mine = myVote?.votedForPlayerId === player.id;
                return (
                  <Pressable
                    key={player.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: mine }}
                    accessibilityLabel={`${player.name}, ${countLabel}`}
                    accessibilityHint={mine ? t("voteRetractHint") : undefined}
                    onPress={() => vote(player.id)}
                    style={({ pressed }) => [styles.choice, stacked && styles.choiceStacked, mine && styles.mine, pressed && ui.pressed]}
                  >
                    <Avatar emoji={player.emoji} size="sm" />
                    <View style={styles.text}>
                      <Text numberOfLines={stacked ? undefined : 1} style={styles.name}>{player.name}</Text>
                      {count > 0 && <Text style={styles.count}>{countLabel}</Text>}
                    </View>
                    {mine && <Text style={styles.check}>✓</Text>}
                  </Pressable>
                );
              }
              const winner = decided && winners.includes(player.id);
              return (
                <View
                  key={player.id}
                  accessible
                  accessibilityLabel={`${player.name}, ${countLabel}`}
                  style={[styles.row, winner && styles.winnerRow]}
                >
                  <Avatar emoji={player.emoji} size="sm" />
                  <Text style={[styles.name, styles.text, winner && styles.winnerName]}>{player.name}</Text>
                  {winner && <Text style={styles.emoji}>{config.emoji}</Text>}
                  <Text style={styles.tally}>{count}</Text>
                </View>
              );
            })}
          </View>
          {picking && total > 0 && !decided && (
            <Text style={[styles.count, styles.centred]}>{voting("needed", { count: MIN_VOTES_FOR_WINNER })}</Text>
          )}
          {/* Once decided, a player of the match can still vote, or change their vote. */}
          {viewerPlayerId !== null && decided && !changing && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setChanging(true)}
              style={({ pressed }) => [styles.ghost, pressed && styles.ghostPressed]}
            >
              <Text style={styles.ghostText}>{myVote ? voting("change") : voting("cast")}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    card: { padding: 0, gap: 0 },
    header: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, padding: 12 },
    tile: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.sun, alignItems: "center", justifyContent: "center" },
    tileEmoji: { fontSize: 20 },
    heading: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
    // At the large text sizes: one under the other, each with the whole width.
    headingStacked: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
    ownLine: { flex: 0 },
    choiceStacked: { flexBasis: "100%" },
    title: { flex: 1, minWidth: 0, color: colors.text, fontFamily: theme.font.bold, fontSize: 16, lineHeight: 22 },
    winners: { flexShrink: 1, color: colors.accent, fontFamily: theme.font.bold, fontSize: 14 },
    flipped: { transform: [{ rotate: "180deg" }] },
    body: { gap: 12, padding: 16, borderTopWidth: 2, borderStyle: "dashed", borderColor: colors.border },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    rows: { gap: theme.space.sm },
    // Two columns: each choice takes half the row, less the gap.
    choice: {
      flexBasis: "45%",
      flexGrow: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.space.sm,
      minHeight: 48,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    mine: { borderColor: colors.accent, backgroundColor: `${colors.accent}1a` },
    row: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, minHeight: 44, padding: theme.space.sm, borderRadius: 12 },
    winnerRow: { backgroundColor: `${colors.accent}1a` },
    emoji: { fontSize: 16, lineHeight: 22 },
    text: { flex: 1, minWidth: 0 },
    name: { color: colors.text, fontFamily: theme.font.body, fontSize: 14, lineHeight: 20 },
    winnerName: { color: colors.accent, fontFamily: theme.font.bold },
    count: { color: colors.muted, fontFamily: theme.font.body, fontSize: 12, lineHeight: 16 },
    centred: { textAlign: "center" },
    tally: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, fontVariant: ["tabular-nums"] },
    check: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 16 },
    // The web's small ghost button: no border or fill until pressed.
    ghost: { minHeight: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
    ghostPressed: { backgroundColor: colors.tint },
    ghostText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 14 },
  }),
);
