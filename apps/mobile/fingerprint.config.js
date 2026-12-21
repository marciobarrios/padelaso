// Expo hashes this whole app folder for the native runtime fingerprint
// (runtimeVersion policy "fingerprint"). Ignore files that ship only in the
// JS bundle or never reach a build, so a JS-only change keeps the runtime and
// a Swift, Watch, native module, plugin or app config change always gets a new one.
/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  // On Android the hash leaves these out: with-crash-reports.js reads them, it doesn't import them.
  extraSources: [{ type: "dir", filePath: "plugins/crash-reports", reasons: ["withCrashReports"] }],
  ignorePaths: [
    "src/**/*",
    "tests/**/*",
    "evidence/**/*",
    // Store listing text, pushed to the stores without a new build.
    "store.config.json",
    "fastlane/**/*",
    "dist/**/*",
    // Tool caches and logs that change while builds and tests run.
    ".expo/**/*",
    ".turbo/**/*",
    // Written from assets/app-icon.png while the native project is generated.
    "targets/watch/Assets.xcassets/**/*",
    "**/*.md",
    ".env*",
    "eslint.config.cjs",
    "tsconfig.json",
  ],
};
