import { describe, expect, it } from "vitest";

import { isLocale, matchLocale } from "../src/locales";

describe("locales", () => {
  it("recognises only supported locales", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("ca")).toBe(true);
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
    [["ca-ES", "es"], "ca"],
    [["fr", "ca_AD", "en"], "ca"],
  ] as const)("%j → %s", (preferred, expected) => {
    expect(matchLocale(preferred)).toBe(expected);
  });
});
