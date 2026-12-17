"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { getEventConfig } from "@padelaso/domain/events";
import type { MatchCombo } from "@padelaso/domain/stats";
import type { MatchEventType, Player, PlayerId } from "@padelaso/domain/types";
import { PlayerAvatar } from "@/components/players/player-avatar";
import { PlayerLink } from "@/components/players/player-link";
import { useMessage } from "@/i18n/message";
import { cn } from "@/lib/utils";

const comboKey = (combo: MatchCombo) => `${combo.award.id}:${combo.playerId}`;

/** The events a combo takes, once per type: «🎯 2× Ace». */
function ComboRecipe({ combo }: { combo: MatchCombo }) {
  const m = useMessage();
  const counts = new Map<MatchEventType, number>();
  for (const type of combo.award.events) counts.set(type, (counts.get(type) ?? 0) + 1);
  return (
    <span className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
      {[...counts].map(([type, count], index) => {
        const config = getEventConfig(type);
        return (
          <span key={type} className="contents">
            {index > 0 && <span aria-hidden="true">+</span>}
            <span className="whitespace-nowrap">
              <span aria-hidden="true">{config.emoji} </span>
              {count > 1 && <span className="tabular-nums">{count}× </span>}
              {m(config.label)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * «Combos del partido»: what each player pulled off in this match, right under
 * the score. A combo just unlocked here pops in.
 */
export function MatchCombos({
  combos,
  playerMap,
  fresh,
}: {
  combos: readonly MatchCombo[];
  playerMap: Map<PlayerId, Player>;
  /** Combos the last added event unlocked. */
  fresh: readonly MatchCombo[];
}) {
  const t = useTranslations("matches.combos");
  const m = useMessage();
  if (combos.length === 0) return null;
  const freshKeys = new Set(fresh.map(comboKey));
  return (
    <section aria-labelledby="match-combos-title" className="space-y-3">
      <h2 id="match-combos-title" className="px-1 text-2xl">
        {t("title")}
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {combos.map((combo) => {
          const player = playerMap.get(combo.playerId);
          return (
            <li
              key={comboKey(combo)}
              className={cn(
                "flex gap-3 rounded-[18px] border-[3px] border-line bg-card p-3 shadow-print",
                freshKeys.has(comboKey(combo)) && "combo-pop",
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-[12px] border-2 border-line bg-[#c9f5e2] text-2xl"
              >
                {combo.award.emoji}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <h3 className="text-base font-extrabold [font-stretch:100%] tracking-normal">{m(combo.award.title)}</h3>
                {player && (
                  <PlayerLink player={player} className="gap-1.5">
                    <PlayerAvatar emoji={player.emoji} size="xs" className="size-5 text-[11px]" />
                    <span className="truncate text-sm font-semibold underline-offset-2 group-hover/player:underline">
                      {player.name}
                    </span>
                  </PlayerLink>
                )}
                <ComboRecipe combo={combo} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const CONFETTI_COLORS = ["#ffe14d", "#ff6fb5", "#2f57f5", "#c9f5e2", "#14163a", "#ff8a3d"];

/**
 * «¡Combo desbloqueado!»: a banner over the bottom of the screen with confetti
 * bursting out of it, for a few seconds or until tapped. Without motion, just
 * the banner (the confetti is hidden when the device asks for less motion).
 */
export function ComboCelebration({
  combos,
  playerMap,
  onDone,
}: {
  combos: readonly MatchCombo[];
  playerMap: Map<PlayerId, Player>;
  onDone: () => void;
}) {
  const t = useTranslations("matches.combos");
  const m = useMessage();
  // Each piece's flight, drawn once: where it lands, how high it flies, how it spins.
  const [pieces] = useState(() =>
    Array.from({ length: 48 }, (_, index) => ({
      color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
      x: `${Math.round((Math.random() - 0.5) * 90)}vw`,
      rise: `${-Math.round(25 + Math.random() * 30)}vh`,
      spin: `${Math.round((Math.random() - 0.5) * 1440)}deg`,
      duration: `${1600 + Math.round(Math.random() * 900)}ms`,
      delay: `${Math.round(Math.random() * 180)}ms`,
      size: 6 + Math.round(Math.random() * 6),
      round: index % 3 === 0,
    })),
  );
  useEffect(() => {
    const timer = window.setTimeout(onDone, 4000);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  const [first, ...rest] = combos;
  const player = playerMap.get(first.playerId);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-50 flex justify-center px-4">
      <div aria-hidden="true" className="absolute bottom-10 left-1/2 motion-reduce:hidden">
        {pieces.map((piece, index) => (
          <span
            key={index}
            className="confetti-piece absolute block"
            style={
              {
                width: piece.size,
                height: piece.round ? piece.size : piece.size * 0.45,
                borderRadius: piece.round ? 999 : 2,
                background: piece.color,
                "--x": piece.x,
                "--rise": piece.rise,
                "--spin": piece.spin,
                "--duration": piece.duration,
                "--delay": piece.delay,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div role="status" className="contents">
      <button
        type="button"
        onClick={onDone}
        className="combo-pop pointer-events-auto relative flex w-full max-w-sm items-center gap-3 rounded-[20px] border-[3px] border-ink bg-sun p-3 text-left text-ink shadow-print"
      >
        <span
          aria-hidden="true"
          className="grid size-14 shrink-0 place-items-center rounded-[14px] border-2 border-ink bg-[#c9f5e2] text-3xl"
        >
          {first.award.emoji}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-[.08em]">{t("unlocked")}</span>
          <span className="block font-heading text-xl leading-tight">{m(first.award.title)}</span>
          <span className="block truncate text-sm font-semibold">
            {player ? player.name : null}
            {rest.length > 0 && <> · {t("more", { count: rest.length })}</>}
          </span>
        </span>
      </button>
      </div>
    </div>
  );
}
