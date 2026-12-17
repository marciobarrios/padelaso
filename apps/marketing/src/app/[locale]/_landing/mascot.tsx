"use client";

/*
 * The sample players' faces: characters from page-mascot by Kamran Ahmed
 * (https://github.com/nilbuild/page-mascot), MIT licensed, notice in
 * public/mascots/LICENSE. Each one is two 3×3 sprite sheets, nine head
 * directions and nine expressions. This is the library's `Mascot`, adapted:
 * it fills the frame it sits in, is decorative (the pictures around it carry
 * the meaning), blinks and glances around on its own, and can be told to pull
 * a face when something happens to its player.
 */

import { type CSSProperties, useEffect, useRef, useState } from "react";

/** Which drawn character plays each sample player. */
const sheets = { pablo: "cap", javi: "beard", marta: "glasses", lucia: "afro" } as const;

export type MascotName = keyof typeof sheets;

const DIRECTIONS = ["up-left", "up", "up-right", "left", "center", "right", "down-left", "down", "down-right"] as const;

const REACTIONS = ["blink", "heart", "sparkle", "surprised", "wink", "bashful", "sleepy", "dizzy", "delighted"] as const;

type Direction = (typeof DIRECTIONS)[number];
export type Mood = (typeof REACTIONS)[number];

// Clockwise from the right, matching atan2 with y pointing down.
const CLOCKWISE: Direction[] = ["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"];
const SECTOR = (Math.PI * 2) / CLOCKWISE.length;
const HYSTERESIS = 0.12;
const DEAD_ZONE = 70;

/** Where a face looks on its own, without a mouse to follow. Mostly ahead. */
const GLANCES: Direction[] = ["center", "center", "left", "right", "up-left", "up-right", "down-left", "down-right"];

const PAYOFFS: Mood[] = ["heart", "sparkle", "delighted"];
const BOOP_PAYOFF = 120;
const BOOP_END = 560;
const SQUASH_MS = 420;
const DIZZY_AFTER = 4;
const DIZZY_WINDOW = 1600;
const DIZZY_END = 1100;
const BLINK_MS = 150;

const SQUASH: Keyframe[] = [
  { transform: "scale(1, 1)", easing: "ease-in" },
  { transform: "scale(1.10, 0.86)", offset: 0.18, easing: "ease-out" },
  { transform: "scale(0.95, 1.08)", offset: 0.45, easing: "ease-in-out" },
  { transform: "scale(1.03, 0.97)", offset: 0.72, easing: "ease-in-out" },
  { transform: "scale(1, 1)" },
];

// background-size 300% makes each cell a clean 0/50/100% step on both axes.
function cell(index: number): CSSProperties {
  return { backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%` };
}

function wrap(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * A sample player's face. It follows the mouse, reacts when poked, and now and
 * then blinks (and, without a mouse, looks around). `mood` holds an expression
 * for as long as it is set.
 */
export function Mascot({ name, mood }: { name: MascotName; mood?: Mood | null }) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const squashRef = useRef<HTMLSpanElement>(null);
  const timersRef = useRef<number[]>([]);
  const boopsRef = useRef({ count: 0, at: 0 });
  const [direction, setDirection] = useState<Direction>("center");
  const [reaction, setReaction] = useState<Mood | null>(null);
  const [blinking, setBlinking] = useState(false);

  // Follow the mouse.
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let sector = -1;
    let pointer: { x: number; y: number } | null = null;

    const aim = () => {
      const node = rootRef.current;
      if (!node || !pointer) return;
      const box = node.getBoundingClientRect();
      const dx = pointer.x - (box.left + box.width / 2);
      const dy = pointer.y - (box.top + box.height / 2);

      if (Math.hypot(dx, dy) < DEAD_ZONE) {
        sector = -1;
        setDirection("center");
        return;
      }

      // Hold the current sector until the pointer is well past its edge.
      const angle = Math.atan2(dy, dx);
      if (sector !== -1 && Math.abs(wrap(angle - sector * SECTOR)) < SECTOR / 2 + HYSTERESIS) return;

      sector = (Math.round(angle / SECTOR) + CLOCKWISE.length) % CLOCKWISE.length;
      setDirection(CLOCKWISE[sector]);
    };

    const onPointerMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      aim();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("scroll", aim, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", aim);
    };
  }, []);

  // Blink now and then while on screen, and look around when no mouse leads
  // the way. Never with reduced motion.
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let visible = false;
    let timer = 0;
    let blink = 0;

    const tick = () => {
      if (!fine && Math.random() < 0.55) {
        setDirection(GLANCES[Math.floor(Math.random() * GLANCES.length)]);
      } else {
        setBlinking(true);
        blink = window.setTimeout(() => setBlinking(false), BLINK_MS);
      }
      schedule();
    };

    const schedule = () => {
      window.clearTimeout(timer);
      if (visible && !reduced.matches) timer = window.setTimeout(tick, 1600 + Math.random() * 3400);
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    observer.observe(node);
    reduced.addEventListener("change", schedule);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", schedule);
      window.clearTimeout(timer);
      window.clearTimeout(blink);
    };
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach(window.clearTimeout);
    };
  }, []);

  const boop = () => {
    timersRef.current.forEach(window.clearTimeout);
    timersRef.current = [];

    const later = (ms: number, next: Mood | null) => {
      timersRef.current.push(window.setTimeout(() => setReaction(next), ms));
    };

    const now = Date.now();
    const boops = boopsRef.current;
    boops.count = now - boops.at < DIZZY_WINDOW ? boops.count + 1 : 1;
    boops.at = now;

    if (boops.count >= DIZZY_AFTER) {
      boops.count = 0;
      setReaction("dizzy");
      later(DIZZY_END, null);
    } else {
      setReaction("blink");
      later(BOOP_PAYOFF, PAYOFFS[(boops.count - 1) % PAYOFFS.length]);
      later(BOOP_END, null);
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Per-keyframe easing with the effect itself linear: an easing on the effect
    // would reinterpret every offset and front-load the whole bounce.
    squashRef.current?.animate(SQUASH, { duration: SQUASH_MS, easing: "linear" });
  };

  const face = reaction ?? mood ?? (blinking ? "blink" : null);
  const sheet = sheets[name];

  return (
    <span className="l-mascot" ref={rootRef} onPointerDown={boop} aria-hidden="true">
      <span className="l-mascot-body" ref={squashRef}>
        <span
          className="l-mascot-sheet"
          style={{
            backgroundImage: `url(/mascots/${sheet}-directions.webp)`,
            ...cell(DIRECTIONS.indexOf(direction)),
            opacity: face ? 0 : 1,
          }}
        />
        {/* Always there, so the sheet loads up front and never on the first poke. */}
        <span
          className="l-mascot-sheet"
          style={{
            backgroundImage: `url(/mascots/${sheet}-reactions.webp)`,
            ...cell(REACTIONS.indexOf(face ?? "blink")),
            opacity: face ? 1 : 0,
          }}
        />
      </span>
    </span>
  );
}
