"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { MatchCard } from "@/components/match/match-card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  MIN_MATCHES_FOR_RATE,
  getPlayerRivalries,
  getPlayerVersusMatches,
  namedRivalries,
  type PlayerRivalry,
} from "@padelaso/domain/stats";
import type { Match, Player, PlayerId } from "@padelaso/domain/types";

type Kind = "dominates" | "nemesis";

/**
 * «Rivalidades» on a player's page (MAR-484): «a quién dominas» and «tu
 * bestia negra» with the head-to-head record, in the second person on the
 * viewer's own page. Tapping one lists the matches between the two. Kept in
 * one block so a paid plan can hide it whole (MAR-247).
 */
export function PlayerRivalries({
  player,
  matches,
  players,
  own,
}: {
  player: Player;
  /** The player's matches: getPlayerRivalries counts only finished ones with a winner. */
  matches: readonly Match[];
  /** The group's players. Rivals missing from it (deleted) are never named. */
  players: readonly Player[];
  /** The page is the signed-in user's own player. */
  own: boolean;
}) {
  const t = useTranslations("players.profile.rivalries");
  const [open, setOpen] = useState<Kind | null>(null);
  const qualified = getPlayerRivalries(player.id, matches, players).some((r) => r.matches >= MIN_MATCHES_FOR_RATE);
  const named = namedRivalries(player.id, matches, players);
  const playerMap = new Map<PlayerId, Player>(players.map((p) => [p.id, p]));
  const label = (kind: Kind) =>
    own ? t(kind) : t(kind === "dominates" ? "dominatesOf" : "nemesisOf", { name: player.name });
  const openRival = open ? named[open] : null;

  return (
    <section aria-labelledby="rivalries-title" className="space-y-3 pt-4">
      <h2 id="rivalries-title" className="px-1 text-2xl">
        {t("title")}
      </h2>
      {!qualified ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            {own ? t("empty") : t("emptyOf", { name: player.name })}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {(["dominates", "nemesis"] as const).map((kind) => (
              <RivalryCard
                key={kind}
                kind={kind}
                label={label(kind)}
                rivalry={named[kind]}
                rival={named[kind] ? playerMap.get(named[kind].rivalId) : undefined}
                expanded={open === kind}
                onToggle={() => setOpen((current) => (current === kind ? null : kind))}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("rule", { count: MIN_MATCHES_FOR_RATE })}</p>
          {openRival && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium">
                {t("headToHead", { name: playerMap.get(openRival.rivalId)?.name ?? "" })}
              </h4>
              {getPlayerVersusMatches(player.id, openRival.rivalId, matches).map((match) => (
                <MatchCard key={match.id} match={match} playerMap={playerMap} highlightPlayerId={player.id} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RivalryCard({
  kind,
  label,
  rivalry,
  rival,
  expanded,
  onToggle,
}: {
  kind: Kind;
  label: string;
  rivalry: PlayerRivalry | null;
  rival: Player | undefined;
  expanded: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("players.profile.rivalries");
  if (!rivalry || !rival)
    return (
      <Card>
        <CardContent className="p-4 h-full flex flex-col gap-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{label}</span>
          <span className="text-sm text-muted-foreground mt-auto">{t("noClearRival")}</span>
        </CardContent>
      </Card>
    );
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-label={t("spoken", { rivalry: label, name: rival.name, wins: rivalry.wins, losses: rivalry.losses })}
      className="text-left rounded-4xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className={cn("h-full transition-colors hover:bg-muted/30", expanded && "bg-sun text-ink hover:bg-sun [&_.text-muted-foreground]:text-ink/70")}>
        <CardContent className="p-4 flex flex-col gap-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{label}</span>
          <div className="flex items-center gap-2 min-w-0">
            <PlayerAvatar emoji={rival.emoji} size="sm" />
            <span className="font-medium truncate">{rival.name}</span>
          </div>
          <span
            className={cn(
              "text-2xl font-heading font-bold tabular-nums",
              kind === "dominates" && cn("text-primary", expanded && "dark:text-ink"),
            )}
          >
            {t("record", { wins: rivalry.wins, losses: rivalry.losses })}
          </span>
        </CardContent>
      </Card>
    </button>
  );
}
