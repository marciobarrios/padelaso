import { describe, expect, it } from "vitest";

import { defaultLocale, isLocale, locales, matchLocale } from "../src/locales";

describe("locales", () => {
  it("supports Spanish and English, with Spanish as the default", () => {
    expect(locales).toEqual(["es", "en"]);
    expect(defaultLocale).toBe("es");
  });

  it("recognises only supported locales", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("en-GB")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("matchLocale", () => {
  it.each([
    [["en-GB", "es"], "en"],
    [["fr-FR"], "es"],
    [[], "es"],
    [["fr-FR", "en-US"], "en"],
    [["es-MX", "en"], "es"],
    [["EN_us"], "en"],
    [[" en ", "es"], "en"],
    [["", "*", "x-klingon"], "es"],
  ] as const)("%j → %s", (preferred, expected) => {
    expect(matchLocale(preferred)).toBe(expected);
  });
});
