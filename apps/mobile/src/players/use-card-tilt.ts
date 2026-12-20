import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, type GestureResponderEvent, type View } from "react-native";
import { lowEndDevice } from "../components/low-end-device";
import { useReduceMotion } from "../components/use-reduce-motion";

/** How long the card takes to catch up with the finger, roughly. */
const CATCH_UP_MS = 60;

/**
 * Leans a card towards the finger on it, as the web's use-card-tilt.ts. It only
 * listens to the touches, so a vertical swipe still scrolls the page, which
 * cancels them and lets the card go. Nothing moves with Reduce Motion or on a
 * low-end phone.
 */
export function useCardTilt() {
  const reduce = useReduceMotion();
  const card = useRef<ComponentRef<typeof View>>(null);
  const box = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const target = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  const down = useRef(false);
  const [held, setHeld] = useState(false);
  // -1 to 1 from the card's centre.
  const [lean] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [light] = useState(() => new Animated.Value(0));

  useEffect(
    () => () => {
      down.current = false;
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const aim = (pageX: number, pageY: number) => {
    const { x, y, width, height } = box.current;
    if (!width || !height) return;
    const at = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
    target.current = { x: at((pageX - x) / width), y: at((pageY - y) / height) };
  };
  // Eased here, not with a spring per move: Android sends a move every frame,
  // and a native animation started again every frame never gets going.
  const follow = (from: { x: number; y: number }) => {
    cancelAnimationFrame(frame.current);
    let at = from;
    let before = performance.now();
    const step = (now: number) => {
      const share = 1 - Math.exp(Math.min(0, before - now) / CATCH_UP_MS);
      before = now;
      at = { x: at.x + (target.current.x - at.x) * share, y: at.y + (target.current.y - at.y) * share };
      lean.setValue(at);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const shine = (toValue: number) => Animated.timing(light, { toValue, duration: 250, useNativeDriver: true }).start();
  const release = () => {
    down.current = false;
    cancelAnimationFrame(frame.current);
    setHeld(false);
    shine(0);
    // It swings back a little past flat.
    Animated.spring(lean, { toValue: { x: 0, y: 0 }, damping: 7, stiffness: 160, mass: 0.8, useNativeDriver: true }).start();
  };

  return {
    held,
    lean,
    light,
    touches: {
      ref: card,
      onTouchStart: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
        if (reduce || lowEndDevice) return;
        down.current = true;
        setHeld(true);
        shine(1);
        target.current = { x: 0, y: 0 };
        card.current?.measure((_x, _y, width, height, x, y) => {
          box.current = { x, y, width, height };
          aim(pageX, pageY);
        });
        // From where it is: it may still be swinging back. Each axis alone, as
        // ValueXY's own callback doesn't read the native value. Both stop now:
        // the answers can come after the finger has lifted.
        const from = { x: 0, y: 0 };
        lean.x.stopAnimation((x) => {
          from.x = x;
        });
        lean.y.stopAnimation((y) => {
          if (down.current) follow({ x: from.x, y });
        });
      },
      onTouchMove: ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => aim(pageX, pageY),
      onTouchEnd: release,
      onTouchCancel: release,
    },
  };
}
