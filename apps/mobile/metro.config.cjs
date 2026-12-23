const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

// Expo owns monorepo discovery, isolated pnpm resolution and native autolinking.
// Sentry's wrapper adds the debug ID that matches a crash report to its source map.
const config = getSentryExpoConfig(__dirname, {
  enableSourceContextInDevelopment: false,
  optionsFile: false,
});

// In development, Expo bundles this folder's .env files and lets their values
// win over the shell's, so `EXPO_PUBLIC_SUPABASE_URL=… pnpm dev` still ran the
// app against the backend in .env.local (MAR-412). Keep them out of Metro: the
// bundle then reads the environment Expo CLI loaded at start, where the shell
// wins and .env files fill in the rest. Restart Metro after editing them.
const escaped = path.join(__dirname, ".env").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
config.resolver.blockList = [
  ...[config.resolver.blockList ?? []].flat(),
  new RegExp(`^${escaped}[^\\\\/]*$`),
];

// Say which backend the bundle uses, so a local run can't reach production unnoticed.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
let backend = "none (offline sample)";
if (url) {
  try {
    backend = new URL(url).host;
  } catch {
    backend = "invalid URL";
  }
}
console.log(`Padelaso mobile: Supabase backend ${backend}`);

module.exports = config;
