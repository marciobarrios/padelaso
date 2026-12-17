"use client";

import { useEffect, useRef, useState } from "react";
import { Mascot } from "./mascot";
import { sleep, usePlaying } from "./use-playing";

const story = { pair: "Marta & Javi", mvp: "Marta", player: "javi", star: "marta" } as const;
/** The player card shared to the chat, as in the hero. */
const cromo = { name: "Pablo", avatar: "pablo", elo: 1142 } as const;
const standings = [
  { initials: "MA", avatar: "marta", color: "var(--butter)", points: 27 },
  { initials: "JA", avatar: "javi", color: "var(--coral)", points: 24 },
  { initials: "LU", avatar: "lucia", color: "var(--lilac)", points: 21 },
] as const;

/** The group's reactions to a shared picture. */
const reactions = ["🔥", "😂", "👏"];

type Card = "story" | "square" | "cromo";
type State = { story: boolean; square: boolean; reacting: { card: Card; key: number } | null };

const rest: State = { story: false, square: false, reacting: null };

/**
 * What the app shares to the chat: a player card, and the story and square
 * formats. On screen the story and the square flip to another picture the app
 * shares (the season podium, the MVP), and the group chat reacts to each one.
 */
export function ShareFlip({
  resultKicker,
  podiumKicker,
  win,
  labels,
  cromoMeta,
}: {
  resultKicker: string;
  podiumKicker: string;
  win: string;
  labels: Record<number, string>;
  /** The player card's side and match count. */
  cromoMeta: string[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const [state, setState] = useState<State>(rest);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;
    let key = 0;
    const flip = (card: "story" | "square") =>
      setState((current) => ({ ...current, [card]: !current[card], reacting: { card, key: ++key } }));
    const react = (card: Card) => setState((current) => ({ ...current, reacting: { card, key: ++key } }));

    async function loop() {
      for (;;) {
        await sleep(1500, signal);
        flip("story");
        await sleep(1900, signal);
        flip("square");
        await sleep(2400, signal);
        flip("story");
        await sleep(1900, signal);
        flip("square");
        await sleep(1900, signal);
        react("cromo");
        await sleep(1600, signal);
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState(rest);
    };
  }, [playing]);

  // The face on a card that just went out lights up while the chat reacts.
  const cheering = (card: "story" | "square", flipped: boolean) =>
    state.reacting?.card === card && state[card] === flipped;

  const burst = (card: Card) =>
    state.reacting?.card === card && (
      <span className="l-reactions" key={state.reacting.key}>
        {reactions.map((emoji, index) => (
          <i key={emoji} style={{ animationDelay: `${300 + index * 120}ms` }}>
            {emoji}
          </i>
        ))}
      </span>
    );

  return (
    <div className="l-share" ref={root}>
      <div className="l-share-cromo">
        <div className="l-share-photo">
          <span className="l-share-elo">{cromo.elo}</span>
          <span className="l-face">
            <Mascot name={cromo.avatar} mood={state.reacting?.card === "cromo" ? "delighted" : null} />
          </span>
        </div>
        <b>{cromo.name}</b>
        <small>
          {cromoMeta.map((meta) => (
            <span key={meta}>{meta}</span>
          ))}
        </small>
        {burst("cromo")}
      </div>
      <div className="l-story">
        <div className="l-flip" data-flipped={state.story || undefined}>
          <div className="l-flip-side">
            <div className="l-kicker">{resultKicker}</div>
            <div className="l-story-score">
              6-4
              <br />
              7-5
            </div>
            <div className="l-story-team">{story.pair}</div>
            <span className="l-story-mvp">MVP · {story.mvp}</span>
          </div>
          <div className="l-flip-side l-flip-back">
            <div className="l-kicker">{podiumKicker}</div>
            <ol className="l-story-podium">
              {standings.map((row, index) => (
                <li key={row.initials}>
                  <b>{index + 1}</b>
                  <span className="l-face" style={{ background: row.color }}>
                    <Mascot name={row.avatar} mood={index === 0 && cheering("story", true) ? "sparkle" : null} />
                  </span>
                  {labels[row.points]}
                </li>
              ))}
            </ol>
          </div>
        </div>
        {burst("story")}
      </div>
      <div className="l-story-square">
        <div className="l-flip" data-flipped={state.square || undefined}>
          <div className="l-flip-side">
            <div className="l-face">
              <Mascot name={story.player} mood={cheering("square", false) ? "delighted" : null} />
            </div>
            {win}
          </div>
          <div className="l-flip-side l-flip-back">
            <div className="l-face">
              <Mascot name={story.star} mood={cheering("square", true) ? "heart" : null} />
            </div>
            MVP
          </div>
        </div>
        {burst("square")}
      </div>
    </div>
  );
}
