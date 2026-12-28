/**
 * Whether registering this phone failed because it couldn't reach the server.
 * Each step says it its own way: Expo's push service has a code, supabase-js
 * leaves the code empty when a request gets no answer, and Google's messaging
 * library on Android only puts it in the message.
 */
export function isOffline(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return (
    code === "ERR_NOTIFICATIONS_NETWORK_ERROR" ||
    code === "" ||
    /\b(SERVICE_NOT_AVAILABLE|TIMEOUT)\b/.test(String(message))
  );
}
