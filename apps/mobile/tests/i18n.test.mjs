import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveLocale } from "../src/i18n/locale.ts";

test("the account's language wins over the phone's", () => {
  assert.equal(resolveLocale("es", ["en-GB", "es-ES"]), "es");
  assert.equal(resolveLocale("en", ["es-ES"]), "en");
});

test("on Automático the first supported phone language counts, then Spanish", () => {
  assert.equal(resolveLocale(null, ["en-US", "es-ES"]), "en");
  assert.equal(resolveLocale(null, ["fr-FR", "en-GB"]), "en");
  assert.equal(resolveLocale(null, ["fr-FR", "de-DE"]), "es");
  assert.equal(resolveLocale(null, []), "es");
});
