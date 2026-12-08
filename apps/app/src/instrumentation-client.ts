import * as Sentry from "@sentry/nextjs";
import { scrubEnvelopeText, sentryOptions } from "@/lib/sentry-options";

const scrubbingTransport: typeof Sentry.makeFetchTransport = (options) => {
  const transport = Sentry.makeFetchTransport(options);
  return { ...transport, send: (envelope) => transport.send(scrubEnvelopeText(envelope)) };
};

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    ...sentryOptions,
    integrations: [
      ...sentryOptions.integrations,
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true,
        // Recordings skip event processors and reach the transport as one
        // blob, so they must stay plain text for scrubEnvelopeText to clean.
        useCompression: false,
      }),
    ],
    transport: scrubbingTransport,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
