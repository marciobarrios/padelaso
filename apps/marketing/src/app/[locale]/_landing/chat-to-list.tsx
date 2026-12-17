"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { sleep, usePlaying } from "./use-playing";

type Bubble = { who: string; text: string; alt?: boolean };
type Row = { pair: string; score: string };

/**
 * Where each chat bubble sits: left in px (scaled down on narrow panels), top
 * as a share of the panel, and on narrow panels, which show only the first
 * three.
 */
const spots = [
  { x: 24, y: 9.5, narrow: 9.5, r: -4 },
  { x: 70, y: 25.5, narrow: 37, r: 3 },
  { x: 18, y: 40.5, narrow: 64.5, r: -2 },
  { x: 56, y: 56, r: 4 },
  { x: 30, y: 71.5, r: -3 },
];

const NARROW_COUNT = 3;

const spot = (index: number) => {
  const { x, y, narrow = y, r } = spots[index % spots.length];
  return { "--x": `${x}px`, "--y": `${y}%`, "--y-narrow": `${narrow}%`, "--r": `${r}deg`, "--i": index } as CSSProperties;
};

type State = {
  /** How many bubbles show, in order. */
  shown: number;
  /** The bubble someone is typing, shown as three dots in its place. */
  typing: number | null;
  /** The bubble that just arrived, which pops in. */
  fresh: number | null;
  /** The bubbles are flying into the phone. */
  gone: boolean;
  /** The match the chat was about, as a new row at the top of the list. */
  logged: "none" | "in" | "out";
};

/**
 * The group chat arguing about a result, then the same match as one tidy row
 * in Padelaso. At rest (before it's on screen, and with reduced motion) the
 * chat shows in full beside the list.
 */
export function ChatToList({
  kicker,
  bubbles,
  rows,
  logged,
  stamp,
}: {
  kicker: string;
  bubbles: Bubble[];
  rows: readonly Row[];
  logged: Row;
  stamp: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const count = bubbles.length;
  const [state, setState] = useState<State>({ shown: count, typing: null, fresh: null, gone: false, logged: "none" });

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;
    const set = (next: Partial<State>) => setState((current) => ({ ...current, ...next }));

    /** Points every bubble at the top of the phone's list. */
    const aim = () => {
      const target = phone.current!.getBoundingClientRect();
      const toX = target.left + target.width / 2;
      const toY = target.top + 80;
      root.current!.querySelectorAll<HTMLElement>(".l-chat-bubble").forEach((bubble) => {
        const box = bubble.getBoundingClientRect();
        bubble.style.setProperty("--tx", `${toX - (box.left + box.width / 2)}px`);
        bubble.style.setProperty("--ty", `${toY - (box.top + box.height / 2)}px`);
      });
    };

    async function loop() {
      for (;;) {
        await sleep(1400, signal);
        aim();
        set({ gone: true });
        await sleep(750, signal);
        set({ logged: "in" });
        await sleep(2600, signal);
        set({ shown: 0, fresh: null, gone: false, logged: "out" });
        await sleep(450, signal);
        set({ logged: "none" });
        for (let index = 0; index < count; index++) {
          set({ typing: index });
          await sleep(450, signal);
          set({ typing: null, fresh: index, shown: index + 1 });
          await sleep(380, signal);
        }
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState({ shown: count, typing: null, fresh: null, gone: false, logged: "none" });
    };
  }, [playing, count]);

  return (
    <div className="l-chat-art" ref={root} data-live={playing || undefined}>
      <div className="l-chat-phone" ref={phone}>
        <div className="l-kicker">{kicker}</div>
        {state.logged !== "none" && (
          <div className={`l-chat-row l-chat-row-new is-${state.logged}`}>
            <span>{logged.pair}</span>
            <b>{logged.score}</b>
          </div>
        )}
        {rows.map((row) => (
          <div className="l-chat-row" key={row.pair}>
            <span>{row.pair}</span>
            <b>{row.score}</b>
          </div>
        ))}
      </div>

      {bubbles.map((bubble, index) => {
        const classes = ["l-chat-bubble"];
        if (bubble.alt) classes.push("is-alt");
        if (index >= NARROW_COUNT) classes.push("is-extra");
        if (index < state.shown) classes.push("is-shown");
        if (index === state.fresh) classes.push("is-fresh");
        if (state.gone) classes.push("is-gone");
        return (
          <div className={classes.join(" ")} key={index} style={spot(index)}>
            <small>{bubble.who}</small>
            {bubble.text}
          </div>
        );
      })}

      {state.typing !== null && (
        <div className={`l-chat-typing${state.typing >= NARROW_COUNT ? " is-extra" : ""}`} style={spot(state.typing)}>
          <i />
          <i />
          <i />
        </div>
      )}

      {state.logged === "in" && <div className="l-chat-stamp">{stamp}</div>}
    </div>
  );
}
