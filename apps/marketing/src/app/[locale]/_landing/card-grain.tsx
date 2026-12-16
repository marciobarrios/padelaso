"use client";

import { Dithering } from "@paper-design/shaders-react";
import { useReducedMotion } from "motion/react";

/**
 * A slow dithered grain over a card's photo: Paper's Dithering shader, as in
 * the app's Wrapped (WRAPPED_DITHER), kept close to the card's own colour so
 * it reads as texture. Still with reduced motion.
 */
export function CardGrain({ back, front }: { back: string; front: string }) {
  const still = useReducedMotion();
  return (
    <Dithering
      aria-hidden="true"
      className="l-grain"
      colorBack={back}
      colorFront={front}
      shape="warp"
      type="4x4"
      size={2}
      speed={still ? 0 : 0.25}
    />
  );
}
