import { useTranslations } from "next-intl";
import { playerMascot } from "@padelaso/domain/mascots";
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
  const mascot = playerMascot(player.mascot);
  const streak = results.currentStreak;
  const streakLabel = streak === 0
    ? t("noStreak")
    : t(streak > 0 ? "wins" : "losses", { count: Math.abs(streak) });
  const attributes = [
    { key: "aciertos", emoji: "🎯", value: aciertos },
    { key: "fallos", emoji: "🫠", value: fallos },
    { key: "espectaculo", emoji: "✨", value: espectaculo },
  ] as const;

  return (
    <article
      aria-label={t("label", { name: player.name })}
      className="mx-auto w-full max-w-sm rounded-2xl border-4 border-primary bg-card p-2 text-card-foreground shadow-lg"
    >
      <div className="overflow-hidden rounded-lg border border-primary/40">
        <div className="flex items-center justify-between gap-3 bg-primary/10 px-4 py-3">
          <h2 className="min-w-0 break-words text-lg font-bold">{player.name}</h2>
          <span className="shrink-0 text-xs font-medium text-muted-foreground">{t("sport")}</span>
        </div>

        <div className="relative isolate flex min-h-40 items-center justify-center overflow-hidden border-y border-primary/40 bg-muted">
          <div aria-hidden="true" className="absolute inset-4 border-2 border-primary/20">
            <div className="absolute inset-x-0 top-1/2 border-t-2 border-primary/20" />
            <div className="absolute inset-y-0 left-1/2 border-l-2 border-primary/20" />
          </div>
          {mascot ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small static file
            <img
              src={`/mascots/${mascot.id}.webp`}
              alt=""
              width={192}
              height={192}
              draggable={false}
              className="relative size-32"
            />
          ) : (
            <span aria-hidden="true" className="relative text-7xl">{player.emoji}</span>
          )}
          <span className="absolute bottom-2 right-3 text-xs text-muted-foreground">
            {t("matches", { count: results.matches })}
          </span>
        </div>

        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">
              {results.matches === 0 ? t("debut") : t("onCourt")}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("record", { wins: results.wins, losses: results.losses })}
            </span>
          </div>

          <dl className="divide-y rounded-md border bg-background/50 px-3">
            {attributes.map(({ key, emoji, value }) => (
              <div key={key} className="flex items-center justify-between gap-2 py-2">
                <dt className="flex items-center gap-2 text-sm">
                  <span aria-hidden="true" className="text-lg">{emoji}</span>
                  {t(key)}
                </dt>
                <dd className="text-xl font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <dl className="space-y-2 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">{t("currentStreak")}</dt>
              <dd className="text-right font-medium">
                {streakLabel}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">{t("bestStreak")}</dt>
              <dd className="text-right font-medium">{t("wins", { count: results.bestStreak })}</dd>
            </div>
          </dl>

          <div className="border-t border-primary/30 pt-3">
            <p className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">{t("signature")}</p>
            {signature ? (
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="text-2xl">{signature.event.emoji}</span>
                <p className="min-w-0 flex-1 break-words text-sm font-medium">{m(signature.event.label)}</p>
                <span className="shrink-0 text-sm tabular-nums">×{signature.count}</span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noSignature")}</p>
            )}
          </div>

          {season && (
            <section aria-labelledby={`season-${player.id}`} className="border-t border-primary/30 pt-3">
              <h3 id={`season-${player.id}`} className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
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

          <footer className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
            <p>{period ?? t("allTime")}</p>
            <p>{t("footnote")}</p>
          </footer>
        </div>
      </div>
    </article>
  );
}
