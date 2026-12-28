import type { ErrorEvent, Exception } from "@sentry/react-native";

// What a report may hold. Everything else is dropped: names, match data, links
// and tokens have no pattern to search for, so a new field stays out until it
// is listed here. Keep the lists in plugins/crash-reports/ alike.
const contextFields: Record<string, readonly string[]> = {
  app: ["app_identifier", "app_version", "app_build", "in_foreground"],
  device: [
    "arch", "archs", "brand", "family", "manufacturer", "model", "model_id",
    "simulator", "memory_size", "free_memory",
  ],
  os: ["name", "version", "build"],
};
const tagNames = ["runtime_version", "event.origin", "event.environment"];
// Only reportError sets `error_code`, so native crashes don't have it. Codes look like
// ERR_NOTIFICATIONS_SERVER_ERROR, 42501 or -25308; anything else could be private.
const errorCode = /^-?[A-Z0-9_]{1,60}$/;
// No function name: a line of the error's message can be read as a stack frame, and its
// text would land there. The source map gives the name back from the line and column.
const frameFields = ["filename", "lineno", "colno", "in_app"];

// Messages the JavaScript engine writes. `$1` is only ever words from the engine
// itself; the property or variable it names is filtered, since a key can be a name.
const engineMessages: [RegExp, string][] = [
  [/^Cannot (read|set) propert(?:y|ies) .*of (undefined|null)(?: .*)?$/s, "Cannot $1 property [Filtered] of $2"],
  [/^(?:.* )?is not a function(?: .*)?$/s, "[Filtered] is not a function"],
  [/^(undefined|null) is not an object(?: .*)?$/s, "$1 is not an object"],
  [/^Property .* doesn't exist$/s, "Property [Filtered] doesn't exist"],
  [/^Maximum call stack size exceeded.*$/s, "Maximum call stack size exceeded"],
  [/^JSON Parse error.*$/s, "JSON Parse error"],
  [/^Network request failed$/, "Network request failed"],
];

function pick<T extends object>(source: T, fields: readonly string[]): Partial<T> {
  return Object.fromEntries(Object.entries(source).filter(([name]) => fields.includes(name))) as Partial<T>;
}

function redactMessage(value: string | undefined) {
  const known = engineMessages.find(([pattern]) => pattern.test(value ?? ""));
  return known ? value!.replace(...known) : "[Filtered]";
}

function redactException({ type, value, mechanism, stacktrace }: Exception): Exception {
  return {
    // Code can set an error's name to anything, so only the usual form of a class name stays.
    type: type && /^\w*(Error|Exception)$/.test(type) ? type : "Error",
    value: redactMessage(value),
    ...(mechanism && { mechanism: { type: mechanism.type, handled: mechanism.handled } }),
    ...(stacktrace?.frames && {
      stacktrace: { frames: stacktrace.frames.map((frame) => pick(frame, frameFields)) },
    }),
  };
}

function redactTags(tags: NonNullable<ErrorEvent["tags"]>) {
  const code = tags.error_code;
  return {
    ...pick(tags, tagNames),
    ...(typeof code === "string" && errorCode.test(code) && { error_code: code }),
  };
}

/** The event to send for an error: where it happened and on what build and phone, with no text from the app. */
export function redactEvent(event: ErrorEvent): ErrorEvent {
  const contexts: NonNullable<ErrorEvent["contexts"]> = {};
  for (const [name, fields] of Object.entries(contextFields)) {
    const context = event.contexts?.[name];
    if (context) contexts[name] = pick(context, fields);
  }
  return {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    dist: event.dist,
    environment: event.environment,
    sdk: event.sdk,
    debug_meta: event.debug_meta,
    // Sentry looks up the city from the connection's IP unless the event brings its own location.
    user: { geo: {} },
    tags: redactTags(event.tags ?? {}),
    contexts,
    exception: { values: event.exception?.values?.map(redactException) },
  };
}
