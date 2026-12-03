import { describe, expect, it } from "vitest";

import { checkCatalogs } from "../src/catalog-check";

const es = {
  common: { retry: "Reintentar" },
  matches: {
    count: "{count, plural, one {# partido} other {# partidos}}",
    winner: "Ganan <b>{names}</b>",
  },
};

const check = (en: unknown, requireComplete: boolean | string[] = false) =>
  checkCatalogs({ es, en }, { sourceLocale: "es", requireComplete });

describe("checkCatalogs", () => {
  it("accepts an empty translation and lists what is missing", () => {
    const result = check({});
    expect(result.problems).toEqual([]);
    expect(result.missing.en).toEqual(["common.retry", "matches.count", "matches.winner"]);
  });

  it("accepts a translation with the same placeholders", () => {
    const result = check({
      matches: {
        count: "{count, plural, one {# match} other {# matches}}",
        winner: "<b>{names}</b> win",
      },
    });
    expect(result.problems).toEqual([]);
    expect(result.missing.en).toEqual(["common.retry"]);
  });

  it("fails on missing translations only when asked", () => {
    expect(check({}, true).problems).toEqual([
      { locale: "en", key: "common.retry", problem: "missing translation" },
      { locale: "en", key: "matches.count", problem: "missing translation" },
      { locale: "en", key: "matches.winner", problem: "missing translation" },
    ]);
  });

  it("fails on missing translations only for the listed locales", () => {
    const catalogs = { es, en: {}, ca: { common: { retry: "Torna-ho a provar" } } };
    const result = checkCatalogs(catalogs, { sourceLocale: "es", requireComplete: ["ca"] });
    expect(result.problems).toEqual([
      { locale: "ca", key: "matches.count", problem: "missing translation" },
      { locale: "ca", key: "matches.winner", problem: "missing translation" },
    ]);
    expect(result.missing.en).toHaveLength(3);
    expect(check({}, ["ca"]).problems).toEqual([]);
  });

  it("reports keys Spanish doesn't have", () => {
    expect(check({ common: { retyr: "Retry" }, extra: { a: "A" } }).problems).toEqual([
      { locale: "en", key: "common.retyr", problem: "not in es" },
      { locale: "en", key: "extra", problem: "not in es" },
      { locale: "en", key: "extra.a", problem: "not in es" },
    ]);
  });

  it("reports namespaces and messages swapped or added, even when empty", () => {
    expect(check({ typo: {}, common: { retry: {} }, matches: "Partidos" }).problems).toEqual([
      { locale: "en", key: "typo", problem: "not in es" },
      { locale: "en", key: "common.retry", problem: "must be a message, as in es" },
      { locale: "en", key: "matches", problem: "must be a namespace, as in es" },
    ]);
  });

  it("reports messages that don't parse", () => {
    const [problem] = check({ common: { retry: "Retry {" } }).problems;
    expect(problem).toMatchObject({ locale: "en", key: "common.retry" });
    expect(problem?.problem).toMatch(/^doesn't parse as ICU MessageFormat/);
  });

  it("reports different arguments and tags, including inside plural branches", () => {
    expect(
      check({
        matches: {
          count: "{n, plural, one {# match} other {# matches}}",
          winner: "{names} win",
        },
      }).problems,
    ).toEqual([
      { locale: "en", key: "matches.count", problem: "uses {n}; es uses {count}" },
      { locale: "en", key: "matches.winner", problem: "uses {names}; es uses <b> {names}" },
    ]);
    expect(
      checkCatalogs(
        {
          es: { a: "{count, plural, one {# de {total}} other {# de {total}}}" },
          en: { a: "{count, plural, one {# of all} other {# of all}}" },
        },
        { sourceLocale: "es" },
      ).problems,
    ).toEqual([{ locale: "en", key: "a", problem: "uses {count}; es uses {count} {total}" }]);
  });

  it("reports malformed catalogs, including the source", () => {
    expect(
      checkCatalogs(
        { es: { "a.b": "x", list: ["x"], count: 3, bad: "{" }, en: [] },
        { sourceLocale: "es" },
      ).problems.map(({ locale, key }) => `${locale} ${key}`),
    ).toEqual(["es a.b", "es list", "es count", "en ", "es bad"]);
  });

  it("reports a missing source catalog", () => {
    expect(checkCatalogs({ en: {} }, { sourceLocale: "es" }).problems).toEqual([
      { locale: "es", key: "", problem: "the source catalog is missing" },
    ]);
  });
});
