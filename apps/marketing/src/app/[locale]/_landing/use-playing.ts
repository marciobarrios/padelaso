"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * Whether a looping picture should play: once 60% of it is on screen, until
 * it has left the screen completely, so it never starts or stops while only
 * an edge shows. Never with reduced motion.
 */
export function usePlaying(ref: RefObject<Element | null>) {
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = false;
    const update = () => setPlaying(inView && !reduced.matches);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio >= 0.6) inView = true;
        else if (!entry.isIntersecting) inView = false;
        update();
      },
      { threshold: [0, 0.6] },
    );
    observer.observe(node);
    reduced.addEventListener("change", update);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", update);
    };
  }, [ref]);

  return playing;
}

/** Waits `ms`, or rejects as soon as `signal` aborts. */
export function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
