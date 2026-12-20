import { Platform } from "react-native";
import { totalMemory } from "expo-device";

/**
 * Whether the phone has little memory, so it skips the player card's motion,
 * as the web's use-low-end-device.ts. Android reports a bit less than it's
 * sold with: under 4 GiB is a 4 GB phone. iPhones stay smooth with less.
 */
export const lowEndDevice = Platform.OS === "android" && totalMemory !== null && totalMemory < 4 * 1024 ** 3;
