import { describe, expect, it } from "vitest";

import { nestLike, planTranslation, validateDrafts } from "../src/translate-plan";

const source = {
  "common.retry": "Reintentar",
  "matches.count": "{count, plural, one {# partido} other {# partidos}}",
  "matches.winner": "Ganan <b>{names}</b>",
};

describe("planTranslation", () => {
  it("lists messages with no translation as new", () => {
    expect(planTranslation(source, { "common.retry": "Try again" }, { "common.retry": "Reintentar" })).toEqual({
      pending: [
        { key: "matches.count", source: source["matches.count"] },
        { key: "matches.winner", source: source["matches.winner"] },
      ],
      removed: [],
      unrecorded: [],
    });
  });

  it("lists a message whose Spanish changed since it was translated, with the old pair", () => {
    const plan = planTranslation(
      { "common.retry": "Volver a intentar" },
      { "common.retry": "Try again" },
      { "common.retry": "Reintentar" },
    );
    expect(plan.pending).toEqual([
      {
        key: "common.retry",
        source: "Volver a intentar",
        previous: { source: "Reintentar", translation: "Try again" },
      },
    ]);
  });

  it("lists a translation with no snapshot entry as unrecorded, not pending", () => {
    const plan = planTranslation({ "common.retry": "Reintentar" }, { "common.retry": "Try again" }, {});
    expect(plan.pending).toEqual([]);
    expect(plan.unrecorded).toEqual(["common.retry"]);
  });

  it("lists translated keys that Spanish no longer has", () => {
    expect(planTranslation({}, { "common.gone": "Gone" }, { "common.gone": "Ido" }).removed).toEqual(["common.gone"]);
  });
});

describe("nestLike", () => {
  it("nests messages in the source's key order and drops empty namespaces", () => {
    const sourceCatalog = { b: { y: "y", x: "x" }, a: "a", c: { z: "z" } };
    expect(JSON.stringify(nestLike(sourceCatalog, { a: "A", "b.x": "X", "b.y": "Y" }))).toBe(
      JSON.stringify({ b: { y: "Y", x: "X" }, a: "A" }),
    );
  });
});

describe("validateDrafts", () => {
  const options = { locale: "en", sourceLocale: "es" };

  it("keeps drafts with the same arguments and tags", () => {
    const drafts = {
      "matches.count": "{count, plural, one {# match} other {# matches}}",
      "matches.winner": "<b>{names}</b> win",
    };
    expect(validateDrafts(source, drafts, options)).toEqual({ valid: drafts, problems: [] });
  });

  it("rejects a draft that renames an argument, drops a tag, doesn't parse or isn't requested", () => {
    const { valid, problems } = validateDrafts(
      source,
      {
        "common.retry": "Try again",
        "matches.count": "{total, plural, one {# match} other {# matches}}",
        "matches.winner": "{names} win",
        "matches.extra": "Extra",
      },
      options,
    );
    expect(valid).toEqual({ "common.retry": "Try again" });
    expect(problems.map(({ key }) => key)).toEqual(["matches.count", "matches.winner", "matches.extra"]);
  });

  it("rejects a draft that isn't valid ICU", () => {
    expect(validateDrafts(source, { "common.retry": "Try {again" }, options).valid).toEqual({});
  });
});

