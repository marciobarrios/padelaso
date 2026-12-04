import { useEffect, useRef } from "react";

/** False once the screen is gone, so a late reply doesn't update or navigate it. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
