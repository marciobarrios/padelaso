import { useEffect, useState } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { useReduceMotion } from "../../components/use-reduce-motion";

// Drawn by generate.mjs, in order: one loop of the web card's dither.
const frames = [
  require("./court-00.png"),
  require("./court-01.png"),
  require("./court-02.png"),
  require("./court-03.png"),
  require("./court-04.png"),
  require("./court-05.png"),
  require("./court-06.png"),
  require("./court-07.png"),
  require("./court-08.png"),
  require("./court-09.png"),
  require("./court-10.png"),
  require("./court-11.png"),
  require("./court-12.png"),
  require("./court-13.png"),
  require("./court-14.png"),
  require("./court-15.png"),
  require("./court-16.png"),
  require("./court-17.png"),
  require("./court-18.png"),
  require("./court-19.png"),
  require("./court-20.png"),
  require("./court-21.png"),
  require("./court-22.png"),
  require("./court-23.png"),
];
const FRAME_MS = 1500;
const FAST_FRAME_MS = 250;
/** Each fade moves in this many steps: four redraws a second at rest, not one per screen refresh. */
const FADE_STEPS = 6;

/**
 * The slow dithered grain on a player card's court, as on the web (MAR-649).
 * Each frame fades in over the last one on the native driver, so nothing runs
 * in JavaScript while it plays. Still with Reduce Motion.
 */
export function CourtGrain({ fast }: { fast: boolean }) {
  const reduce = useReduceMotion();
  const focused = useIsFocused();
  const [time] = useState(() => new Animated.Value(0));
  // In over one step, whole under the next one's fade, then gone.
  const [opacities] = useState(() =>
    frames.map((_, index) =>
      time.interpolate({
        inputRange: [index, index + 1, index + 2, index + 2.01],
        outputRange: [0, 1, 1, 0],
        extrapolate: "clamp",
      }),
    ),
  );
  const playing = focused && !reduce;

  useEffect(() => {
    if (!playing) return;
    let stopped = false;
    const play = (from: number) => {
      const steps = Math.ceil((frames.length - from) * FADE_STEPS);
      time.setValue(from);
      Animated.timing(time, {
        toValue: frames.length,
        duration: (frames.length - from) * (fast ? FAST_FRAME_MS : FRAME_MS),
        easing: (progress) => Math.floor(progress * steps) / steps,
        isInteraction: false,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !stopped) play(0);
      });
    };
    // Carry on from the frame on screen when the speed changes.
    time.stopAnimation((from) => {
      if (!stopped) play(from % frames.length);
    });
    return () => {
      stopped = true;
      time.stopAnimation();
    };
  }, [playing, fast, time]);

  return (
    <View pointerEvents="none" accessible={false} style={styles.grain}>
      <Image source={frames[0]} style={styles.frame} />
      {/* The first frame again at the end, over the last one, closes the loop. */}
      {!reduce &&
        [...frames.slice(1), frames[0]].map((source, index) => (
          <Animated.Image key={index} source={source} fadeDuration={0} style={[styles.frame, { opacity: opacities[index] }]} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grain: { position: "absolute", inset: 0, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  // The size the frames are drawn for: the widest card's court.
  frame: { position: "absolute", width: 450, height: 166 },
});
