import { describe, expect, it } from "vitest";
import { scrubAnalyticsEvent } from "./analytics";

const CODE = "ABC123";
const TOKEN = "0123456789abcdef0123456789abcdef";

describe("Vercel Web Analytics page views", () => {
  it.each([
    [`https://app.padelaso.com/join/${CODE}?p=${TOKEN}`, "https://app.padelaso.com/join/[Filtered]?p=[Filtered]"],
    [
      `https://app.padelaso.com/login?redirectTo=%2Fjoin%2F${CODE}%3Fp%3D${TOKEN}`,
      "https://app.padelaso.com/login?redirectTo=%2Fjoin%2F[Filtered]%3Fp%3D[Filtered]",
    ],
  ])("leave the invite code and token out of %s", (url, expected) => {
    expect(scrubAnalyticsEvent({ type: "pageview", url })).toEqual({ type: "pageview", url: expected });
  });
});
