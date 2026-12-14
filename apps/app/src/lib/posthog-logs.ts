import { SeverityNumber, type AnyValueMap } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { after } from "next/server";

/**
 * PostHog log export (OTLP). Server-only: import from route handlers and
 * server actions, never from client components.
 *
 * Only lines emitted through `logToPostHog` leave the app. The app's existing
 * logging (console, Sentry) is not routed here. To export more, call
 * `logToPostHog` from the place that logs.
 */

const LOGGER_NAME = "padelaso-posthog-logs";

let provider: LoggerProvider | null | undefined;
let warned = false;

function getProvider(): LoggerProvider | null {
  if (provider !== undefined) return provider;

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  if (!token || !host) {
    if (process.env.NODE_ENV !== "production" && !warned) {
      warned = true;
      const missing = !token
        ? "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN"
        : "NEXT_PUBLIC_POSTHOG_HOST";
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`,
      );
    }
    provider = null;
    return provider;
  }

  // The provider is built here, so the logger comes from it, not from the
  // global `logs` API.
  provider = new LoggerProvider({
    resource: resourceFromAttributes({ "service.name": "padelaso-app" }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host.replace(/\/+$/, "")}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }),
      }),
    ],
  });
  return provider;
}

/**
 * Emits one log line to PostHog and returns immediately. Delivery happens
 * after the response (`after()`), and any failure is swallowed so logging
 * never affects the caller.
 */
export function logToPostHog(
  body: string,
  attributes: AnyValueMap = {},
  severity: "info" | "warn" | "error" = "info",
): void {
  try {
    const loggerProvider = getProvider();
    if (!loggerProvider) return;

    loggerProvider.getLogger(LOGGER_NAME).emit({
      body,
      severityText: severity.toUpperCase(),
      severityNumber:
        severity === "error"
          ? SeverityNumber.ERROR
          : severity === "warn"
            ? SeverityNumber.WARN
            : SeverityNumber.INFO,
      attributes,
    });

    const flush = () => loggerProvider.forceFlush().catch(() => {});
    try {
      after(flush);
    } catch {
      // Outside a request scope (e.g. tests): the batch processor sends it.
    }
  } catch {
    // Logging must never fail the app's own work.
  }
}
