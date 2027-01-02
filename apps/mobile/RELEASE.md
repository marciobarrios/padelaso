# Mobile releases

How Padelaso's iPhone app, its embedded Apple Watch app and the Android app
are built for testing and release. This file covers the build profiles,
versions and runtime policy (MAR-167), native CI builds and crash reports.
Signing, TestFlight
([MAR-170](https://linear.app/marciobarrios/issue/MAR-170)) and Android
internal testing ([MAR-171](https://linear.app/marciobarrios/issue/MAR-171))
add their sections here as they land.

## Environments

`EXPO_PUBLIC_APP_ENV` picks the app variant. Each one installs side by side
with the others.

| Environment | App name | Link scheme | iPhone / Android ID | Watch ID |
| --- | --- | --- | --- | --- |
| `development` | Padelaso Dev | `padelaso-dev` | `com.padelaso.mobile.dev` | `com.padelaso.mobile.dev.watch` |
| `test` | Padelaso Test | `padelaso-test` | `com.padelaso.mobile.test` | `com.padelaso.mobile.test.watch` |
| `production` | Padelaso | `padelaso` | `com.padelaso.mobile` | `com.padelaso.mobile.watch` |

`app.config.ts` rejects any other value. The link scheme must also be in the
backend's allowed auth redirect URLs (`<scheme>://auth/callback`). The local
stack lists all three in `supabase/config.toml`. The hosted projects are set
in the Supabase dashboard (**Authentication → URL Configuration**): add
`padelaso://auth/callback` before the first production build signs anyone in,
and the Dev or Test scheme to any hosted project those apps point at.

Without `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
any environment opens the offline sample.

## Build profiles

Profiles live in `eas.json`. The same settings work for local Xcode and Gradle
builds by exporting the profile's environment variables.

| Profile | Use | Environment | Distribution | Client |
| --- | --- | --- | --- | --- |
| `development` | Day-to-day work with Metro | `development` | Internal | Dev client, Debug |
| `development-simulator` | Same, iOS Simulator | `development` | Internal | Dev client, Debug |
| `test` / `test-simulator` | Dev client against the test backend | `test` | Internal | Dev client, Debug |
| `preview` | Internal testing on registered devices (ad hoc iOS, Android APK) | `test` | Internal | Release, JS embedded |
| `watch-testflight` | TestFlight beta of the test app | `test` | Store | Release, JS embedded |
| `production` | App Store and Google Play (AAB) | `production` | Store | Release, JS embedded |

`environment` in each profile selects the EAS environment (`development`,
`preview`, `production`) whose variables a cloud build reads.

## Versions and build numbers

- **Version** (`0.1.0`): set only in `apps/mobile/package.json`. The app
  config reads it for the iPhone app, the Watch app and Android. Raise it for
  each user-facing release.
- **Build number**: `APP_BUILD_NUMBER`, a positive whole number, default `1`.
  It becomes the iPhone `CFBundleVersion`, the Watch app's build number and
  Android `versionCode`. Raise it for every upload; App Store Connect and
  Google Play reject a number they have already seen. It was named
  `IOS_BUILD_NUMBER` until MAR-167.

The phone and Watch must carry the same version and build number, or App Store
Connect rejects the upload. `plugins/with-watch-build-number.js` and
`pnpm --filter @padelaso/mobile watch:verify-project` keep and check that
alignment after `native:generate`.

`eas.json` uses `appVersionSource: local`, so EAS reads these values from the
app config and does not count builds for you.

## Runtime policy and JavaScript updates

The app has no over-the-air updates: `expo-updates` is not installed. Every
JavaScript change reaches people in a new native build from the store, so a
JS bundle never runs on a native build it was not built with.

The app config still sets `runtimeVersion: { policy: "fingerprint" }`.
The fingerprint is a hash of everything native: dependencies, config plugins,
app config, the Watch target (`targets/`), native modules (`modules/`) and
`WatchSpike.podspec`. `fingerprint.config.js` leaves out files that only reach
the JS bundle or never ship (`src/`, tests, docs, evidence). So:

- A Swift, Watch, native module, plugin, dependency or app config change gives
  a new fingerprint. It needs a new native build and upload.
- A change under `src/` keeps the fingerprint.

If over-the-air updates are added later, they can only reach builds with the
same fingerprint. That keeps a Watch change from being mistaken for a JS
update. Check a fingerprint from `apps/mobile` with
`pnpm dlx @expo/fingerprint@0.21.9 fingerprint:generate --platform ios`.

## Native CI builds

`.github/workflows/native.yml` (the **Native** workflow) runs on every PR,
and on pushes to `main` that change `apps/mobile/`, `packages/`, the root
`package.json`, the lockfile, `pnpm-workspace.yaml`, `mise.toml` or the
workflow itself. On a PR, a cheap **changes** job checks the same paths: a
web-only PR skips every build. It also runs every Monday, and by hand from the
Actions tab (`workflow_dispatch`).

The **Native** job is the required check on `main`. It passes when the
builds passed or were skipped, and fails when **changes** or a build failed or
was cancelled (a failed **fingerprint** job doesn't count: the builds then run
anyway), so a broken iPhone, Watch or Android build blocks the merge while
web-only PRs still merge without building.

| Job | What it checks |
| --- | --- |
| **iPhone + Watch (Release, unsigned)** (macOS) | `native:generate --platform ios --clean`, `watch:verify-project`, `watch:test`, then an unsigned Release `xcodebuild` of the phone app and its embedded `PadelasoWatch.app` |
| **Android (Release)** (Linux) | `native:generate --platform android --clean`, then `./gradlew assembleRelease` (arm64 only, unsigned: the template's debug signing is removed first) |
| **changes** (Linux) | On a PR, whether it touches any of the paths above. Pushes, weekly and manual runs always count as touching them. |
| **fingerprint** (PRs and pushes to `main` that touch those paths) | Compares the iOS and Android fingerprints with the base branch, or with `main` before the push. When either changes on a PR, it gets the **needs native build** label and a notice: it ships as a new store build, never as a JavaScript update. The job summary shows both hashes. |

The two Release builds run only when the fingerprint changed (or the
fingerprint job failed). A JavaScript-only PR or push skips them: the **Check**
workflow's `expo export` already bundles its JavaScript for iOS and Android.
A PR that did change it builds each platform once per fingerprint: later
pushes with the same native code skip that build.
On `main`, a change to `mise.toml` or the workflow also builds both. Weekly and
manual runs always do.

All jobs use the `production` environment and no credentials. Signing,
upload keys and store uploads stay in EAS (MAR-170, MAR-171).

To reproduce a failure locally, run the same commands from `apps/mobile`
with `EXPO_PUBLIC_APP_ENV=production`:

```bash
pnpm run native:generate --platform ios --clean
pnpm run watch:verify-project && pnpm run watch:test
xcodebuild build -workspace ios/Padelaso.xcworkspace -scheme Padelaso \
  -configuration Release -destination generic/platform=iOS \
  -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO
```

## Crash and error reports

Release builds send crashes, unhandled errors and failures to register the phone
for notifications (MAR-831) to Sentry: organization
`marciobarrios` (EU region), project `padelaso-mobile` (MAR-169). One project
and one DSN serve every environment; the `environment` field tells them apart.
Debug builds never report, and neither does a build made without
`EXPO_PUBLIC_SENTRY_DSN`. The Watch app doesn't report.

**What a report has.** The type of error, its stack trace, the platform, the
environment, `release` (`<app ID>@<version>+<build number>`), `dist` (the
build number), the `runtime_version` tag (the native fingerprint, taken when
the native project is generated), and the phone's model, system and memory. An
error the app caught and reported can add its code in the `error_code` tag.

**What it never has.** The app strips a report on the phone, before sending
it: the error's message (only the JavaScript engine's own messages stay,
without the names in them), function names from JavaScript (source maps give
them back), processor registers, breadcrumbs, the user, links, extra data and the
phone's name. It also sends an empty location, because Sentry otherwise looks up
the city from the connection's IP and stores it. Session recordings,
screenshots, traces and usage sessions are off. Native crashes never pass
through JavaScript, so three files do this and must stay alike:

- `src/diagnostics/redact.ts` for JavaScript errors
- `plugins/crash-reports/CrashReports.swift` for iPhone crashes
- `plugins/crash-reports/CrashReports.kt` for Android crashes

**Setup, once, before the first build with a DSN.** In Sentry →
`padelaso-mobile` → Settings → Security & Privacy, turn on **Prevent Storing of
IP Addresses** and add the advanced data scrubbing rule `[Remove] [Anything]
from [$user.geo.**]`. The app already leaves both out; this covers a build that
doesn't.

**Setup, once per place that builds** (the EAS environment, or the shell for a
local Release build). Set both before `native:generate`, since the native
project keeps them:

1. `EXPO_PUBLIC_SENTRY_DSN`: Sentry → `padelaso-mobile` → Settings → Client
   Keys (DSN). It's public and ships in the app.
2. `SENTRY_AUTH_TOKEN`: Sentry → Settings → Organization Tokens → create one.
   It's a secret: it only uploads the source maps, iPhone dSYMs and Android R8
   mapping that make stack traces readable. Without it the build works, but
   uploads nothing.

**Check a build.** Add a line that throws to a screen of a local `test`
Release build, open that screen, and open the app again: a report can wait for
the next launch. In Sentry, the issue should show `environment: test`, the tag
`runtime_version`, a readable stack trace, and `[Filtered]` for the message.
Don't commit the line.

Before the store release, declare **Crash data** (not linked to the person,
not for tracking) in App Store Connect's privacy section and in the Play
Console's data safety form.

## Notifications

The app asks Expo's push service for the phone's token and stores it in the
account (MAR-818). A build without `EAS_PROJECT_ID` can't get one, so it never
asks for permission and settings show only the switches. When the phone can't
be registered or unregistered, the app reports it to Sentry with the
`error_code` tag, except when it's offline: it tries again on the next return.

**Setup, once** (owner):

1. **iPhone.** With the paid Apple team, run `pnpm dlx eas-cli@27.11.0 credentials`
   and add an Apple push key to the Expo project. The app ID needs the Push
   Notifications capability; automatic signing adds it.
2. **Android.** Create a Firebase project with one Android app per package name,
   download its `google-services.json`, and set `GOOGLE_SERVICES_JSON` to the
   file's path when building (an EAS file variable works). Upload the project's
   FCM V1 service account key with the same `credentials` command.
3. **Sender.** Save the web app's address in the production database, as the
   root README's notifications section explains.

**Check a build** on a real iPhone and a real Android phone: turn notifications
on from Inicio, have someone else record a match you played, and open the
notification with the app closed. Then sign out and repeat: nothing arrives.

Before the store release, also declare **Device ID** (linked to the person, for
app functionality, not for tracking) in both stores' privacy forms.

## Store listings

The App Store and Google Play text lives here, so it's reviewed like code
(MAR-327). Each store shows the listing in the browser's or phone's language
and falls back to the app's primary language. Set that to Spanish (Spain) when
creating the app in App Store Connect (primary language) and the Play Console
(default language); neither push below sets it.

| Store | Languages | Files |
| --- | --- | --- |
| App Store | `es-ES`, `en-US`, `en-GB`, `ca` | `store.config.json` ([EAS Metadata](https://docs.expo.dev/eas/metadata/)): title, subtitle, promotional text, description, keywords and the padelaso.com links per language |
| Google Play | `es-ES`, `en-US`, `en-GB`, `ca` | `fastlane/metadata/android/<locale>/`: `title.txt`, `short_description.txt`, `full_description.txt` ([fastlane supply](https://docs.fastlane.tools/actions/supply/) layout) |

`pnpm --filter @padelaso/mobile test` checks the store limits: title and
subtitle 30 characters, keywords 100 (joined with commas), promotional text 170,
Play short description 80, descriptions 4000. Write in the tone of
`apps/marketing/messages/` and the terms in `packages/i18n/GLOSSARY.md` (MAR-325), and only
describe what the store build can do. The Play text never mentions Apple
(no Apple Watch or Sign in with Apple on Android). `en-GB` repeats `en-US`;
change both.

Neither store gets this text automatically. Pushing it is a manual release
step, run from `apps/mobile` by someone signed in to the store accounts:

1. **App Store.** The app must exist in App Store Connect (MAR-170). EAS
   Metadata reads the bundle ID from the app config, so always set the
   production environment, and it needs the Expo project ID, which the app
   config only reads from `EAS_PROJECT_ID`.

   ```bash
   # Bring down what App Store Connect has now (it can overwrite edits made there).
   export EXPO_PUBLIC_APP_ENV=production EAS_PROJECT_ID="<Expo project UUID>"
   pnpm dlx eas-cli@27.11.0 metadata:pull
   git diff store.config.json   # keep the reviewed text, merge anything new from ASC
   pnpm dlx eas-cli@27.11.0 metadata:push
   ```

   `metadata:pull` rewrites `store.config.json` with every field App Store
   Connect holds. Commit only the changes you mean to keep. "What's new"
   (`releaseNotes`) changes every version, so add it per release; App Store
   Connect doesn't accept it for the first version.
2. **Google Play.** The app must exist in the Play Console with at least one
   uploaded build (MAR-171). Use a Play service account key with access to the
   app; never commit it. Supply reads a release from `--track` (default
   `production`), so name the track that holds the uploaded build, and add
   `--version_code <n>` if that track has more than one release. Install
   fastlane (`brew install fastlane`), check, then upload only the text:

   ```bash
   fastlane supply --package_name com.padelaso.mobile \
     --json_key "$PLAY_SERVICE_ACCOUNT_JSON" --track internal \
     --metadata_path fastlane/metadata/android \
     --skip_upload_apk true --skip_upload_aab true \
     --skip_upload_changelogs true --skip_upload_images true \
     --skip_upload_screenshots true --validate_only true
   # Same command without --validate_only to publish the text.
   ```

Screenshots aren't in the repo yet. Take them from the production app in each
language on an iPhone simulator and an Android emulator, and upload them in
App Store Connect and the Play Console.

Once the iOS app is published, copy its numeric Apple ID from App Store
Connect (App Information) into `NEXT_PUBLIC_APPLE_APP_ID` on the `padelaso`
and `padelaso-marketing` Vercel projects and redeploy. That turns on Apple's
Smart App Banner and the App Store download links on the websites.

### iOS system prompts

Permission prompts and other text iOS shows from `Info.plist` come from
`locales/<language>.json` (one file per `@padelaso/i18n` locale, `ios` keys
only). Expo writes them to `<language>.lproj/InfoPlist.strings` at
`native:generate`. Text there is not expanded, so write the app name instead of
`$(PRODUCT_NAME)`. When a plugin adds a new `…UsageDescription`, the test
fails until both files have it. These files change the native fingerprint:
they ship in a new build, unlike the store listing files above.

## Credentials and settings by name

None of these belong in the repository or in `EXPO_PUBLIC_` variables.
`app.config.ts` rejects unknown public variables and any Supabase key that is
not a publishable key.

| Name | What it is | Where it lives |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | Environment above | Profile `env` in `eas.json`, or the shell |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public backend settings, shipped in the app | `apps/mobile/.env.local`, or the EAS environment |
| `EXPO_PUBLIC_SENTRY_DSN` | Where crash reports go. Public, shipped in the app | EAS environment, or the shell for a local Release build |
| `SENTRY_AUTH_TOKEN` | Sentry organization token that uploads source maps, dSYMs and the R8 mapping | EAS environment (secret) or a password manager; never the repository |
| `APP_BUILD_NUMBER` | Build number above | Shell or EAS environment, per build |
| `APPLE_TEAM_ID` | Apple Developer team ID (not a secret) | Shell, `.env.local` or EAS environment |
| `EAS_PROJECT_ID` | Expo project UUID, for EAS builds and `eas metadata` | Shell or EAS environment |
| `GOOGLE_SERVICES_JSON` | Path to Firebase's `google-services.json`, for Android notifications | EAS file variable, or the shell; not in the repository |
| Apple distribution certificate and provisioning profiles | iPhone and Watch signing | Xcode automatic signing or EAS credentials (MAR-170) |
| Android upload keystore | Google Play upload signing | EAS credentials or a password manager (MAR-171) |
| `PLAY_SERVICE_ACCOUNT_JSON` | Path to a Google Play service account key, only to push the Play listing | A password manager; never the repository |

## Upgrading versions

1. Raise `version` in `apps/mobile/package.json` for a new user-facing release.
2. Set `APP_BUILD_NUMBER` higher than the last uploaded build for that app ID.
3. Regenerate the native project (`native:generate --clean`), run
   `watch:verify-project`, then build with the profile you need.

## Recovery

- **"Bundle version already used" or "versionCode already used"**: raise
  `APP_BUILD_NUMBER` and rebuild. Never reuse a number.
- **Phone and Watch versions differ**: regenerate the native project, then run
  `watch:verify-project`. Don't edit the generated `ios/` project by hand.
- **App config error at build time**: the message names the setting
  (`EXPO_PUBLIC_APP_ENV`, `APP_BUILD_NUMBER`, a non-publishable key or an
  unknown public variable). Fix the variable; values are never printed.
