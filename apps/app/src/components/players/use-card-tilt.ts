import { useState, type PointerEvent } from "react";

/**
 * Where the pointer is on a card's frame, as `--tilt-x` and `--tilt-y` from -1
 * to 1 on the frame itself, so moving doesn't render. A mouse counts while it's over the
 * card, a finger while it's down; a vertical swipe scrolls and lets go.
 */
export function useCardTilt() {
  const [held, setHeld] = useState(false);

  const follow = (event: PointerEvent<HTMLElement>) => {
    const card = event.currentTarget;
    const { left, top, width, height } = card.getBoundingClientRect();
    const lean = (at: number) => Math.max(-1, Math.min(1, at * 2 - 1)).toFixed(3);
    card.style.setProperty("--tilt-x", lean((event.clientX - left) / width));
    card.style.setProperty("--tilt-y", lean((event.clientY - top) / height));
    setHeld(true);
  };
  const release = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.style.removeProperty("--tilt-x");
    event.currentTarget.style.removeProperty("--tilt-y");
    setHeld(false);
  };

  return {
    held,
    tilt: {
      "data-held": held ? "" : undefined,
      onPointerDown: follow,
      onPointerMove: follow,
      onPointerLeave: release,
      onPointerCancel: release,
    },
  };
}
