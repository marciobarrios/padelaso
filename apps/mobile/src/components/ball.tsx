import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Mask, Path, Rect } from "react-native-svg";

// Land on whole frames at 60 Hz. Each flight lasts about 65% of the last.
const contacts = [18, 39, 53, 62, 68, 72];
const duration = 1200;

function ballDrop(progress: number) {
  const frame = progress * contacts[contacts.length - 1];
  const fall = contacts[0];
  if (frame < fall) return (frame / fall) ** 2;
  for (let i = 1; i < contacts.length; i++) {
    const start = contacts[i - 1];
    const end = contacts[i];
    // Same acceleration as the initial drop, with zero height at each contact.
    if (frame < end) return 1 - ((frame - start) * (end - frame)) / (fall * fall);
  }
  return 1;
}

const seam = "M41 96C32 85 27 67 28.5 48C30 35 40.5 26 52.5 25.5C64.5 25 72.5 31.5 72.5 40C72.5 49 64.5 54 54 54C44 54 35.5 55 29.5 60";

/** The same clipped P seam as public/brand/ball.svg; `mono` is ball-mono.svg, one ink with the seam cut out. */
export function Ball({ size = 72, drop = false, mono }: { size?: number; drop?: boolean; /** The single colour. */ mono?: string }) {
  // Start above the sign-in cover before the motion preference resolves.
  const [y] = useState(() => new Animated.Value(drop ? -size * 1.55 : 0));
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
        Animated.timing(y, { toValue: 0, duration, easing: ballDrop, useNativeDriver: true }).start();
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
      {mono ? (
        <Svg width={size} height={size} viewBox="10 10 80 80">
          <Defs>
            <Mask id="seam" maskUnits="userSpaceOnUse" x={0} y={0} width={100} height={100}>
              <Rect width={100} height={100} fill="white" />
              <Path d={seam} stroke="black" fill="none" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
            </Mask>
          </Defs>
          <Circle cx={50} cy={50} r={40} fill={mono} mask="url(#seam)" />
        </Svg>
      ) : (
        <Svg width={size} height={size} viewBox="10 10 80 80">
          <Defs>
            <ClipPath id="ball">
              <Circle cx={50} cy={50} r={40} />
            </ClipPath>
          </Defs>
          <G clipPath="url(#ball)">
            <Circle cx={50} cy={50} r={40} fill="#b4d41f" />
            <Circle cx={45} cy={45} r={40} fill="#d5f03a" />
            <Path d={seam} stroke="white" fill="none" strokeWidth={7.5} strokeLinecap="round" />
          </G>
        </Svg>
      )}
    </Animated.View>
  );
}
