import * as Sentry from "@sentry/nextjs";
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

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
