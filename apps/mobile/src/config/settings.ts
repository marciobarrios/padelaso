import { parsePublicSettings, webOrigins } from "./public-settings";

// Static property access is required for Expo's public env replacement.
export const settings = parsePublicSettings({
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  debug: __DEV__,
});

/** The web app shared links point to, or null when this build shares none. */
export const webOrigin = settings.status === "invalid" ? null : webOrigins[settings.environment];

/**
 * Email and password sign-in, for the seeded accounts of a local Supabase
 * stack (MAR-404). Only debug builds pointed at a local stack offer it:
 * release builds have `__DEV__` false, and no setting turns it on.
 */
export const passwordSignIn =
  __DEV__ && settings.status === "configured" && settings.local;
