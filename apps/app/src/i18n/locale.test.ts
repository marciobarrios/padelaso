import { describe, expect, it } from "vitest";
import { resolveLocale } from "./locale";

describe("resolveLocale", () => {
  const english = "en-GB,en;q=0.9";

  it("uses the account setting first", () => {
    expect(resolveLocale({ account: "es", cookie: "en", acceptLanguage: english })).toBe("es");
    expect(resolveLocale({ account: "en", cookie: "es", acceptLanguage: "es" })).toBe("en");
  });

  it("follows the browser when the account is on Automático, ignoring a stale cookie", () => {
    expect(resolveLocale({ account: null, cookie: "es", acceptLanguage: english })).toBe("en");
    expect(resolveLocale({ account: null, acceptLanguage: "fr" })).toBe("es");
  });

  it("uses the cookie, then the browser, for signed-out visitors", () => {
    expect(resolveLocale({ account: undefined, cookie: "es", acceptLanguage: english })).toBe("es");
    expect(resolveLocale({ account: undefined, acceptLanguage: english })).toBe("en");
  });

  it("ignores a cookie with an unsupported language", () => {
    expect(resolveLocale({ cookie: "fr", acceptLanguage: english })).toBe("en");
    expect(resolveLocale({ cookie: "", acceptLanguage: null })).toBe("es");
  });

  it("falls back to Spanish when nothing matches", () => {
    expect(resolveLocale({ acceptLanguage: "de-DE,fr;q=0.8" })).toBe("es");
    expect(resolveLocale({})).toBe("es");
  });
});
