export type AppEnvironment = "development" | "test" | "production";

// Link schemes per environment. app.config.ts registers the same values.
export const appSchemes: Record<AppEnvironment, string> = {
  development: "padelaso-dev",
  test: "padelaso-test",
  production: "padelaso",
};
// The web app a shared link opens when the app isn't installed. Only production
// shares links: development and test data isn't on app.padelaso.com.
export const webOrigins: Record<AppEnvironment, string | null> = {
  development: null,
  test: null,
  production: "https://app.padelaso.com",
};
export type PublicSettings =
  | { status: "sample"; environment: AppEnvironment }
  | {
      status: "configured";
      environment: AppEnvironment;
      url: string;
      publishableKey: string;
      /** A Supabase stack on this computer or its network (`supabase start`). */
      local: boolean;
    }
  | { status: "invalid" };

/** localhost, loopback, or a private LAN address (a phone reaching the Mac). */
function isLocalHost(host: string) {
  if (host === "localhost" || host === "[::1]") return true;
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part)))
    return false;
  const [a, b] = parts.map(Number);
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31)
  );
}

function isAppEnvironment(value: string): value is AppEnvironment {
  return Object.hasOwn(appSchemes, value);
}

export function parsePublicSettings(input: {
  environment?: string;
  url?: string;
  publishableKey?: string;
  /** `__DEV__`: only a debug build may reach a local stack over plain HTTP. */
  debug?: boolean;
}): PublicSettings {
  const environment = input.environment ?? "development";
  if (!isAppEnvironment(environment)) return { status: "invalid" };
  const url = input.url?.trim();
  const publishableKey = input.publishableKey?.trim();
  if (!url && !publishableKey) return { status: "sample", environment };
  if (
    !url ||
    !publishableKey ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
  )
    return { status: "invalid" };
  try {
    const parsed = new URL(url);
    const local = isLocalHost(parsed.hostname);
    // Use HTTPS for device-accessible development/test backends. Only a
    // debug development build may use plain HTTP, and only to a local stack.
    const secure =
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" &&
        local &&
        environment === "development" &&
        input.debug === true);
    if (
      !secure ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      parsed.pathname !== "/"
    )
      return { status: "invalid" };
    return {
      status: "configured",
      environment,
      url: parsed.origin,
      publishableKey,
      local,
    };
  } catch {
    return { status: "invalid" };
  }
}
