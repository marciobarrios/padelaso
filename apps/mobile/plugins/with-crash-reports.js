const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withAppDelegate, withDangerousMod, withInfoPlist, withMainApplication } = require("expo/config-plugins");
const { withSentry } = require("@sentry/react-native/expo");

// Crash and error reports (MAR-169), described in RELEASE.md.
//
// Sentry's native SDKs send native crashes themselves, so the JavaScript
// redaction never sees them. This starts them from app code instead of from
// JavaScript, with their own redaction: crash-reports/CrashReports.{swift,kt}.
const template = (file) => fs.readFileSync(require.resolve(`./crash-reports/${file}`), "utf8");

// Values the native code reads at launch. They come from the environment when
// the native project is generated, not from the app config, so they leave the
// runtime fingerprint as it is.
async function launchValues({ projectRoot, introspect }, platform) {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  // Undefined values, so generating again without a DSN removes the old one.
  if (!dsn || introspect) return { PadelasoSentryDsn: undefined, PadelasoEnvironment: undefined, PadelasoRuntimeVersion: undefined };
  const expoRequire = createRequire(require.resolve("expo/package.json"));
  const { hash } = await expoRequire("@expo/fingerprint").createFingerprintAsync(projectRoot, {
    platforms: [platform],
    silent: true,
  });
  return {
    PadelasoSentryDsn: dsn,
    PadelasoEnvironment: process.env.EXPO_PUBLIC_APP_ENV ?? "development",
    PadelasoRuntimeVersion: hash,
  };
}

// Fails the build when Expo's template changes: a silent miss would ship an app without reports.
function replaceOnce(contents, pattern, replacement) {
  if (contents.includes("CrashReports.start(")) return contents;
  const next = contents.replace(pattern, replacement);
  if (next === contents) throw new Error("with-crash-reports: the native entry point changed; update the plugin.");
  return next;
}

function withIos(config) {
  config = withInfoPlist(config, async (mod) => {
    for (const [name, value] of Object.entries(await launchValues(mod.modRequest, "ios"))) {
      if (value) mod.modResults[name] = value;
      else delete mod.modResults[name];
    }
    return mod;
  });
  // The app target finds the Sentry framework; a separate pod wouldn't. So the code joins AppDelegate.swift.
  return withAppDelegate(config, (mod) => {
    const source = template("CrashReports.swift");
    const contents = replaceOnce(
      mod.modResults.contents,
      /(didFinishLaunchingWithOptions launchOptions:[^{]*\{\n)/,
      "$1    CrashReports.start()\n",
    );
    // Replaces the copy an earlier run added at the end.
    const [appDelegate] = contents.split(`\n${source.split("\n")[0]}`);
    mod.modResults.contents = `${appDelegate}\n${source}`;
    return mod;
  });
}

function withAndroid(config) {
  config = withAndroidManifest(config, async (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    for (const [name, value] of Object.entries(await launchValues(mod.modRequest, "android"))) {
      if (value) AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, name, value);
      else AndroidConfig.Manifest.removeMetaDataItemFromMainApplication(application, name);
    }
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    mod.modResults.contents = replaceOnce(
      mod.modResults.contents,
      /(super\.onCreate\(\)\n)/,
      "$1    CrashReports.start(this)\n",
    );
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    (mod) => {
      const name = mod.android.package;
      const folder = path.join(mod.modRequest.platformProjectRoot, "app/src/main/java", ...name.split("."));
      const source = template("CrashReports.kt");
      fs.writeFileSync(path.join(folder, "CrashReports.kt"), `package ${name}\n\n${source}`);
      return mod;
    },
  ]);
}

module.exports = (config) => {
  // Uploads source maps, dSYMs and Android's R8 mapping from Release builds.
  // Without a token there is nothing to upload with, and the build would fail.
  config = withSentry(config, {
    organization: "marciobarrios",
    project: "padelaso-mobile",
    disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
    experimental_android: { enableAndroidGradlePlugin: true, includeNativeSources: false },
  });
  return withAndroid(withIos(config));
};
