import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path } from "react-native-svg";

/** The same clipped P seam as public/brand/ball.svg. */
export function Ball({ size = 72, drop = false }: { size?: number; drop?: boolean }) {
  // Start above the sign-in cover before the motion preference resolves.
  const [y] = useState(() => new Animated.Value(drop ? -size * 1.4 : 0));
  useEffect(() => {
    let cancelled = false;
    const stop = () => {
      cancelled = true;
      y.setValue(0);
    };
    const change = AccessibilityInfo.addEventListener("reduceMotionChanged", stop);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) return stop();
      if (drop) {
        Animated.timing(y, { toValue: 0, duration: 880, easing: Easing.bounce, useNativeDriver: true }).start();
        return;
      }
      y.setValue(-22);
      Animated.spring(y, { toValue: 0, damping: 9, stiffness: 220, useNativeDriver: true }).start();
    });
    return () => {
      cancelled = true;
      change.remove();
      y.stopAnimation();
    };
  }, [drop, y]);
  return (
    <Animated.View accessible={false} style={{ alignSelf: "center", transform: [{ translateY: y }] }}>
      <Svg width={size} height={size} viewBox="10 10 80 80">
        <Defs>
          <ClipPath id="ball">
            <Circle cx={50} cy={50} r={40} />
          </ClipPath>
        </Defs>
        <G clipPath="url(#ball)">
          <Circle cx={50} cy={50} r={40} fill="#b4d41f" />
          <Circle cx={45} cy={45} r={40} fill="#d5f03a" />
          <Path
            d="M41 96C32 85 27 67 28.5 48C30 35 40.5 26 52.5 25.5C64.5 25 72.5 31.5 72.5 40C72.5 49 64.5 54 54 54C44 54 35.5 55 29.5 60"
            stroke="white"
            fill="none"
            strokeWidth={7.5}
            strokeLinecap="round"
          />
        </G>
      </Svg>
    </Animated.View>
  );
}
