"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Mascot, type MascotName } from "./mascot";
import { sleep, usePlaying } from "./use-playing";

/** The two pairs on court, as the scorer shows them: blue and red. */
const teams = [
  { side: "blue", players: ["marta", "javi"], start: 5 },
  { side: "red", players: ["lucia", "pablo"], start: 4 },
] as const;

/** Each player's face colour, as on their card. */
const colors: Record<MascotName, string> = {
  pablo: "var(--sky)",
  javi: "var(--coral)",
  marta: "var(--butter)",
  lucia: "var(--lilac)",
};

const pickable: MascotName[] = ["marta", "javi", "lucia", "pablo"];

type Event = { emoji: string; label: string };
type Logged = { event: Event; player: MascotName; key: number };

type State = {
  /** The watch's button is down. */
  pressed: boolean;
  /** The point is in: the watch shows the set won and the phone 6-4. */
  scored: boolean;
  /** The event button being tapped on the phone, then the player picked for it. */
  chip: number | null;
  picking: boolean;
  picked: MascotName | null;
  fresh: Logged | null;
};

const rest: State = { pressed: false, scored: false, chip: null, picking: false, picked: null, fresh: null };

function Face({ name, mood }: { name: MascotName; mood?: "delighted" | null }) {
  return (
    <span className="l-face" style={{ "--c": colors[name] } as CSSProperties}>
      <Mascot name={name} mood={mood} />
    </span>
  );
}

/**
 * One match scored from two places at once. A point goes in on the watch and
 * the phone's score follows; then a highlight is logged on the phone (the
 * event, then who) and drops into the match's feed.
 */
export function LiveScore({
  kicker,
  live,
  moments,
  who,
  watchPoints,
  setWon,
  button,
  events,
  earlier,
}: {
  kicker: string;
  live: string;
  moments: string;
  who: string;
  watchPoints: string;
  setWon: string;
  button: string;
  /** The event buttons on the phone; the first one gets logged. */
  events: Event[];
  /** Highlights already in the feed, newest first. */
  earlier: { event: Event; player: MascotName }[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const [state, setState] = useState<State>(rest);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;
    let key = 0;
    const set = (patch: Partial<State>) => setState((current) => ({ ...current, ...patch }));

    async function loop() {
      for (;;) {
        await sleep(1200, signal);
        set({ pressed: true });
        await sleep(220, signal);
        set({ pressed: false, scored: true });
        await sleep(1500, signal);
        set({ chip: 0 });
        await sleep(380, signal);
        set({ chip: null, picking: true });
        await sleep(750, signal);
        set({ picked: "marta" });
        await sleep(320, signal);
        set({ picking: false, picked: null, fresh: { event: events[0], player: "marta", key: ++key } });
        await sleep(2800, signal);
        set({ scored: false, fresh: null });
        await sleep(500, signal);
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState(rest);
    };
  }, [playing, events]);

  return (
    <div className="l-live" ref={root}>
      <div className="l-live-phone">
        <div className="l-live-head">
          <span className="l-kicker">{kicker}</span>
          <span className="l-live-pill">{live}</span>
        </div>
        {teams.map((team, index) => {
          const score = team.start + (index === 0 && state.scored ? 1 : 0);
          return (
            <div className={`l-live-team is-${team.side}`} key={team.side}>
              <span className="l-live-pair">
                {team.players.map((player) => (
                  <Face key={player} name={player} mood={index === 0 && state.scored ? "delighted" : null} />
                ))}
              </span>
              <span className="l-live-ctrl">
                <i>−</i>
                <b className={index === 0 && state.scored ? "is-fresh" : undefined} key={score}>
                  {score}
                </b>
                <i>+</i>
              </span>
            </div>
          );
        })}
        <div className="l-kicker l-live-label">{state.picking ? who : moments}</div>
        <div className="l-live-pick">
          {state.picking ? (
            <span className="l-live-who">
              {pickable.map((player) => (
                <span className={state.picked === player ? "is-pressed" : undefined} key={player}>
                  <Face name={player} />
                </span>
              ))}
            </span>
          ) : (
            <span className="l-live-chips">
              {events.map((event, index) => (
                <span className={`l-live-chip${state.chip === index ? " is-pressed" : ""}`} key={event.label}>
                  {event.emoji}
                </span>
              ))}
            </span>
          )}
        </div>
        <div className="l-live-feed">
          {state.fresh && (
            <div className="l-live-event is-new" key={state.fresh.key}>
              <Face name={state.fresh.player} />
              {state.fresh.event.emoji} {state.fresh.event.label}
            </div>
          )}
          {earlier.map(({ event, player }) => (
            <div className="l-live-event" key={event.label}>
              <Face name={player} />
              {event.emoji} {event.label}
            </div>
          ))}
        </div>
      </div>
      <div className="l-watch">
        <div className="l-kicker">{kicker}</div>
        <div className="l-score l-swap" data-on={state.scored || undefined}>
          <span>5-4</span>
          <span>6-4</span>
        </div>
        <div className="l-points l-swap" data-on={state.scored || undefined}>
          <span>{watchPoints}</span>
          <span>{setWon}</span>
        </div>
        <div className="l-wbtn" data-pressed={state.pressed || undefined}>
          {button}
          {state.scored && <span className="l-plus-one">+1</span>}
        </div>
      </div>
    </div>
  );
}
