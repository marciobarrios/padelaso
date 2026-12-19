import { useRef, useState, type ComponentRef } from "react";
import { Animated, type GestureResponderEvent, type View } from "react-native";
import { useReduceMotion } from "../components/use-reduce-motion";

/**
 * Leans a card towards the finger on it, as the web's use-card-tilt.ts. It only
 * listens to the touches, so a vertical swipe still scrolls the page, which
 * cancels them and lets the card go. Nothing moves with Reduce Motion.
 */
export function useCardTilt() {
  const reduce = useReduceMotion();
  const card = useRef<ComponentRef<typeof View>>(null);
  const box = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const [held, setHeld] = useState(false);
  // -1 to 1 from the card's centre.
  const [lean] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [light] = useState(() => new Animated.Value(0));

  const follow = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const { x, y, width, height } = box.current;
    if (reduce || !width || !height) return;
    const at = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
    Animated.spring(lean, {
      toValue: { x: at((pageX - x) / width), y: at((pageY - y) / height) },
      damping: 18,
      stiffness: 260,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
  };
  const shine = (toValue: number) => Animated.timing(light, { toValue, duration: 250, useNativeDriver: true }).start();
  const release = () => {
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
      onTouchStart: (event: GestureResponderEvent) => {
        if (reduce) return;
        setHeld(true);
        shine(1);
        event.persist();
        card.current?.measure((_x, _y, width, height, pageX, pageY) => {
          box.current = { x: pageX, y: pageY, width, height };
          follow(event);
        });
      },
      onTouchMove: follow,
      onTouchEnd: release,
      onTouchCancel: release,
    },
  };
}
