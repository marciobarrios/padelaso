import { useTranslations } from "next-intl";
import { Sparkle, Target, X } from "lucide-react";
import { calculatePlayerCardStats } from "@padelaso/domain/player-card";
import type { Match, MatchEvent, Player } from "@padelaso/domain/types";
import type { SeasonStanding } from "@padelaso/domain/seasons";
import { standingRecordLine } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { SeasonPlace } from "@/components/season/season-place";

/** The group's current season, when seasons are enabled (see currentSeasonStandings). */
export interface CurrentSeasonStandings {
  standings: readonly SeasonStanding[];
  nameOf: (playerId: string) => string;
}

interface PlayerTradingCardProps {
  player: Player;
  matches: Match[];
  events: MatchEvent[];
  period?: string;
  season?: CurrentSeasonStandings | null;
}

export function PlayerTradingCard({
  player,
  matches,
  events,
  period,
  season,
}: PlayerTradingCardProps) {
  const t = useTranslations("players.card");
  const seasons = useTranslations("seasons");
  const m = useMessage();
  const { results, aciertos, fallos, espectaculo, signature } =
    calculatePlayerCardStats(player.id, matches, events);
  const standing = season?.standings.find((s) => s.playerId === player.id);
  const streak = results.currentStreak;
  const streakLabel = streak === 0
    ? t("noStreak")
    : t(streak > 0 ? "wins" : "losses", { count: Math.abs(streak) });
  const attributes = [
    { key: "aciertos", Icon: Target, tile: "bg-[#c9f5e2]", value: aciertos },
    { key: "fallos", Icon: X, tile: "bg-[#ffd0e6]", value: fallos },
    { key: "espectaculo", Icon: Sparkle, tile: "bg-sun", value: espectaculo },
  ] as const;

  return (
    <article
      aria-label={t("label", { name: player.name })}
      className="mx-auto w-full max-w-md -rotate-1 overflow-hidden rounded-[22px] border-[3px] border-line bg-card text-card-foreground shadow-print"
    >
      <div className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 bg-sun text-ink px-4 py-3">
          <h2 className="min-w-0 break-words font-heading text-2xl font-extrabold">{player.name}</h2>
          <span className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-[.08em]">{t("sport")}</span>
        </div>

        <div className="relative isolate flex min-h-40 items-center justify-center overflow-hidden border-y-2 border-line bg-court">
          <div aria-hidden="true" className="absolute inset-4 border-2 border-white/60">
            <div className="absolute inset-x-0 top-1/2 border-t-2 border-white/60" />
            <div className="absolute inset-y-0 left-1/2 border-l-2 border-white/60" />
          </div>
          <span aria-hidden="true" className="relative grid size-24 place-items-center rounded-full border-2 border-ink bg-[#c9f5e2] text-6xl">{player.emoji}</span>
          <span className="absolute bottom-2 right-3 rounded-full bg-ink px-3 py-1 font-mono text-xs text-white">
            {t("matches", { count: results.matches })}
          </span>
        </div>

        <div className="space-y-3.5 px-4 pt-3.5 pb-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-base font-bold">
              {results.matches === 0 ? t("debut") : t("onCourt")}
            </span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {t("record", { wins: results.wins, losses: results.losses })}
            </span>
          </div>

          <dl className="divide-y-2 overflow-hidden rounded-[14px] border-[1.5px] border-line">
            {attributes.map(({ key, Icon, tile, value }) => (
              <div key={key} className="flex items-center justify-between gap-2.5 px-3 py-[9px]">
                <dt className="flex items-center gap-2.5 font-bold">
                  <span aria-hidden="true" className={`grid size-[30px] shrink-0 place-items-center rounded-[9px] border-[1.5px] border-ink text-ink ${tile}`}>
                    <Icon className="size-4" strokeWidth={2.6} />
                  </span>
                  {t(key)}
                </dt>
                <dd className="font-heading text-2xl leading-none font-extrabold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <dl className="space-y-0.5 text-[13.5px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">{t("currentStreak")}</dt>
              <dd className="text-right font-bold">
                {streakLabel}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">{t("bestStreak")}</dt>
              <dd className="text-right font-bold">{t("wins", { count: results.bestStreak })}</dd>
            </div>
          </dl>

          <div>
            <p className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{t("signature")}</p>
            {signature ? (
              <div className="flex items-center gap-2.5 rounded-xl bg-[#fff6c2] px-3 py-2.5 text-ink dark:bg-sun/15 dark:text-foreground">
                <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-[9px] border-[1.5px] border-ink bg-[#ffd0e6] text-base">{signature.event.emoji}</span>
                <p className="min-w-0 flex-1 break-words text-base font-bold">{m(signature.event.label)}</p>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-ink tabular-nums">×{signature.count}</span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noSignature")}</p>
            )}
          </div>

          {season && (
            <section aria-labelledby={`season-${player.id}`}>
              <h3 id={`season-${player.id}`} className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">
                {t("thisSeason")}
              </h3>
              {standing ? (
                <>
                  <p className="text-sm font-medium tabular-nums">
                    <SeasonPlace standing={standing} standings={season.standings} nameOf={season.nameOf} viewer={false} />
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">{m(standingRecordLine(standing))}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{seasons("noRank")}</p>
              )}
            </section>
          )}

          <footer className="text-[12.5px] leading-snug text-muted-foreground">
            <p className="font-bold text-foreground">{period ?? t("allTime")}</p>
            <p>{t("footnote")}</p>
          </footer>
        </div>
      </div>
    </article>
  );
}
