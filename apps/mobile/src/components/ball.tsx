import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Path } from "react-native-svg";

/** The same clipped P seam as public/brand/ball.svg. One bounce on entry. */
export function Ball({ size = 72 }: { size?: number }) {
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let mounted = true;
    const stop = () => y.setValue(0);
    const change = AccessibilityInfo.addEventListener("reduceMotionChanged", stop);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!mounted || reduce) return;
      y.setValue(-22);
      Animated.spring(y, { toValue: 0, damping: 9, stiffness: 220, useNativeDriver: true }).start();
    });
    return () => {
      mounted = false;
      change.remove();
      y.stopAnimation();
    };
  }, [y]);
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
