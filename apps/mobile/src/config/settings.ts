import { parsePublicSettings, webOrigins } from "./public-settings";

// Static property access is required for Expo's public env replacement.
export const settings = parsePublicSettings({
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

/** The web app shared links point to, or null when this build shares none. */
export const webOrigin = settings.status === "invalid" ? null : webOrigins[settings.environment];
