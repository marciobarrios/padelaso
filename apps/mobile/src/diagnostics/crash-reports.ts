import * as Sentry from "@sentry/react-native";
import { redactEvent } from "./redact";

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

// The integrations that find an error or say where it happened. The other
// defaults record what the person did, which reports leave out.
const integrations = [
  "Dedupe",
  "DebugMeta",
  "DeviceContext",
  "EventOrigin",
  "NativeLinkedErrors",
  "ReactNativeErrorHandlers",
  "Release",
  "RewriteFrames",
  "SdkInfo",
];

// Debug builds don't report. Native code has already started the native SDK
// (plugins/with-crash-reports.js); this one covers JavaScript errors.
if (dsn && !__DEV__) {
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? "development",
    autoInitializeNativeSdk: false,
    enableNativeNagger: false,
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    integrations: (defaults) => defaults.filter(({ name }) => integrations.includes(name)),
    beforeSend: redactEvent,
  });
}

/** Reports an error the app caught and recovered from, with its code if it helps. Does nothing without a DSN. */
export function reportError(error: unknown, code?: string) {
  Sentry.captureException(error, { tags: { error_code: code } });
}
