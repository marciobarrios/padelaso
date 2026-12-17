"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { sleep, usePlaying } from "./use-playing";

type Slide = { label: string; value: number; color: string };

/** Front, then the slide fanned out on the right, then the one on the left. */
const slots = ["front", "right", "left"] as const;

/** Each slide's segment in the story progress bar, as on the real Wrapped. */
const SEGMENTS = 5;

/**
 * The yearly Wrapped as a fan of story slides. On screen the front slide's
 * progress bar fills, it slips to the back of the fan and the next one comes
 * forward, its number counting up.
 */
export function WrappedCarousel({ slides }: { slides: Slide[] }) {
  const root = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  /** Which slide is at the front; the others follow in order. */
  const [front, setFront] = useState(0);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function countUp(index: number) {
      const target = slides[index].value;
      // A year reads as a year: it doesn't count.
      if (target > 999) return setShown(null);
      for (let step = 1; step <= 12; step++) {
        setShown(Math.round((target * step) / 12));
        await sleep(45, signal);
      }
      setShown(null);
    }

    async function loop() {
      let index = 0;
      for (;;) {
        await sleep(2600, signal);
        index = (index + 1) % slides.length;
        setFront(index);
        setShown(slides[index].value > 999 ? null : 0);
        await sleep(250, signal);
        await countUp(index);
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setFront(0);
      setShown(null);
    };
  }, [playing, slides]);

  return (
    <div className="l-slides" ref={root} data-live={playing || undefined}>
      {slides.map((slide, index) => {
        const slot = slots[(index - front + slides.length) % slides.length];
        return (
          <div className="l-slide" data-slot={slot} key={slide.label} style={{ "--c": slide.color } as CSSProperties}>
            <div>
              <div className="l-slide-progress">
                {Array.from({ length: SEGMENTS }, (_, segment) => (
                  <i key={segment} className={segment < index ? "is-done" : segment === index ? "is-now" : undefined} />
                ))}
              </div>
              <span>{slide.label}</span>
            </div>
            <strong>{slot === "front" && shown !== null ? shown : slide.value}</strong>
          </div>
        );
      })}
    </div>
  );
}
