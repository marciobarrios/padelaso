import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { calculatePlayerCardStats } from "@padelaso/domain/player-card";
import type { Match, MatchEvent, Player } from "@padelaso/domain/types";
import type { SeasonStanding } from "@padelaso/domain/seasons";
import { standingRecordLine } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";
import { SeasonPlace } from "@/components/season/season-place";
import { useLowEndDevice } from "@/lib/use-low-end-device";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";
import { useCardTilt } from "./use-card-tilt";

// Without WebGL 2 the shader throws once mounted, so the court stays plain there.
const Dithering = dynamic(
  async () => {
    const { Dithering } = await import("@paper-design/shaders-react");
    return { default: document.createElement("canvas").getContext("webgl2") ? Dithering : () => null };
  },
  { ssr: false },
);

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

/**
 * A player's card («cromo»). It leans towards the pointer, or a finger held on
 * it, like a card in the hand: light crosses the court and its dithered grain,
 * the landing page's, runs faster (MAR-649). Still with reduced motion; plain on a low-end device.
 */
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
  const still = usePrefersReducedMotion();
  const plain = useLowEndDevice();
  const { held, tilt } = useCardTilt();
  const { results, aciertos, fallos, espectaculo, signature } =
    calculatePlayerCardStats(player.id, matches, events);
  const standing = season?.standings.find((s) => s.playerId === player.id);
  const streak = results.currentStreak;
  const streakLabel = streak === 0
    ? t("noStreak")
    : t(streak > 0 ? "wins" : "losses", { count: Math.abs(streak) });
  const attributes = [
    { key: "aciertos", emoji: "🎯", tile: "bg-[#c9f5e2]", value: aciertos },
    { key: "fallos", emoji: "🫠", tile: "bg-[#ffd0e6]", value: fallos },
    { key: "espectaculo", emoji: "✨", tile: "bg-[#f1f2f7]", value: espectaculo },
  ] as const;

  return (
    // The frame stays put and takes the pointer: the leaning card would slip from under it at the edges.
    <div {...(plain ? null : tilt)} className="player-card mx-auto w-full max-w-md">
      <article
        aria-label={t("label", { name: player.name })}
        className="-rotate-1 overflow-hidden rounded-[22px] border-[3px] border-line bg-card text-card-foreground shadow-print"
      >
        <div className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 bg-sun text-ink px-4 py-3">
            <h2 className="min-w-0 break-words font-heading text-2xl font-extrabold">{player.name}</h2>
            <span className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-[.08em]">{t("sport")}</span>
          </div>

          <div className="relative isolate flex min-h-40 items-center justify-center overflow-hidden border-y-2 border-line bg-court">
            {/* Close to the court's blue, so it reads as texture and the lines stay clear. */}
            {!plain && (
              <Dithering
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                colorBack="#2f57f5"
                colorFront="#5278ff"
                shape="warp"
                type="4x4"
                size={2}
                speed={still ? 0 : held ? 1.6 : 0.25}
              />
            )}
            <div aria-hidden="true" className="absolute inset-4 border-2 border-white/60">
              <div className="absolute inset-x-0 top-1/2 border-t-2 border-white/60" />
              <div className="absolute inset-y-0 left-1/2 border-l-2 border-white/60" />
            </div>
            <span aria-hidden="true" className="player-card-portrait relative grid size-24 place-items-center rounded-full border-2 border-ink bg-[#c9f5e2] text-6xl">{player.emoji}</span>
            <div aria-hidden="true" className="player-card-sheen" />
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
              {attributes.map(({ key, emoji, tile, value }) => (
                <div key={key} className="flex items-center justify-between gap-2.5 px-3 py-[9px]">
                  <dt className="flex items-center gap-2.5 font-bold">
                    <span aria-hidden="true" className={`grid size-[30px] shrink-0 place-items-center rounded-[9px] text-base ${tile}`}>
                      {emoji}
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

            <div className="pt-2">
              <p className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{t("signature")}</p>
              {signature ? (
                <div className="flex items-center gap-2.5 rounded-[14px] bg-[#fff6c2] py-2 pr-3 pl-2 text-ink dark:bg-muted dark:text-foreground">
                  <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center text-2xl leading-none">{signature.event.emoji}</span>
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
    </div>
  );
}
