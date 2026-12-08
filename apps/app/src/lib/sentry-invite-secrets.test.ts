import { afterEach, describe, expect, it } from "vitest";
import * as Sentry from "@sentry/nextjs";
import { scrubInviteSecrets, sentryOptions } from "./sentry-options";

const CODE = "ABC123";
const TOKEN = "0123456789abcdef0123456789abcdef";

afterEach(() => Sentry.close());

describe("scrubInviteSecrets", () => {
  it.each([
    ["invite path", `https://app.padelaso.com/join/${CODE}`, "https://app.padelaso.com/join/[Filtered]"],
    ["personal invite", `/join/${CODE}?p=${TOKEN}`, "/join/[Filtered]?p=[Filtered]"],
    ["p after another param", `/join/${CODE}?utm=x&p=${TOKEN}#top`, "/join/[Filtered]?utm=x&p=[Filtered]#top"],
    ["query string alone", `p=${TOKEN}`, "p=[Filtered]"],
    [
      "inside a next parameter",
      `/auth/callback?next=%2Fjoin%2F${CODE}%3Fp%3D${TOKEN}`,
      "/auth/callback?next=%2Fjoin%2F[Filtered]%3Fp%3D[Filtered]",
    ],
    [
      "next encoded twice (OAuth redirect_to)",
      `https://x.supabase.co/auth/v1/authorize?redirect_to=https%3A%2F%2Fapp%2Fauth%2Fcallback%3Fnext%3D%252Fjoin%252F${CODE}%253Fp%253D${TOKEN}`,
      "https://x.supabase.co/auth/v1/authorize?redirect_to=https%3A%2F%2Fapp%2Fauth%2Fcallback%3Fnext%3D%252Fjoin%252F[Filtered]%253Fp%253D[Filtered]",
    ],
    ["lowercase escapes", `next=%2fjoin%2f${CODE}%3fp%3d${TOKEN}`, "next=%2fjoin%2f[Filtered]%3fp%3d[Filtered]"],
    ["route pattern stays", "app/join/[code]/page.tsx", "app/join/[code]/page.tsx"],
    ["other params stay", "/matches?page=2&p2=x", "/matches?page=2&p2=x"],
  ])("%s", (_, input, expected) => {
    expect(scrubInviteSecrets(input)).toBe(expected);
  });
});

describe("Sentry events from an invite link", () => {
  it("reach Sentry without the invite code or token in any field", async () => {
    const envelopes: unknown[] = [];
    Sentry.init({
      ...sentryOptions,
      dsn: "https://public@example.test/1",
      defaultIntegrations: false,
      transport: () => ({
        send: async (envelope: unknown) => { envelopes.push(envelope); return { statusCode: 200 }; },
        flush: async () => true,
      }),
    });
    const url = `https://app.padelaso.com/join/${CODE}?p=${TOKEN}`;
    Sentry.withScope((scope) => {
      scope.setSDKProcessingMetadata({ normalizedRequest: { url, query_string: `p=${TOKEN}` } });
      scope.addBreadcrumb({ category: "navigation", data: { from: url, to: `/login?redirectTo=%2Fjoin%2F${CODE}%3Fp%3D${TOKEN}` } });
      Sentry.captureException(new Error(`Join failed for ${url}`));
    });
    await Sentry.flush(2000);

    expect(envelopes).toHaveLength(1);
    const serialized = JSON.stringify(envelopes);
    expect(serialized).toContain("/join/[Filtered]");
    expect(serialized).not.toContain(CODE);
    expect(serialized).not.toContain(TOKEN);
  });
});
