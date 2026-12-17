"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Mascot } from "./mascot";
import { sleep, usePlaying } from "./use-playing";

const players = [
  { initials: "JA", avatar: "javi", color: "var(--coral)", start: 15, end: 24 },
  { initials: "MA", avatar: "marta", color: "var(--butter)", start: 14, end: 27 },
  { initials: "LU", avatar: "lucia", color: "var(--lilac)", start: 12, end: 21 },
] as const;

/**
 * The season match by match: who scores and how much. Season points are 3 for
 * a win and 1 for a loss, and the lead changes hands until Marta pulls away.
 * Never a tie, so the podium never has to break one.
 */
const race: [player: number, gain: number][] = [
  [1, 3],
  [2, 1],
  [0, 3],
  [1, 3],
  [2, 3],
  [0, 3],
  [2, 3],
  [1, 3],
  [2, 1],
  [0, 3],
  [1, 3],
  [2, 1],
  [1, 1],
];

/** Podium slot (left to right) and bar height for 1st, 2nd and 3rd. */
const places = [
  { slot: 1, height: 150 },
  { slot: 0, height: 110 },
  { slot: 2, height: 80 },
];

type State = { points: number[]; gain: { player: number; amount: number; key: number } | null; crowned: boolean };

const final: State = { points: players.map((player) => player.end), gain: null, crowned: true };

/**
 * The season's podium. At rest it shows the final standings; on screen it
 * replays the season: points tick up, players swap places, and the leader
 * takes the trophy and an Elo rating on the rise.
 */
export function SeasonRace({ labels, elo }: { labels: Record<number, string>; elo: string }) {
  const root = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const [state, setState] = useState<State>(final);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function loop() {
      for (;;) {
        await sleep(2600, signal);
        setState((current) => ({ ...current, crowned: false }));
        await sleep(450, signal);
        setState({ points: players.map((player) => player.start), gain: null, crowned: false });
        await sleep(900, signal);
        let key = 0;
        for (const [player, amount] of race) {
          setState((current) => ({
            ...current,
            points: current.points.map((points, index) => (index === player ? points + amount : points)),
            gain: { player, amount, key: ++key },
          }));
          await sleep(620, signal);
        }
        await sleep(300, signal);
        setState((current) => ({ ...current, gain: null, crowned: true }));
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState(final);
    };
  }, [playing]);

  const ranking = players.map((_, index) => index).sort((a, b) => state.points[b] - state.points[a]);

  return (
    <div className="l-podium" ref={root} data-crowned={state.crowned || undefined}>
      {players.map((player, index) => {
        const place = ranking.indexOf(index);
        const { slot, height } = places[place];
        // A win lights the face up, a loss's single point gets a sheepish look,
        // and the champion goes starry-eyed.
        const gain = state.gain?.player === index ? state.gain.amount : 0;
        const mood = gain === 3 ? "delighted" : gain ? "bashful" : place === 0 && state.crowned ? "sparkle" : null;
        return (
          <div
            className="l-step-col"
            key={player.initials}
            style={{ "--c": player.color, "--slot": slot, "--h": `${height}px` } as CSSProperties}
          >
            {place === 0 && state.crowned && <Trophy />}
            {state.gain?.player === index && (
              <span className={`l-gain${state.gain.amount === 3 ? " is-win" : ""}`} key={state.gain.key}>
                +{state.gain.amount}
              </span>
            )}
            <div className="l-face">
              <Mascot name={player.avatar} mood={mood} />
            </div>
            <small>{labels[state.points[index]]}</small>
            <div className="l-bar">{place + 1}</div>
          </div>
        );
      })}
      {state.crowned && <span className="l-podium-elo">▲ {elo}</span>}
    </div>
  );
}

function Trophy() {
  return (
    <svg className="l-trophy" viewBox="0 0 40 40">
      <path d="M12 6h16v8a8 8 0 0 1-16 0z" />
      <path d="M12 9H7a5 5 0 0 0 5 7M28 9h5a5 5 0 0 1-5 7" fill="none" />
      <path d="M17 22h6v6h-6zM13 28h14v5H13z" />
    </svg>
  );
}
