import { describe, expect, it } from "vitest";
import { parseAcceptLanguage, resolveLocale } from "./locale";

describe("parseAcceptLanguage", () => {
  it("orders the languages by weight, keeping the header's order on ties", () => {
    expect(parseAcceptLanguage("fr;q=0.5, en-GB, es;q=0.8, en;q=0.8")).toEqual([
      "en-GB",
      "es",
      "en",
      "fr",
    ]);
  });

  it("drops the wildcard, refused languages and malformed weights", () => {
    expect(parseAcceptLanguage("*, de;q=0, en;q=abc, es")).toEqual(["es"]);
  });

  it("reads a missing or empty header as no preference", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
  });
});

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
