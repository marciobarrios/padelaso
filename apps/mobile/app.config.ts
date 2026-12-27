import type { ExpoConfig } from "expo/config";
import packageJson from "./package.json" with { type: "json" };

// Expo evaluates this on the build host. Never spread process.env into extra.
// Each environment installs side by side with its own name, link scheme and
// bundle/package ID. Keep schemes and web hosts in sync with
// src/config/public-settings.ts. Only production opens the web app's shared
// links (Universal Links and App Links); apps/app serves the matching
// .well-known files for com.padelaso.mobile.
const environments = {
  development: { name: "Padelaso Dev", scheme: "padelaso-dev", id: "com.padelaso.mobile.dev", webHost: null },
  test: { name: "Padelaso Test", scheme: "padelaso-test", id: "com.padelaso.mobile.test", webHost: null },
  production: { name: "Padelaso", scheme: "padelaso", id: "com.padelaso.mobile", webHost: "app.padelaso.com" },
} as const;
const environment = process.env.EXPO_PUBLIC_APP_ENV ?? "development";
if (!Object.hasOwn(environments, environment)) {
  throw new Error("EXPO_PUBLIC_APP_ENV must be development, test or production.");
}
const variant = environments[environment as keyof typeof environments];

// One build number for the iPhone app, its embedded Watch app and Android.
// Raise it for every store or TestFlight upload. See RELEASE.md.
const buildNumber = process.env.APP_BUILD_NUMBER ?? "1";
if (!/^[1-9][0-9]{0,8}$/.test(buildNumber)) {
  throw new Error("APP_BUILD_NUMBER must be a positive whole number.");
}
const allowedPublicNames = new Set([
  "EXPO_PUBLIC_APP_ENV",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "EXPO_PUBLIC_WEB_URL",
  "EXPO_PUBLIC_SENTRY_DSN",
]);
for (const name of Object.keys(process.env)) {
  if (name.startsWith("EXPO_PUBLIC_") && !allowedPublicNames.has(name)) {
    throw new Error(
      "Unrecognized public mobile setting. Check apps/mobile/.env.example.",
    );
  }
}
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
  throw new Error(
    "Mobile builds accept only a Supabase publishable client key.",
  );
}

// The DSN's public part only: an old-style DSN also carries a secret (key:secret@).
const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (dsn && !/^https:\/\/[0-9a-f]+@[a-z0-9.-]+\/[0-9]+$/.test(dsn)) {
  throw new Error("EXPO_PUBLIC_SENTRY_DSN must be a Sentry DSN without a secret.");
}

const projectId = process.env.EAS_PROJECT_ID;
if (projectId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) {
  throw new Error("EAS_PROJECT_ID must be the real Expo project UUID.");
}

const config: ExpoConfig = {
  name: variant.name,
  slug: "padelaso",
  ...(projectId ? { extra: { eas: { projectId } } } : {}),
  // The version lives in package.json only.
  version: packageJson.version,
  // A JS bundle runs only on the native build it was made for. The fingerprint
  // changes with native code, the Watch target, plugins and app config; see
  // fingerprint.config.js and RELEASE.md.
  runtimeVersion: { policy: "fingerprint" },
  // The opaque 1024px icon also feeds the Watch target and Android's legacy icon.
  icon: "./assets/app-icon.png",
  scheme: variant.scheme,
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  platforms: ["ios", "android"],
  backgroundColor: "#2f57f5",
  // System-shown iOS text (permission prompts) per language, written to each
  // <lang>.lproj/InfoPlist.strings. Keep one file per @padelaso/i18n locale.
  locales: {
    es: "./locales/es.json",
    en: "./locales/en.json",
    ca: "./locales/ca.json",
  },
  ios: {
    ...(process.env.APPLE_TEAM_ID
      ? { appleTeamId: process.env.APPLE_TEAM_ID }
      : {}),
    buildNumber,
    bundleIdentifier: variant.id,
    // iOS 18+ home-screen styles: dark and tinted use the ball on transparency.
    icon: {
      light: "./assets/app-icon.png",
      dark: "./assets/app-icon-dark.png",
      tinted: "./assets/app-icon-tinted.png",
    },
    ...(variant.webHost ? { associatedDomains: [`applinks:${variant.webHost}`] } : {}),
    supportsTablet: true,
    usesAppleSignIn: true,
    infoPlist: {
      // The expo-localization plugin below lists the languages (CFBundleLocalizations).
      CFBundleDevelopmentRegion: "es",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: variant.id,
    // The Firebase project that delivers Android notifications (RELEASE.md).
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    versionCode: Number(buildNumber),
    // The ball sits inside the adaptive icon's 66% safe zone. The monochrome
    // layer is the themed icon on Android 13+.
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon-foreground.png",
      // The same dark diagonal gradient as the iOS icon's background.
      backgroundImage: "./assets/adaptive-icon-background.png",
      monochromeImage: "./assets/adaptive-icon-monochrome.png",
      backgroundColor: "#2f57f5",
    },
    permissions: [],
    // expo-haptics asks for it, but the app only uses view haptics, which need no permission
    // and follow the phone's Touch feedback setting (src/live/haptics.ts).
    blockedPermissions: ["android.permission.VIBRATE"],
    // The shared season link, /temporada?grupo=…&temporada=… (seasonSharePath),
    // the links shared with image cards, /compartido/… (shareLinkPath), group
    // invites, /join/CODE (invitePath), and scheduled matches, /partido/…
    // (scheduledMatchPath). Only those paths, so other web links stay in the browser.
    ...(variant.webHost
      ? {
          intentFilters: [
            {
              action: "VIEW",
              autoVerify: true,
              data: [
                { scheme: "https", host: variant.webHost, path: "/temporada" },
                { scheme: "https", host: variant.webHost, pathPrefix: "/compartido/" },
                { scheme: "https", host: variant.webHost, pathPrefix: "/join/" },
                { scheme: "https", host: variant.webHost, pathPrefix: "/partido/" },
              ],
              category: ["BROWSABLE", "DEFAULT"],
            },
          ],
        }
      : {}),
  },
  plugins: [
    // The generated exp+<slug> scheme is the same in every environment, so the
    // dev server's QR code could open Padelaso Test instead of Padelaso Dev.
    // Without it, Expo CLI links to the environment's own scheme.
    ["expo-dev-client", { addGeneratedScheme: false }],
    "expo-router",
    "expo-font",
    "expo-secure-store",
    "expo-web-browser",
    "expo-apple-authentication",
    // Padelaso's languages (@padelaso/i18n `locales`), so iOS Settings and Android 13+
    // list them as per-app languages. Android applies a change without restarting.
    ["expo-localization", { supportedLocales: ["es", "en", "ca"], allowDynamicLocaleChangesAndroid: true }],
    ["expo-splash-screen", { image: "./assets/splash-ball.png", imageWidth: 96, backgroundColor: "#2f57f5" }],
    // Android draws the icon in one colour, from its transparency.
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#2f57f5" }],
    "@bacons/apple-targets",
    "./plugins/with-watch-build-number",
    "./plugins/with-crash-reports",
  ],
};
export default config;
