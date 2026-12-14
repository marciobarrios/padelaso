import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { scrubEnvelope, sentryOptions } from "@/lib/sentry-options";

const scrubbingTransport: typeof Sentry.makeFetchTransport = (options) => {
  const transport = Sentry.makeFetchTransport(options);
  return { ...transport, send: (envelope) => transport.send(scrubEnvelope(envelope)) };
};

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    ...sentryOptions,
    integrations: [
      ...sentryOptions.integrations,
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true,
        // Recordings skip every SDK hook and reach the transport as one
        // blob, so they must stay plain text for scrubEnvelope to clean.
        useCompression: false,
      }),
    ],
    transport: scrubbingTransport,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
  });
}

// Leave a missing token unset and the client uninitialized rather than passing an empty key.
const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();

if (posthogToken) {
  posthog.init(posthogToken, {
    api_host: "/ingest",
    ui_host: process.env.NEXT_PUBLIC_POSTHOG_HOST?.includes("eu.")
      ? "https://eu.posthog.com"
      : "https://us.posthog.com",
    defaults: "2026-08-30",
    capture_exceptions: true,
    // Same-origin API routes get X-POSTHOG-DISTINCT-ID / X-POSTHOG-SESSION-ID so server-side captures join the browser person.
    tracing_headers: typeof window !== "undefined" ? [window.location.hostname] : [],
    debug: process.env.NODE_ENV === "development",
  });
} else if (process.env.NODE_ENV === "development") {
  console.error(
    "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
