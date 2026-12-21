# Padelaso mobile

Native iOS/Android foundation for MAR-43. Expo Router screens consume
`@padelaso/domain` directly: sample match teams, set wins and event labels.
No Next.js components, server routes or web environment files are imported.
Without backend settings the app shows offline sample data. With a configured
backend, MAR-47 adds Google system-browser sign-in, native Apple sign-in on iOS,
secure persistent sessions, explicit provider linking, and protected routes.
The account screen reads existing groups/player associations. Match/invite
links are checked against the backend before showing data or accepting an invite.
See [AUTH.md](AUTH.md) for setup, recovery behavior and validation status.

The MAR-44 feasibility prototype adds an Apple Watch companion and a native
test setup form in **Ajustes**. See [WATCH-SPIKE.md](WATCH-SPIKE.md) for
first-time Apple account/device setup, signing and TestFlight instructions.
The locally signed build passed the locked-iPhone scoring/event experiment.
See [WATCH-VALIDATION.md](WATCH-VALIDATION.md) for captured evidence and the
remaining TestFlight (MAR-55) and resilience/accessibility checks (MAR-56).
MAR-44's revised local feasibility scope is complete.

Build profiles, app IDs, versions, build numbers and the native runtime
policy for beta and store builds are in [RELEASE.md](RELEASE.md).

## Pinned toolchain

- Expo SDK **58.0.23**, React Native **0.88.1**, React **19.3.0**
- Expo Router **58.0.30**, TypeScript **6.0.3**
- Node **26.13.1**, pnpm **12.23.0** (pinned in the root `mise.toml`)
- Optional EAS CLI **27.11.0**, invoked with `pnpm dlx eas-cli@27.11.0`

Expo selects mobile React/native versions independently of the web apps.
Use `expo install` when adding native dependencies; pin the resulting versions,
commit the root lockfile and run the dependency check below. Metro uses
`expo/metro-config` with automatic pnpm monorepo support; keep pnpm's isolated
linker. Do not add global React overrides to align mobile with Next.js.

## Clean checkout

Run from the repository root:

```bash
pnpm install --frozen-lockfile
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm --filter @padelaso/mobile run doctor
pnpm --filter @padelaso/mobile typecheck
pnpm --filter @padelaso/mobile test
```

Blank backend fields are intentional: the sample requires no accounts or
network access. The guide below compiles an app containing `expo-dev-client`;
Expo Go is not the development workflow.

## iOS toolchain and development build

Use macOS with Xcode **26.4+**, its command-line tools, and a compatible iOS
Simulator runtime installed through **Xcode → Settings → Components**.
Select Xcode in **Settings → Locations → Command Line Tools**, accept its
license and finish first-launch component installation. Install CocoaPods
(e.g. `brew install cocoapods`) and verify `pod --version`. The phone/simulator
must run iOS **16.4+**.

```bash
# Compile a Debug development client and install on a selected simulator.
pnpm mobile:ios --device
# In later sessions, start Metro for the already installed client.
pnpm dev:mobile
```

Select an installed iOS simulator in the device picker. The first build
creates the native project and installs Pods. `mobile:ios` and
`mobile:android` regenerate `ios/` or `android/` (a clean prebuild) whenever
the native fingerprint changed since the last one: app config, `.env.local`
values it reads, icons, plugins, the Watch target or native dependencies.
JS-only changes skip it. Open the installed **Padelaso
Dev** client and connect to Metro. To build a physical iPhone, connect and
trust it over USB, enable Developer Mode in iOS Settings, add your Apple
account in Xcode, then use the same `--device` picker and select the phone.
Expo/Xcode prompts for the signing team. Personal-team signing can be used
for local development; distribution uses an appropriate paid Apple team.
Allow local network access and keep phone and Mac on the same reachable LAN.
When LAN access is blocked, run
`pnpm --filter @padelaso/mobile dev --tunnel` (Expo may request its tunnel helper).

The phone often keeps **Searching for development servers…** without listing
the Mac. Tap **Enter URL manually** and type the address Metro prints (for
example `http://192.168.1.10:8081`), or scan Metro's QR code with the Camera.
The QR code opens the app of the same environment: each environment registers
only its own scheme and bundle ID, because `app.config.ts` turns off
`expo-dev-client`'s generated `exp+padelaso` scheme, which every environment
would share. A build made before that change still registers it; rebuild it.

Pass Expo flags to the package script, not to `pnpm dev:mobile` (Turbo rejects
them). For example, to restart Metro with an empty cache after changing
`.env.local`: `pnpm --filter @padelaso/mobile dev --clear`.

### If Expo fails after installing the iOS app

If the log reaches **Installing/Opening Padelaso Dev** and then fails with an
`osascript` / `System Events` error, the failure is in Expo's macOS simulator
activation helper. The app may already be installed successfully. Start Metro
separately from the repository root:

```bash
pnpm --filter @padelaso/mobile dev --localhost --port 8081
```

Keep that terminal running. Open **Padelaso Dev** directly in the already
running iOS Simulator or T3 Device panel. If its development launcher appears,
connect to `http://127.0.0.1:8081` (enter the URL manually if it is not listed).
This uses the installed client without rebuilding. Pressing `I` in Expo calls
the same simulator activation helper, so use the app icon for this workaround.
The localhost address is for a simulator on this Mac; physical phones need a
reachable LAN address or tunnel.

## Android toolchain and development build

Install Android Studio, **JDK 17**, Android SDK Platform **37**, SDK Build-Tools,
Platform-Tools, Command-line Tools and Android Emulator. Accept SDK licenses.
SDK 58 compiles against API 37 and targets API 36. Create a virtual device in
Android Studio's **Device Manager** with an image matching the host CPU
(arm64 on Apple Silicon); Android 7/API 24 is the minimum supported OS.

On macOS, add the following to your shell configuration using your actual SDK
and JDK install locations:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools"
java -version
adb version
```

Start the emulator from Device Manager, then run from the repository root:

```bash
pnpm mobile:android
pnpm dev:mobile
```

For a physical Android phone, enable Developer Options and USB debugging,
connect via USB, accept the debugging authorization and run
`pnpm mobile:android --device`. Select the phone. Use the development client
launcher to connect to Metro; over USB, `adb reverse tcp:8081 tcp:8081` can
forward Metro. A hosted HTTPS backend avoids emulator/phone localhost
addressing differences.

## Development/test settings

Only these public names are supported in `apps/mobile/.env.local`:

| Name | Values |
| --- | --- |
| `EXPO_PUBLIC_APP_ENV` | `development` (default) or `test` |
| `EXPO_PUBLIC_SUPABASE_URL` | HTTPS origin of the selected backend, or blank. Debug development builds also accept `http://` to a local stack (localhost or a private LAN address) |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Corresponding `sb_publishable_…` client key, or blank |
| `EXPO_PUBLIC_WEB_URL` | Optional. The web app (`apps/app`) on the same backend, for server routes such as deleting the account. HTTPS, or `http://` to a local `next dev` in debug development builds. Without it, development and test builds hide **Eliminar cuenta**. Production always uses `https://app.padelaso.com` |
| `EXPO_PUBLIC_SENTRY_DSN` | Optional. Where Release builds send crash and error reports; see `RELEASE.md`. Leave blank for local work |

The app reads only `apps/mobile/.env.local`, never the root or web env files.
Set both backend fields or neither. The web app's `NEXT_PUBLIC_SUPABASE_URL`
and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (when it is an `sb_publishable_…` key) are
the same public values for the same project; copy only those two. A value set
in the shell that starts Metro wins over the same name in `.env.local`, and
Metro prints the backend host it bundles (`Padelaso mobile: Supabase backend …`).
Values are inlined when Metro bundles, so restart Metro with `--clear` after
editing `.env.local`; no native rebuild is needed, except for
`EXPO_PUBLIC_SENTRY_DSN` (`mobile:ios` and `mobile:android` regenerate the project
when it changes). To sign in against the local
Supabase stack, seed its test accounts with `pnpm --filter @padelaso/mobile seed:local`
and use the **Development sign-in** form that debug builds show for a local
URL (see "Signing in on the iOS Simulator" in `AUTOPILOT.md`). Use a separate test project for shared
QA; prefer a development project for developer work. For MAR-47 the user explicitly
selected the existing Padelaso project to preserve and test existing identities.
Settings checks URL/key
shape and shows a generic Spanish error for incomplete/invalid configuration.
It does not verify backend connectivity. Configuration never displays keys or
raw exceptions. Client keys are public by design; server authorization/RLS
still controls access. This foundation intentionally accepts publishable keys
rather than legacy JWT keys. Do not copy `apps/app/.env.local`: server secrets,
service-role keys and privileged API/Shortcuts tokens must stay on the server.
Never prefix a secret with `EXPO_PUBLIC_`, put it in app config `extra`, or
include it in mobile source. Build config rejects unknown public variable
names and non-publishable keys before bundling.

Test builds have a different app name, bundle/package identifier and URL scheme
(`com.padelaso.mobile.test`, `padelaso-test`) from development builds
(`com.padelaso.mobile.dev`, `padelaso-dev`), so both can coexist. To switch a
local native build, change `EXPO_PUBLIC_APP_ENV`, regenerate the native project
and rebuild; stop/restart Metro with the same environment. Environment labels
do not prove which backend you selected: verify the URL belongs to the intended
project before setting it. Do not use `NODE_ENV` to select a backend.

## Optional cloud development builds

Local compilation needs no Expo account. For EAS, run the commands from
`apps/mobile`; the first setup links an Expo project and stores its real ID in
app config. This repository does not invent a project ID or signing credentials.

```bash
pnpm dlx eas-cli@27.11.0 login
pnpm dlx eas-cli@27.11.0 init
pnpm dlx eas-cli@27.11.0 build --profile development-simulator --platform ios
pnpm dlx eas-cli@27.11.0 build --profile development --platform android
# Signed iPhone development client (registered devices and Apple team required):
pnpm dlx eas-cli@27.11.0 device:create
pnpm dlx eas-cli@27.11.0 build --profile development --platform ios
```

`test` and `test-simulator` use EAS's `preview` environment and select the test
app identifiers. Set the matching public URL/key in the EAS `development` or
`preview` environment before building. Local env files are excluded from EAS
uploads; no privileged credentials belong in either public environment. Every
profile includes the development client. After installing the downloaded build,
start Metro with `pnpm dev:mobile`. Store/release automation is MAR-55 scope.

## Native source ownership

`ios/` and `android/` are ignored, disposable generated projects. Always keep
hand-written sources outside them:

- `modules/`: app-owned Expo modules, Swift/Kotlin and module configuration
- `plugins/`: Expo config plugins and templates for generated-project changes
- `targets/`: Watch target, Swift source and shared native probe code (MAR-44)

Create a module with `pnpm dlx create-expo-module@latest --local` from this app
directory; commit its complete source/configuration. Expo autolinks local
modules under `./modules`. Native changes require a new development client.

```bash
# From repository root. --no-install validates generation without native tools.
pnpm --filter @padelaso/mobile native:generate --no-install
# Regenerates first when native config or dependencies changed:
pnpm mobile:ios --device
pnpm mobile:android --device
```

Never make the only copy of a Swift file or Watch target inside `ios/`.
If MAR-44 chooses to maintain Xcode projects instead, it must change this
ownership/ignore policy before manual project changes are made.

## Languages

The app reads the shared catalog in `@padelaso/i18n` with use-intl
(`src/i18n/provider.tsx`). Native copy lives under the catalog's `native`
namespace; season, Elo and award text still comes from `@padelaso/domain`.
Never write user-facing text in `src/`; add a Spanish message to
`packages/i18n/messages/es.json` and read it with `useTranslations`.

The language is, in order: the language saved in the account, the language
chosen for Padelaso in the phone's settings, the phone's language when Padelaso
supports it, then Spanish. English falls back to Spanish message by message.
The app reads the phone and the account again each time it returns to the
foreground.

`expo-localization` lists Spanish and English as per-app languages
(`supportedLocales` in `app.config.ts`), so they need a new native build:
iOS Settings → Padelaso Dev → Language, Android 13+ Settings → Apps →
Padelaso Dev → Language.

## Checks and smoke test

Root `lint`, `typecheck`, `test`, `build` and `check` discover this workspace.
Local `.env*` files and supported public process variables participate in the
mobile bundle cache hash, so backend/environment changes invalidate the cache.
Mobile `build` exports **both native JS bundles and assets** into `dist/`; it
requires no signing or native SDK. It does not compile an IPA/APK. Use
`mobile:ios`/`mobile:android` or EAS for native compilation. Web development
still defaults to the product; `dev:all` also starts Metro.

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @padelaso/mobile run doctor
pnpm --filter @padelaso/mobile exec expo config --type public
# Optional deeper native dependency/project checks:
pnpm --filter @padelaso/mobile exec pnpm dlx expo-doctor@1.21.6
```

With blank backend settings, on a physical iPhone and Android emulator/device, verify:

1. Launch the installed development client and open Metro's project.
2. Home shows the sample teams and domain-derived **2 – 1** result.
3. **Ver partido** opens three sets and domain event labels; native Back works.
4. **Configuración** shows the selected environment and sample/backend status.
5. Check large system text, VoiceOver/TalkBack labels, scrolling and safe areas.
6. Open an unknown match (e.g. `padelaso-dev://matches/unknown`) and confirm the
   Spanish fallback and **Volver a partidos** navigation.
7. Reopen/reload the client; verify font loading and readable system-font fallback.

Record actual device/OS/build results. Bundle export and project generation
alone do not satisfy the physical-device smoke-test acceptance criterion.

References: [monorepos](https://docs.expo.dev/guides/monorepos/),
[development builds](https://docs.expo.dev/develop/development-builds/introduction/),
[SDK compatibility](https://docs.expo.dev/versions/latest/),
[local native modules](https://docs.expo.dev/modules/get-started/),
[public environment variables](https://docs.expo.dev/guides/environment-variables/).

Current checks and remaining device gates are recorded in [VALIDATION.md](VALIDATION.md).
