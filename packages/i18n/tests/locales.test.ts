import { describe, expect, it } from "vitest";

import {
  completeLocales,
  defaultLocale,
  isCatalogLocale,
  isLocale,
  localeNames,
  locales,
  matchLocale,
  parseAcceptLanguage,
  withSpanishFallback,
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

describe("parseAcceptLanguage", () => {
  it("orders the languages by weight, keeping the header's order on ties", () => {
    expect(parseAcceptLanguage("fr;q=0.5, en-GB, es;q=0.8, en;q=0.8")).toEqual(["en-GB", "es", "en", "fr"]);
  });

  it("drops the wildcard, refused languages and malformed weights", () => {
    expect(parseAcceptLanguage("*, de;q=0, en;q=abc, es")).toEqual(["es"]);
  });

  it("reads a missing or empty header as no preference", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage("")).toEqual([]);
  });
});

describe("withSpanishFallback", () => {
  it("keeps every Spanish message the translation lacks, at any depth", () => {
    const spanish = { common: { cancel: "Cancelar", close: "Cerrar" }, auth: { title: "Entrar" } };
    const translation = { common: { cancel: "Cancel" } };

    expect(withSpanishFallback(spanish, translation)).toEqual({
      common: { cancel: "Cancel", close: "Cerrar" },
      auth: { title: "Entrar" },
    });
  });

  it("ignores translated entries whose shape doesn't match Spanish", () => {
    const spanish = { common: { cancel: "Cancelar" }, title: "Padelaso" };
    const translation = { common: "oops", title: { nested: "x" }, extra: "not in Spanish" };

    expect(withSpanishFallback(spanish, translation)).toEqual(spanish);
  });

  it("doesn't change either catalog", () => {
    const spanish = { common: { cancel: "Cancelar" } };
    const translation = { common: { cancel: "Cancel" } };
    withSpanishFallback(spanish, translation);

    expect(spanish).toEqual({ common: { cancel: "Cancelar" } });
  });
});
