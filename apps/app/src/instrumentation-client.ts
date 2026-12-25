import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { posthogBrowserPrivacy } from "@/lib/posthog-browser";
import { scrubEnvelope, sentryOptions } from "@/lib/sentry-options";

const scrubbingTransport: typeof Sentry.makeFetchTransport = (options) => {
  const transport = Sentry.makeFetchTransport(options);
  return { ...transport, send: (envelope) => transport.send(scrubEnvelope(envelope)) };
};

async function addReplay() {
  // Without its chunk (offline, blocked, replaced by a deploy), errors still go out.
  const replay = await import("@/lib/sentry-replay").catch(() => null);
  if (!replay) return;
  Sentry.addIntegration(
    replay.replayIntegration({
      maskAllText: true,
      blockAllMedia: true,
      // Recordings skip every SDK hook and reach the transport as one
      // blob, so they must stay plain text for scrubEnvelope to clean.
      useCompression: false,
    }),
  );
}

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    ...sentryOptions,
    transport: scrubbingTransport,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
  });

  // Only errors are recorded, so the recorder waits for the page to load.
  // An error before then is still reported, without a replay.
  if (document.readyState === "complete") void addReplay();
  else window.addEventListener("load", addReplay, { once: true });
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
    ...posthogBrowserPrivacy,
  });
} else if (process.env.NODE_ENV === "development") {
  console.error(
    "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
