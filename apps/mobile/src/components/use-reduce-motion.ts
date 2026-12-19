import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Whether the phone asks for less motion. True until it answers, so nothing moves before. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let current = true;
    const change = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (current) setReduce(value);
    });
    return () => {
      current = false;
      change.remove();
    };
  }, []);
  return reduce;
}
