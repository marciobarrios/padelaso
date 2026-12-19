"use client";

import { DetailLink } from "@/components/layout/detail-link";
import { useFormatter, useTranslations } from "next-intl";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Player, Match, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { DeletedPlayerAvatar } from "@/components/players/deleted-player-avatar";
import { Trophy } from "lucide-react";
import { getMatchCombos, type MatchCombo } from "@padelaso/domain/stats";
import { useAllMatchEvents } from "@/lib/db-hooks";
import { useMessage } from "@/i18n/message";
import { cn, getSetWins } from "@/lib/utils";
import { getMatchTeamLabel, getMatchTeamSlots } from "@padelaso/domain/matches";
import { yearIfEarlier } from "@padelaso/domain/seasons";
import { TIME_ZONE } from "@padelaso/i18n";

const shortMatchDay = { weekday: "short", day: "numeric", month: "short" } as const;

interface MatchCardProps {
  match: Match;
  playerMap: Map<PlayerId, Player>;
  highlightPlayerId?: PlayerId;
}

export function MatchCard(props: MatchCardProps) {
  const { events } = useAllMatchEvents(props.match.groupId);
  const combos = useMemo(
    () => getMatchCombos(events.filter((event) => event.matchId === props.match.id)),
    [events, props.match.id],
  );
  return (
    <DetailLink href={`/matches/${props.match.id}`} className="block rounded-[18px]">
      <Scoreboard {...props} footer={combos.length > 0 && <ComboEmojis combos={combos} />} />
    </DetailLink>
  );
}

/** A list card's combos, as their emojis: the fun matches stand out before they're opened. */
function ComboEmojis({ combos }: { combos: readonly MatchCombo[] }) {
  const t = useTranslations("matches.combos");
  const m = useMessage();
  return (
    <div className="flex items-center gap-2 border-t-2 border-dashed px-3.5 py-2">
      <span className="rounded-full bg-[#c9f5e2] px-2 py-0.5 font-mono text-[11px] font-semibold text-ink">
        {t("cardLabel", { count: combos.length })}
      </span>
      <span aria-hidden="true" className="min-w-0 truncate text-lg leading-none tracking-[.12em]">
        {combos.map((combo) => combo.award.emoji).join("")}
      </span>
      <span className="sr-only">{combos.map((combo) => m(combo.award.title)).join(", ")}</span>
    </div>
  );
}

export function Scoreboard({
  match,
  playerMap,
  highlightPlayerId,
  detail = false,
  footer,
}: MatchCardProps & { detail?: boolean; footer?: ReactNode }) {
  const format = useFormatter();
  const t = useTranslations("matches.card");
  const matchesT = useTranslations("matches");
  const common = useTranslations("common");
  const day = format.dateTime(new Date(match.date), { ...shortMatchDay, ...yearIfEarlier(match.date, TIME_ZONE) }).replace(",", "");
  const creator = match.createdBy && [...playerMap.values()].find((p) => p.userId === match.createdBy);
  const { team1Wins, team2Wins } = getSetWins(match.sets);
  const winner = team1Wins === team2Wins ? null : team1Wins > team2Wins ? 0 : 1;
  const teams = [match.team1, match.team2];
  const names = teams.map((team) => getMatchTeamLabel(getMatchTeamSlots(team, playerMap), common("deletedPlayer")));
  // With two or three sets, the avatars sit beside the names only when both
  // names fit on one line there; otherwise they stack above.
  const sideBySide = match.sets.length === 2 || match.sets.length === 3;
  const [rowsRef, inline] = useNamesFitBeside(sideBySide, names.join("|"));

  const metadata = (
    <div
      className={cn(
        "flex items-center justify-between gap-2 text-xs",
        detail
          ? "uppercase pb-3 text-[11px] font-semibold tracking-[.08em] text-white/90"
          : "border-b-2 border-dashed px-3.5 py-[9px] text-muted-foreground",
      )}
    >
      {detail ? (
        // Cape's kicker: the short day in yellow, then who logged it.
        <span className="min-w-0 break-words">
          <b className="font-semibold text-sun">{day}</b>
          {creator && <> · {t("creator", { name: creator.name })}</>}
        </span>
      ) : (
        <>
          <span className="shrink-0 font-mono first-letter:uppercase">{day}</span>
          {(creator || match.courtNumber) && (
            <span className="min-w-0 truncate text-right text-[11.5px]">
              {[creator && t("creator", { name: creator.name }), match.courtNumber && t("court", { number: match.courtNumber })].filter(Boolean).join(" · ")}
            </span>
          )}
        </>
      )}
      {detail && match.courtNumber && <span className="shrink-0">{t("court", { number: match.courtNumber })}</span>}
    </div>
  );
  return (
    <>
      {detail && metadata}
      <Card className={cn("gap-0", detail && "rounded-[22px] bg-background")}>
        <CardContent className="p-0">
          {!detail && metadata}
          {detail && (
            <div
              aria-hidden="true"
              className="uppercase flex items-center justify-between gap-2 border-b-2 border-dashed px-4 py-2.5 text-[11px] text-muted-foreground"
            >
              <span>{t("teams")}</span>
              <span className="flex gap-1">
                {match.sets.map((_, set) => (
                  <span key={set} className={cn("text-center", match.sets.length > 3 ? "w-6 sm:w-8" : "w-12")}>
                    {match.sets.length > 1 ? set + 1 : matchesT("set", { number: set + 1 })}
                  </span>
                ))}
              </span>
            </div>
          )}
          <div
            ref={rowsRef}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-center",
              detail ? undefined : "gap-x-2 gap-y-3 px-3.5 py-3",
            )}
          >
            {teams.map((team, index) => {
              const mine = highlightPlayerId && team.includes(highlightPlayerId);
              // Detail rows are split by a rule that runs under names and scores alike.
              const row = detail && cn("self-stretch py-3", index > 0 && "border-t-2");
              return (
                <div key={index} className="contents">
                  <div
                    data-team-cell
                    className={cn(
                      "flex min-w-0 gap-2",
                      row,
                      detail && "pl-4",
                      sideBySide ? (inline ? "items-center" : "flex-col") : match.sets.length > 3 ? "flex-col" : "items-center",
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
                  <div className={cn("flex items-center gap-1 font-heading text-2xl tabular-nums", row, detail && "pr-4 pl-2")}>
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
                            detail && "min-h-12 w-12 rounded-[10px] text-[38px] sm:w-12",
                            match.sets.length > 3 && "w-6 text-xl sm:w-8",
                          )}
                        >
                          {score}
                        </span>
                      );
                    })}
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
          {/* A live match doesn't count yet: say so in lists, as the phone does. */}
          {!detail && match.finishedAt === null && (
            <p className="border-t-2 border-dashed px-3.5 py-2 text-sm font-semibold">{matchesT("detail.live")}</p>
          )}
          {detail && winner !== null && (
            <div className="flex items-center gap-2 border-t-2 border-dashed px-4 py-2.5 text-sm font-bold">
              <Trophy className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="shrink-0 rounded-full bg-[#3ddc97] font-mono font-semibold px-2.5 py-0.5 text-xs text-ink">{t("winners")}</span>
              <span className="min-w-0 break-words">{names[winner]}</span>
            </div>
          )}
          {footer}
        </CardContent>
      </Card>
    </>
  );
}

/**
 * Whether every team's name fits on one line beside its avatars. The name
 * column's width comes from the grid, not from its content, so measuring
 * never flips the answer back and forth.
 */
function useNamesFitBeside(enabled: boolean, namesKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!enabled || !grid || typeof ResizeObserver === "undefined") return;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const check = () => {
      const cells = grid.querySelectorAll<HTMLElement>("[data-team-cell]");
      const all = [...cells].every((cell) => {
        const avatars = cell.firstElementChild as HTMLElement | null;
        const name = cell.lastElementChild as HTMLElement | null;
        if (!avatars || !name) return false;
        const cellStyle = getComputedStyle(cell);
        const nameStyle = getComputedStyle(name);
        context.font = `${nameStyle.fontWeight} ${nameStyle.fontSize} ${nameStyle.fontFamily}`;
        const available = cell.clientWidth - parseFloat(cellStyle.paddingLeft) - parseFloat(cellStyle.paddingRight);
        const needed = avatars.offsetWidth + parseFloat(cellStyle.columnGap || "0") + context.measureText(name.textContent ?? "").width;
        return needed <= available - 1;
      });
      setFits(cells.length > 0 && all);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(grid);
    void document.fonts?.ready.then(check);
    return () => observer.disconnect();
  }, [enabled, namesKey]);
  return [ref, enabled && fits] as const;
}
