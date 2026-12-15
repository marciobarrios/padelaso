"use client";

import { DetailLink } from "@/components/layout/detail-link";
import { useFormatter, useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Player, Match, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { Trophy } from "lucide-react";
import { cn, getSetWins } from "@/lib/utils";
import { matchDay } from "@/i18n/config";
import { getMatchTeamLabel, getMatchTeamSlots } from "@padelaso/domain/matches";

interface MatchCardProps {
  match: Match;
  playerMap: Map<PlayerId, Player>;
  highlightPlayerId?: PlayerId;
}

export function MatchCard(props: MatchCardProps) {
  return (
    <DetailLink href={`/matches/${props.match.id}`} className="block rounded-xl">
      <Scoreboard {...props} />
    </DetailLink>
  );
}

export function Scoreboard({
  match,
  playerMap,
  highlightPlayerId,
  detail = false,
}: MatchCardProps & { detail?: boolean }) {
  const format = useFormatter();
  const t = useTranslations("matches.card");
  const common = useTranslations("common");
  const creator = match.createdBy && [...playerMap.values()].find((p) => p.userId === match.createdBy);
  const date = format.dateTime(new Date(match.date), matchDay);
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  const winner = team1Wins === team2Wins ? null : team1Wins > team2Wins ? 0 : 1;
  const teams = [match.team1, match.team2];
  const names = teams.map((team) => getMatchTeamLabel(getMatchTeamSlots(team, playerMap), common("deletedPlayer")));

  const metadata = (
    <div
      className={cn(
        "flex items-center justify-between gap-2 text-xs",
        detail ? "pb-3 text-white" : "border-b-2 border-dashed px-3.5 py-2 text-muted-foreground",
      )}
    >
      <span className="min-w-0 break-words">{creator ? t("createdBy", { date, name: creator.name }) : date}</span>
      {match.courtNumber && <span className="shrink-0">{t("court", { number: match.courtNumber })}</span>}
    </div>
  );
  return (
    <>
      {detail && metadata}
      <Card className="gap-0">
        <CardContent className="p-0">
          {!detail && metadata}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 px-3.5 py-3">
            {teams.map((team, index) => {
              const mine = highlightPlayerId && team.includes(highlightPlayerId);
              return (
                <div key={index} className="contents">
                  <div
                    className={cn(
                      "flex min-w-0 gap-2",
                      match.sets.length > 3
                        ? "flex-col"
                        : match.sets.length > 1
                          ? "flex-col min-[376px]:flex-row min-[376px]:items-center"
                          : "items-center",
                    )}
                  >
                    <div className="flex -space-x-2">
                      {getMatchTeamSlots(team, playerMap).map(({ id, player }, i) =>
                        player ? (
                          <PlayerAvatar key={id ?? i} emoji={player.emoji} name={player.name} size="sm" />
                        ) : (
                          <DeletedPlayerAvatar key={id ?? i} />
                        ),
                      )}
                    </div>
                    <span
                      className={cn(
                        "min-w-0 [overflow-wrap:anywhere] text-[15px] font-bold",
                        mine && winner !== null && (winner === index ? "text-primary" : "text-destructive"),
                      )}
                    >
                      {names[index]}
                    </span>
                  </div>
                  <div className="flex gap-1 font-heading text-2xl tabular-nums">
                    {match.sets.map(({ team1Score, team2Score }, set) => {
                      const score = index === 0 ? team1Score : team2Score;
                      const won = score > (index === 0 ? team2Score : team1Score);
                      return (
                        <span
                          key={set}
                          aria-hidden="true"
                          className={cn(
                            "grid min-h-8 w-8 place-items-center rounded-[8px] sm:w-10",
                            won ? "bg-sun text-ink" : "text-muted-foreground",
                            detail && "text-3xl min-h-10",
                            match.sets.length > 3 && "w-6 text-xl sm:w-8",
                          )}
                        >
                          {score}
                        </span>
                      );
                    })}
                    {match.sets.length > 1 && (
                      <span
                        className={cn(
                          "min-w-7 border-l-2 pl-1.5 text-right text-lg self-center",
                          winner === index ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {match.sets.reduce((sum, set) => sum + (index === 0 ? set.team1Score : set.team2Score), 0)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="sr-only">
            {match.sets.map((set, i) => (
              <span key={i}>{t("setScore", { number: i + 1, team1: set.team1Score, team2: set.team2Score })}</span>
            ))}
          </div>
          {detail && winner !== null && (
            <div className="flex items-center gap-2 border-t-2 border-dashed px-4 py-3 font-bold">
              <Trophy className="size-5 shrink-0" />
              <span className="rounded-full bg-[#3ddc97] px-3 py-1 text-ink break-words">{names[winner]}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
