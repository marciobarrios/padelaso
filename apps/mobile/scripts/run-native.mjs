// Usage: node scripts/run-native.mjs <ios|android> [expo run options]
//
// `expo run:<platform>` reuses an existing ios/ or android/ folder, so changes
// to app config, plugins, icons or native dependencies never reach the build.
// This compares the native fingerprint (the same hash as runtimeVersion) with
// the one saved at the last regeneration and runs a clean prebuild when they
// differ, then hands over to `expo run`.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [platform, ...runArgs] = process.argv.slice(2);
if (platform !== "ios" && platform !== "android") {
  console.error("Usage: node scripts/run-native.mjs <ios|android> [expo run options]");
  process.exit(1);
}

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
// Expo commands load .env files themselves; give them the environment as it was.
const childEnv = { ...process.env };
// app.config.ts reads .env.local values (APPLE_TEAM_ID, ...), so load them as Expo does.
expoRequire("@expo/env").load(appRoot, { silent: true });
// The generated project keeps the Sentry DSN, which isn't part of the hash (with-crash-reports.js).
const fingerprint = async () =>
  (
    await expoRequire("@expo/fingerprint").createFingerprintAsync(appRoot, {
      platforms: [platform],
      silent: true,
    })
  ).hash + (process.env.EXPO_PUBLIC_SENTRY_DSN ?? "");

function expo(args, env = childEnv) {
  const result = spawnSync("expo", args, { cwd: appRoot, env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Inside the generated folder, so `prebuild --clean` or deleting it forces a regeneration.
const stampFile = path.join(appRoot, platform, ".padelaso-fingerprint");
const stamp = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, "utf8").trim() : null;
if (stamp !== (await fingerprint())) {
  console.log(
    stamp
      ? `Native config changed since ${platform}/ was generated; regenerating it.`
      : `No record of how ${platform}/ was generated; regenerating it.`,
  );
  // ios/ and android/ are generated and ignored, so skip the uncommitted-changes prompt.
  expo(["prebuild", "--platform", platform, "--clean"], { ...childEnv, EXPO_NO_GIT_STATUS: "1" });
  // Hash again: the generated project feeds React Native's autolinking config,
  // so the fingerprint with the folder present differs from the one without it.
  fs.writeFileSync(stampFile, `${await fingerprint()}\n`);
}

expo([`run:${platform}`, ...runArgs]);
