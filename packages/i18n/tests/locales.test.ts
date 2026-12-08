import { describe, expect, it } from "vitest";

import {
  completeLocales,
  defaultLocale,
  isCatalogLocale,
  isLocale,
  localeNames,
  locales,
  matchLocale,
} from "../src/locales";

describe("locales", () => {
  it("recognises only supported locales", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("ca")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale("en-GB")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("isCatalogLocale", () => {
  it("accepts the languages the apps offer and any still being translated", () => {
    expect(isCatalogLocale("ca")).toBe(true);
    expect(isCatalogLocale("en")).toBe(true);
    expect(isCatalogLocale("fr")).toBe(true);
    expect(isCatalogLocale("nl")).toBe(false);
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

describe("localeNames", () => {
  it("writes each language in its own language", () => {
    expect(localeNames).toEqual({ es: "Español", en: "English", ca: "Català" });
  });
});

describe("completeLocales", () => {
  const spanish = { common: { yes: "sí", no: "no" }, title: "Título" };

  it("lists a language once it has every Spanish message", () => {
    const english = { common: { yes: "yes", no: "no" }, title: "Title" };
    expect(completeLocales({ es: spanish, en: english, ca: {} })).toEqual(["es", "en"]);
  });

  it("leaves out a language that misses a message or a namespace", () => {
    expect(completeLocales({ es: spanish, en: {}, ca: {} })).toEqual(["es"]);
    expect(completeLocales({ es: spanish, en: { common: { yes: "yes" }, title: "Title" }, ca: {} })).toEqual(["es"]);
    expect(completeLocales({ es: spanish, en: { common: "flat", title: "Title" }, ca: {} })).toEqual(["es"]);
  });
});
