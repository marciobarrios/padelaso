import { describe, expect, it } from "vitest";

import { completeLocales, defaultLocale, isLocale, localeNames, locales, matchLocale } from "../src/locales";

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

describe("localeNames", () => {
  it("writes each language in its own language", () => {
    expect(localeNames).toEqual({ es: "Español", en: "English" });
  });
});

describe("completeLocales", () => {
  const spanish = { common: { yes: "sí", no: "no" }, title: "Título" };

  it("lists a language once it has every Spanish message", () => {
    const english = { common: { yes: "yes", no: "no" }, title: "Title" };
    expect(completeLocales({ es: spanish, en: english })).toEqual(["es", "en"]);
  });

  it("leaves out a language that misses a message or a namespace", () => {
    expect(completeLocales({ es: spanish, en: {} })).toEqual(["es"]);
    expect(completeLocales({ es: spanish, en: { common: { yes: "yes" }, title: "Title" } })).toEqual(["es"]);
    expect(completeLocales({ es: spanish, en: { common: "flat", title: "Title" } })).toEqual(["es"]);
  });
});
