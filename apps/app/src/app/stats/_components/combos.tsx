"use client";

import { useTranslations } from "next-intl";
import { getEventConfig } from "@padelaso/domain/events";
import { rankUnlockedCombos, type FunAwardResult } from "@padelaso/domain/stats";
import type { MatchEventType, Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerLink } from "@/components/players/player-link";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

/** «2× Ace», «Bandeja»: each event a combo needs, once per type. */
function comboParts(events: MatchEventType[]) {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) counts.set(event, (counts.get(event) ?? 0) + 1);
  return [...counts.entries()].map(([type, count]) => ({ type, count, config: getEventConfig(type) }));
}

/**
 * «Combos»: event combos a player pulled off in one match, for the period.
 * Only the unlocked ones, most-repeated first; each shows the combo it takes
 * and who did it how many times. Filtered by one player, just their count.
 */
export function CombosSection({
  awards,
  playerMap,
  selectedPlayer,
}: {
  /** Every combo, unlocked or not (as computeFunAwards returns them). */
  awards: FunAwardResult[];
  playerMap: Map<PlayerId, Player>;
  selectedPlayer: PlayerId | null;
}) {
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  if (unlocked.length === 0) return null;
  return (
    <section aria-labelledby="combos-title" className="space-y-3 pt-6">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h3 id="combos-title" className="scroll-mt-6 text-2xl">
          {t("combos")}
        </h3>
        <span className="shrink-0 rounded-full bg-[#c9f5e2] px-2 py-0.5 font-mono text-xs font-semibold text-ink tabular-nums">
          {t("combosUnlocked", { unlocked: unlocked.length, total: awards.length })}
        </span>
      </div>
      <p className="px-1 text-xs text-muted-foreground">{t("combosIntro")}</p>
      <ul className="space-y-2">
        {unlocked.map((award) => {
          const [leader, ...rest] = award.leaders;
          const top = playerMap.get(leader.playerId);
          return (
            <li key={award.id}>
              <Card>
                <CardContent className="space-y-3 p-3">
                  <div className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-12 shrink-0 place-items-center rounded-[12px] border-2 border-line bg-[#c9f5e2] text-2xl"
                    >
                      {award.emoji}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h4 className="text-base font-extrabold [font-stretch:100%] tracking-normal">{m(award.title)}</h4>
                      <p className="flex flex-wrap items-center gap-1 text-xs">
                        {comboParts(award.events).map(({ type, count, config }, index) => (
                          <span key={type} className="contents">
                            {index > 0 && <span aria-hidden="true" className="font-bold text-muted-foreground">+</span>}
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                              <span aria-hidden="true">{config.emoji}</span>
                              {count > 1 && <span className="font-semibold tabular-nums">{count}×</span>}
                              <span>{m(config.label)}</span>
                            </span>
                          </span>
                        ))}
                      </p>
                    </div>
                  </div>
                  {top && (
                    <div
                      className={cn(
                        "flex items-center gap-2 rounded-[12px] px-2.5 py-2",
                        selectedPlayer ? "bg-muted/60" : "bg-sun text-ink",
                      )}
                    >
                      {selectedPlayer ? (
                        <span className="flex-1 text-sm">{t("combosYours")}</span>
                      ) : (
                        <PlayerLink player={top} className="min-w-0 flex-1 gap-2">
                          <PlayerAvatar emoji={top.emoji} size="sm" />
                          <span className="truncate text-sm font-semibold underline-offset-2 group-hover/player:underline">
                            {top.name}
                          </span>
                        </PlayerLink>
                      )}
                      <span className="shrink-0 text-sm font-bold tabular-nums">
                        {t("times", { count: leader.count })}
                      </span>
                    </div>
                  )}
                  {!selectedPlayer && rest.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5">
                      {rest.map((other) => {
                        const player = playerMap.get(other.playerId);
                        if (!player) return null;
                        return (
                          <li key={other.playerId}>
                            <PlayerLink
                              player={player}
                              className="gap-1.5 rounded-full border-2 border-line py-0.5 pr-2.5 pl-1 text-xs"
                            >
                              <PlayerAvatar emoji={player.emoji} size="sm" className="size-5 text-xs" />
                              <span className="underline-offset-2 group-hover/player:underline">{player.name}</span>
                              <span className="text-muted-foreground tabular-nums">· {other.count}</span>
                            </PlayerLink>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The season's top three combos, high in Temporada: a row of small cards and a
 * link down to every combo. Nothing when nobody has one yet.
 */
export function CombosPreview({
  awards,
  playerMap,
  selectedPlayer,
}: {
  awards: FunAwardResult[];
  playerMap: Map<PlayerId, Player>;
  selectedPlayer: PlayerId | null;
}) {
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  if (unlocked.length === 0) return null;
  return (
    <section aria-labelledby="combos-preview-title" className="space-y-2 pt-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <h3 id="combos-preview-title" className="text-xl">
          {t("combosTop")}
        </h3>
        <a
          href="#combos-title"
          className="flex min-h-11 items-center text-[11px] font-semibold uppercase tracking-[.08em] text-primary underline-offset-4 hover:underline"
        >
          {t("combosSeeAll", { count: unlocked.length })}
        </a>
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {unlocked.slice(0, 3).map((award) => {
          const leader = award.leaders[0];
          const player = playerMap.get(leader.playerId);
          return (
            <li
              key={award.id}
              className="flex min-w-0 flex-col items-center gap-1 rounded-[16px] border-[3px] border-line bg-card p-2.5 text-center shadow-print"
            >
              <span
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-[12px] border-2 border-line bg-[#c9f5e2] text-2xl"
              >
                {award.emoji}
              </span>
              <span className="line-clamp-2 w-full text-[13px] leading-tight font-extrabold hyphens-auto">{m(award.title)}</span>
              <span className="w-full truncate text-xs text-muted-foreground">
                {selectedPlayer || !player
                  ? t("times", { count: leader.count })
                  : t("combosLeader", { name: player.name, count: leader.count })}
              </span>
              {/* Others who pulled it off too: «+1», read out as «y 1 jugador más». */}
              {!selectedPlayer && award.leaders.length > 1 && (
                <span className="rounded-full border-2 border-line px-1.5 font-mono text-[11px] font-semibold tabular-nums">
                  <span aria-hidden="true">+{award.leaders.length - 1}</span>
                  <span className="sr-only">{t("combosOthers", { count: award.leaders.length - 1 })}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
