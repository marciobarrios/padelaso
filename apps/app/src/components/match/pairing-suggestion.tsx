"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Player, PlayerId } from "@padelaso/domain/types";
import { calibrationBadge, shownElo } from "@padelaso/domain/elo-display";
import { pairWinProbability, type PairingPlayer, type PairingSuggestion } from "@padelaso/domain/pairings";
import { Button } from "@/components/ui/button";
import { useMessage } from "@/i18n/message";
import { buildPlayerMap, cn } from "@/lib/utils";
import { teamTint } from "./team-colors";
import { Check, Scale } from "lucide-react";

/** Short Elo label for a player in the team picker, in the visitor's language. */
export function useEloLabel(): (player: PairingPlayer) => string {
  const t = useTranslations("matches.pairing");
  const m = useMessage();
  return (player) => {
    if (player.unrated) return t("newPlayer");
    // A rating reads as a code-like number: no digit grouping in any language.
    const rating = String(shownElo(player.rating));
    return player.provisional
      ? t("eloCalibrating", { rating, calibration: m(calibrationBadge(player.matches)) })
      : t("elo", { rating });
  };
}

/** Team 1's chance to win, in percent; team 2 gets the rest, so they add up to 100. */
export function team1Percent(players: PairingPlayer[], team1: PlayerId[], team2: PlayerId[]): number {
  return Math.round(pairWinProbability(players, team1, team2) * 100);
}

const sameTeam = (a: PlayerId[], b: PlayerId[]) => a.length === b.length && a.every((id) => b.includes(id));

interface PairingSuggestionCardProps {
  suggestion: PairingSuggestion;
  players: Player[];
  team1: PlayerId[];
  team2: PlayerId[];
  onUse: (team1: PlayerId[], team2: PlayerId[]) => void;
}

/**
 * The most balanced pairing by group Elo, offered as a one-tap option (MAR-243).
 * It never changes the teams by itself.
 */
export function PairingSuggestionCard({ suggestion, players, team1, team2, onUse }: PairingSuggestionCardProps) {
  const format = useFormatter();
  const t = useTranslations("matches.pairing");
  const common = useTranslations("common");
  const list = (items: string[]) => format.list(items, { type: "conjunction" });
  const playerMap = buildPlayerMap(players);
  const nameOf = (id: PlayerId) => playerMap.get(id)?.name ?? common("deletedPlayer");
  const names = (ids: PlayerId[]) => list(ids.map(nameOf));
  const { suggested } = suggestion;
  const inUse =
    (sameTeam(team1, suggested.team1) && sameTeam(team2, suggested.team2)) ||
    (sameTeam(team1, suggested.team2) && sameTeam(team2, suggested.team1));
  const suggestedPercent = team1Percent(suggestion.players, suggested.team1, suggested.team2);

  const namesWhere = (keep: (player: PairingPlayer) => boolean) =>
    suggestion.players.filter(keep).map((player) => nameOf(player.playerId));
  const newcomers = namesWhere((player) => player.unrated);
  const calibrating = namesWhere((player) => player.provisional && !player.unrated);
  const caveats = [
    calibrating.length > 0 && t("calibrating", { names: list(calibrating), count: calibrating.length }),
    newcomers.length > 0 && t("newcomers", { names: list(newcomers), count: newcomers.length }),
  ].filter((caveat): caveat is string => Boolean(caveat));

  return (
    <section aria-labelledby="pairing-suggestion-title" className="rounded-xl border-2 border-dashed border-border p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Scale className="size-4 text-primary shrink-0" aria-hidden />
        <h3 id="pairing-suggestion-title" className="text-sm font-medium">
          {t("title")}
        </h3>
      </div>

      <div className="space-y-1">
        <p className="text-sm tabular-nums">
          {t.rich("odds", {
            team1: names(suggested.team1),
            team2: names(suggested.team2),
            team1Percent: suggestedPercent,
            team2Percent: 100 - suggestedPercent,
            team1Names: (chunks) => <span className={cn("rounded-md px-1.5 py-0.5 font-bold box-decoration-clone", teamTint[1])}>{chunks}</span>,
            team2Names: (chunks) => <span className={cn("rounded-md px-1.5 py-0.5 font-bold box-decoration-clone", teamTint[2])}>{chunks}</span>,
            percent: (chunks) => <span className="font-medium">{chunks}</span>,
            muted: (chunks) => <span className="text-muted-foreground">{chunks}</span>,
          })}
        </p>
        <p className="text-xs text-muted-foreground">{t("oddsHint")}</p>
      </div>

      {inUse ? (
        <p className="flex items-center gap-1 text-xs font-medium text-primary">
          <Check className="size-3.5" aria-hidden />
          {t("inUse")}
        </p>
      ) : (
        <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => onUse(suggested.team1, suggested.team2)}>
          {t("use")}
        </Button>
      )}

      <p className="text-xs text-muted-foreground">
        {t("disclaimer")}
      </p>
      {caveats.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("roughEstimate", { caveats: list(caveats) })}
        </p>
      )}
    </section>
  );
}
