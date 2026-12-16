"use client";

import { useEffect, useRef } from "react";
import { useAnimate } from "motion/react-mini";

const letters = "Padelaso".split("");

type Point = { x: number; y: number };

/**
 * A ballistic hop from `a` to `b`, `height` px above the straight line at its
 * middle. Sampled on linear time, so it falls like a real ball would.
 */
function hop(a: Point, b: Point, height: number, steps = 16) {
  return Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t - 4 * height * t * (1 - t);
    return `${x}px ${y}px`;
  });
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const squash = { scale: ["1 1", "1.28 0.72", "0.92 1.1", "1 1"] };
const dip = { translate: ["0px 0px", "0px 6px", "0px -2px", "0px 0px"] };
const cheer = { translate: ["0px 0px", "0px -9px", "0px 0px"] };

/**
 * The felt-ball "p" and the wordmark. When the home page loads the ball rolls in
 * from off the screen and strikes the word like bowling pins. On hover it
 * bounces twice like before a serve and spins; every fourth hover it gets
 * smashed out of the nav and drops back in, and the word flinches. Nothing
 * moves with reduced motion.
 */
export function BallLogo({ label, href, rollIn = true }: { label: string; href: string; rollIn?: boolean }) {
  const [scope, animate] = useAnimate<HTMLAnchorElement>();
  const ball = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  const spin = useRef<HTMLImageElement>(null);
  const word = useRef<HTMLSpanElement>(null);
  const busy = useRef(false);
  const angle = useRef(0);
  const hovers = useRef(0);

  useEffect(() => {
    if (!rollIn || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => void run(intro), 250);
    return () => window.clearTimeout(timer);
    // `run` and `intro` only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Plays one routine at a time: a hover mid-rally is ignored. */
  async function run(routine: () => Promise<void>) {
    if (busy.current || !ball.current) return;
    busy.current = true;
    try {
      await routine();
    } catch {
      // Stopped when the page leaves; nothing to clean up.
    } finally {
      busy.current = false;
    }
  }

  function letterAt(index: number) {
    return word.current!.children[index] as HTMLElement;
  }

  function turn(by: number, duration: number) {
    const from = angle.current;
    angle.current += by;
    return animate(spin.current!, { rotate: [`${from}deg`, `${angle.current}deg`] }, { duration, ease: "linear" });
  }

  function land(letter?: number) {
    animate(body.current!, squash, { duration: 0.26, ease: "easeOut" });
    if (letter !== undefined) animate(letterAt(letter), dip, { duration: 0.32, ease: "easeOut" });
  }

  function wave(delay = 0) {
    letters.forEach((_, index) => {
      animate(letterAt(index), cheer, { duration: 0.34, delay: delay + index * 0.045, ease: "easeOut" });
    });
  }

  /**
   * Rolls in from off the screen, strikes the word like bowling pins and
   * bounces back home. Rotation matches the distance rolled.
   */
  async function intro() {
    const el = ball.current!;
    const size = el.getBoundingClientRect();
    const roll = (x: number) => (x / (Math.PI * size.width)) * 360;
    const startX = -(size.right + 24);
    const contactX = 14;

    el.style.translate = `${startX}px 0px`;
    angle.current = roll(startX);
    spin.current!.style.rotate = `${angle.current}deg`;
    el.dataset.live = "";

    const rollIn = { duration: 0.62, ease: [0.3, 0.7, 0.45, 1] as const };
    animate(spin.current!, { rotate: [`${angle.current}deg`, `${roll(contactX)}deg`] }, rollIn);
    angle.current = roll(contactX);
    await animate(el, { translate: [`${startX}px 0px`, `${contactX}px 0px`] }, rollIn);

    // Strike: the ball squashes against the "P" and the letters go down like pins.
    animate(body.current!, { scale: ["1 1", "0.82 1.12", "1.06 0.95", "1 1"] }, { duration: 0.3, ease: "easeOut" });
    letters.forEach((_, index) => {
      const last = index === letters.length - 1;
      animate(
        letterAt(index),
        { rotate: last ? ["0deg", "38deg", "-12deg", "5deg", "0deg"] : ["0deg", "20deg", "-7deg", "2deg", "0deg"] },
        { duration: last ? 0.9 : 0.6, delay: 0.03 + index * 0.05, ease: "easeOut" },
      );
    });
    turn(-50, 0.3);
    await animate(el, { translate: hop({ x: contactX, y: 0 }, { x: 0, y: 0 }, 10, 10) }, { duration: 0.3, ease: "linear" });
    land();
  }

  /** Two bounces on the spot, like before a serve, then a spin. */
  async function dribble() {
    for (let bounce = 0; bounce < 2; bounce++) {
      animate(body.current!, { scale: ["1 1", "1 1", "1.2 0.8", "1 1"] }, { duration: 0.26, times: [0, 0.45, 0.55, 1] });
      await animate(
        ball.current!,
        { translate: ["0px 0px", "0px 7px", "0px 0px"] },
        { duration: 0.26, ease: ["easeIn", "easeOut"] },
      );
    }
    const from = angle.current;
    angle.current += 360;
    await animate(
      spin.current!,
      { rotate: [`${from}deg`, `${angle.current}deg`] },
      { duration: 0.55, ease: [0.34, 1.56, 0.64, 1] },
    );
  }

  /** Smashed out of the nav, then it drops back in and the word flinches. */
  async function smash() {
    const home = { x: 0, y: 0 };
    animate(body.current!, squash, { duration: 0.18 });
    turn(720, 0.3);
    await animate(ball.current!, { translate: ["0px 0px", "0px -180px"] }, { duration: 0.3, ease: [0.2, 0.8, 0.4, 1] });
    await wait(400);
    turn(-200, 0.38);
    await animate(ball.current!, { translate: ["0px -180px", "0px 0px"] }, { duration: 0.38, ease: [0.55, 0, 1, 0.45] });
    land();
    letters.forEach((_, index) => {
      animate(letterAt(index), dip, { duration: 0.3, delay: index * 0.02 });
    });
    await animate(ball.current!, { translate: hop(home, home, 22, 10) }, { duration: 0.3, ease: "linear" });
    land();
    await animate(ball.current!, { translate: hop(home, home, 7, 6) }, { duration: 0.16, ease: "linear" });
    wave();
  }

  function onPointerEnter() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || busy.current) return;
    hovers.current += 1;
    void run(hovers.current % 4 === 0 ? smash : dribble);
  }

  return (
    <a className={`l-brand${rollIn ? "" : " l-brand-still"}`} href={href} aria-label={label} ref={scope} onPointerEnter={onPointerEnter}>
      <span className="l-ball" ref={ball}>
        <span className="l-ball-body" ref={body}>
          {/* The app's felt-ball "p", on a transparent background. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a 160px PNG, already sized */}
          <img src="/brand/padelaso-ball.png" width={48} height={48} alt="" ref={spin} draggable={false} />
        </span>
      </span>
      <span className="l-wordmark" ref={word}>
        {letters.map((letter, index) => (
          <span key={index}>{letter}</span>
        ))}
      </span>
    </a>
  );
}
