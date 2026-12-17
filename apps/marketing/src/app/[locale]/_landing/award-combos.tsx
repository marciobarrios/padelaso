"use client";

import { type CSSProperties, Fragment, useEffect, useRef, useState } from "react";
import { sleep, usePlaying } from "./use-playing";

export type Combo = {
  events: { emoji: string; label: string }[];
  award: { emoji: string; title: string; color: string };
  /** Says which events earn the award. */
  hint: string;
};

/**
 * rest: the first combo in full, before it's on screen and with reduced motion.
 * build: the events arrive one by one. merge: they fly into the award.
 * award: the award pops in. out: everything fades for the next combo.
 */
type Phase = "rest" | "build" | "merge" | "award" | "out";

type State = { index: number; chips: number; phase: Phase };

const rest: State = { index: 0, chips: 2, phase: "rest" };

/**
 * A match's events combining into a fun award, as the app awards them: one
 * player, both events, the same match. Cycles through a few real combos.
 */
export function AwardCombos({ kicker, combos }: { kicker: string; combos: Combo[] }) {
  const root = useRef<HTMLDivElement>(null);
  const award = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const [state, setState] = useState<State>(rest);
  const total = combos.length;

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;
    const set = (next: Partial<State>) => setState((current) => ({ ...current, ...next }));

    /** Points every event chip at the award's centre. */
    const aim = () => {
      const target = award.current!.getBoundingClientRect();
      const toX = target.left + target.width / 2;
      const toY = target.top + target.height / 2;
      root.current!.querySelectorAll<HTMLElement>(".l-combo-chip").forEach((chip) => {
        const box = chip.getBoundingClientRect();
        chip.style.setProperty("--tx", `${toX - (box.left + box.width / 2)}px`);
        chip.style.setProperty("--ty", `${toY - (box.top + box.height / 2)}px`);
      });
    };

    async function loop() {
      let index = 0;
      for (;;) {
        await sleep(2200, signal);
        set({ phase: "out" });
        await sleep(350, signal);
        index = (index + 1) % total;
        set({ index, chips: 0, phase: "build" });
        for (let chip = 1; chip <= 2; chip++) {
          await sleep(chip === 1 ? 150 : 500, signal);
          set({ chips: chip });
        }
        await sleep(900, signal);
        aim();
        set({ phase: "merge" });
        await sleep(400, signal);
        set({ phase: "award" });
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState(rest);
    };
  }, [playing, total]);

  const combo = combos[state.index];
  return (
    <div className="l-combo" ref={root} data-phase={state.phase}>
      <div className="l-kicker l-combo-kicker">{kicker}</div>
      <div className="l-combo-chips">
        {/* Both events hold their places from the start, so the first one
            doesn't slide over when the second arrives. */}
        {combo.events.map((event, index) => (
          <Fragment key={`${state.index}-${index}`}>
            {index > 0 && (
              <span className="l-combo-plus" data-in={state.chips > index || undefined}>
                +
              </span>
            )}
            <span className="l-combo-chip" data-in={state.chips > index || undefined}>
              <i>{event.emoji}</i>
              {event.label}
            </span>
          </Fragment>
        ))}
      </div>
      <div className="l-combo-burst" />
      <div
        className="l-combo-award"
        ref={award}
        key={state.index}
        style={{ "--c": combo.award.color } as CSSProperties}
      >
        <span>{combo.award.emoji}</span>
        {combo.award.title}
      </div>
      <p className="l-combo-hint">{combo.hint}</p>
    </div>
  );
}
