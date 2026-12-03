import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveLocale, withFallback } from "../src/i18n/locale.ts";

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

test("a translation falls back to Spanish message by message", () => {
  const source = { a: { one: "uno", two: "dos" }, b: "be" };
  assert.deepEqual(withFallback(source, { a: { one: "one" } }), { a: { one: "one", two: "dos" }, b: "be" });
  assert.deepEqual(withFallback(source, {}), source);
});

test("a translation can't add keys or replace a namespace with a message", () => {
  const source = { a: { one: "uno" } };
  assert.deepEqual(withFallback(source, { a: "flat", extra: "x" }), source);
});
