"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import posthog from "posthog-js";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, ChevronDown } from "lucide-react";
import { invalidate, keys } from "@/lib/db-hooks";
import { castMatchVote, removeMatchVote } from "@/lib/supabase-mutations";
import { Match, MatchVote, Player, PlayerId } from "@padelaso/domain/types";
import { MIN_VOTES_FOR_WINNER, VoteConfig, voteWinners } from "@padelaso/domain/events";
import { cn } from "@/lib/utils";
import { useMessage } from "@/i18n/message";

interface MatchVotingProps {
  match: Match;
  votes: MatchVote[];
  players: Player[];
  currentUserPlayerId: PlayerId | null;
  config: VoteConfig;
}

export function MatchVoting({
  match,
  votes,
  players,
  currentUserPlayerId,
  config,
}: MatchVotingProps) {
  const t = useTranslations("matches.voting");
  const m = useMessage();
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [isChangingVote, setIsChangingVote] = useState(false);

  const matchPlayerIds = [...match.team1, ...match.team2];
  const matchPlayers = matchPlayerIds
    .map((id) => players.find((p) => p.id === id))
    .filter(Boolean) as Player[];

  // Filter votes for this category
  const categoryVotes = votes.filter((v) => v.voteType === config.type);
  const totalVotes = categoryVotes.length;

  // Current user's vote in this category
  const myVote = currentUserPlayerId
    ? categoryVotes.find((v) => v.voterPlayerId === currentUserPlayerId)
    : null;

  // Can the current user vote? Must be a match participant with a linked account
  const canVote =
    currentUserPlayerId !== null &&
    matchPlayerIds.includes(currentUserPlayerId);

  // Tally: count votes per player
  const tally = new Map<PlayerId, number>();
  for (const v of categoryVotes) {
    tally.set(v.votedForPlayerId, (tally.get(v.votedForPlayerId) ?? 0) + 1);
  }

  // Winner(s) only once MIN_VOTES_FOR_WINNER votes are in, as the share card shows them
  const hasEnoughVotes = totalVotes >= MIN_VOTES_FOR_WINNER;
  const winnerIds = voteWinners(categoryVotes, config.type);

  async function handleVote(playerId: PlayerId) {
    if (!currentUserPlayerId || loading) return;
    setLoading(true);
    try {
      if (myVote && myVote.votedForPlayerId === playerId) {
        // Tapping the same player retracts the vote
        await removeMatchVote(match.id, currentUserPlayerId, config.type);
      } else {
        await castMatchVote(
          match.id,
          currentUserPlayerId,
          playerId,
          config.type,
        );
        posthog.capture("match_vote_cast", { match_id: match.id, vote_type: config.type });
      }
      invalidate(keys.matchVotes(match.id));
      setIsChangingVote(false);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="gap-0">
      <button
        type="button"
        className="flex min-h-16 w-full items-center gap-3 p-3 text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-sun text-xl">
          {config.emoji}
        </span>
        <h3 className="min-w-0 flex-1 text-base font-extrabold [font-stretch:100%] tracking-normal">
          {config.type === "mvp"
            ? !hasEnoughVotes || winnerIds.length === 0
              ? t("pickMvp")
              : t("mvp")
            : m(config.label)}
        </h3>
        {hasEnoughVotes && winnerIds.length > 0 && (
          <span className="min-w-0 truncate text-sm font-bold text-primary">
            {winnerIds
              .map((id) => matchPlayers.find((p) => p.id === id)?.name)
              .join(", ")}
          </span>
        )}
        {!hasEnoughVotes && totalVotes > 0 && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("progress", { count: totalVotes })}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={cn("size-5 shrink-0 transition-transform", expanded && "rotate-180")}
          strokeWidth={3}
        />
      </button>

      {expanded && (
          <CardContent className="border-t-2 border-dashed p-4">
            {/* Voting cards */}
            {canVote && (!hasEnoughVotes || isChangingVote) && (
              <div className="grid grid-cols-2 gap-2 mb-3">
                {matchPlayers.map((player) => {
                  const isMyChoice = myVote?.votedForPlayerId === player.id;
                  const playerVoteCount = tally.get(player.id) ?? 0;
                  return (
                    <button
                      key={player.id}
                      disabled={loading}
                      onClick={() => handleVote(player.id)}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border p-3 transition-colors text-left",
                        isMyChoice
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-muted-foreground/50",
                      )}
                    >
                      <PlayerAvatar
                        emoji={player.emoji}
                        name={player.name}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">
                          {player.name}
                        </div>
                        {playerVoteCount > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {t("votes", { count: playerVoteCount })}
                          </div>
                        )}
                      </div>
                      {isMyChoice && (
                        <Check className="size-4 text-primary shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Results view (read-only or after enough votes) */}
            {(!canVote || (hasEnoughVotes && !isChangingVote)) && (
              <div className="space-y-2">
                {matchPlayers.map((player) => {
                  const playerVoteCount = tally.get(player.id) ?? 0;
                  const isWinner = winnerIds.includes(player.id);
                  return (
                    <div
                      key={player.id}
                      className={cn(
                        "flex items-center gap-2 rounded-lg p-2",
                        isWinner && "bg-primary/10",
                      )}
                    >
                      <PlayerAvatar
                        emoji={player.emoji}
                        name={player.name}
                        size="sm"
                      />
                      <span
                        className={cn(
                          "text-sm flex-1",
                          isWinner && "font-medium text-primary",
                        )}
                      >
                        {player.name}
                      </span>
                      {isWinner && (
                        <span className="text-sm">{config.emoji}</span>
                      )}
                      <span className="text-sm text-muted-foreground tabular-nums">
                        {playerVoteCount}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Once decided, a player of the match can still vote, or change their vote */}
            {canVote && hasEnoughVotes && !isChangingVote && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 w-full"
                onClick={() => setIsChangingVote(true)}
                disabled={loading}
              >
                {myVote ? t("change") : t("cast")}
              </Button>
            )}

            {/* Progress indicator when not enough votes */}
            {canVote && !hasEnoughVotes && totalVotes > 0 && (
              <p className="text-xs text-center text-muted-foreground">
                {t("needed", { count: MIN_VOTES_FOR_WINNER })}
              </p>
            )}
          </CardContent>
      )}
    </Card>
  );
}
