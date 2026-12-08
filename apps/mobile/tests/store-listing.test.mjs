import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { locales } from "@padelaso/i18n";

const require = createRequire(import.meta.url);
const appRoot = fileURLToPath(new URL("..", import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(join(appRoot, file), "utf8"));
const readText = (file) => readFileSync(join(appRoot, file), "utf8").trim();

// Store limits: App Store Connect and Google Play reject longer text.
const appStoreLocales = ["ca", "en-GB", "en-US", "es-ES"];
const playLocales = ["ca", "en-GB", "en-US", "es-ES"];

test("the App Store listing has Spanish, English and Catalan text within Apple's limits", () => {
  const store = readJson("store.config.json");
  assert.equal(store.configVersion, 0);
  assert.deepEqual(Object.keys(store.apple.info).sort(), appStoreLocales);
  for (const [locale, info] of Object.entries(store.apple.info)) {
    assert.equal(info.title, "Padelaso", locale);
    assert.ok(info.subtitle.length <= 30, `${locale} subtitle`);
    assert.ok(info.promoText.length <= 170, `${locale} promo text`);
    assert.ok(info.description.length >= 10 && info.description.length <= 4000, `${locale} description`);
    assert.ok(info.keywords.join(",").length <= 100, `${locale} keywords`);
    assert.equal(new Set(info.keywords).size, info.keywords.length, `${locale} keywords repeat`);
    for (const field of ["marketingUrl", "supportUrl", "privacyPolicyUrl"])
      assert.match(info[field], /^https:\/\/padelaso\.com(\/|$)/, `${locale} ${field}`);
  }
  // Each language links to its own page on padelaso.com.
  assert.equal(store.apple.info["es-ES"].privacyPolicyUrl, "https://padelaso.com/privacy");
  assert.equal(store.apple.info["en-US"].privacyPolicyUrl, "https://padelaso.com/en/privacy");
  assert.equal(store.apple.info.ca.privacyPolicyUrl, "https://padelaso.com/ca/privacy");
});

test("the Google Play listing has Spanish, English and Catalan text within Play's limits", () => {
  const root = "fastlane/metadata/android";
  assert.deepEqual(readdirSync(join(appRoot, root)).sort(), playLocales);
  for (const locale of playLocales) {
    const dir = `${root}/${locale}`;
    assert.equal(readText(`${dir}/title.txt`), "Padelaso", locale);
    const short = readText(`${dir}/short_description.txt`);
    assert.ok(short.length > 0 && short.length <= 80, `${locale} short description`);
    const full = readText(`${dir}/full_description.txt`);
    assert.ok(full.length > 0 && full.length <= 4000, `${locale} full description`);
    // Android has no Sign in with Apple.
    assert.doesNotMatch(full, /Apple/, `${locale} full description`);
  }
});

test("iOS system prompts have text in every app language", () => {
  const files = Object.fromEntries(locales.map((locale) => [locale, readJson(`locales/${locale}.json`)]));
  const keys = Object.keys(files.es.ios).sort();
  for (const [locale, file] of Object.entries(files)) {
    assert.deepEqual(Object.keys(file).sort(), ["ios"], `${locale}: only iOS strings`);
    assert.deepEqual(Object.keys(file.ios).sort(), keys, `${locale} keys`);
    for (const [key, value] of Object.entries(file.ios)) {
      assert.ok(value.trim().length > 0, `${locale} ${key}`);
      // InfoPlist.strings is not expanded at build time, unlike Info.plist.
      assert.doesNotMatch(value, /\$\(/, `${locale} ${key}`);
    }
  }
});

test("app config ships those files and every usage description is translated", () => {
  const expoBin = join(dirname(require.resolve("expo/package.json")), "bin", "cli");
  const output = execFileSync(process.execPath, [expoBin, "config", "--type", "introspect", "--json"], {
    cwd: appRoot,
    env: { ...process.env, EXPO_PUBLIC_APP_ENV: "production", EXPO_NO_TELEMETRY: "1" },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const config = JSON.parse(output);
  assert.deepEqual(config.locales, Object.fromEntries(locales.map((locale) => [locale, `./locales/${locale}.json`])));
  // A plugin that adds a permission prompt needs its text in locales/*.json too.
  const usage = Object.keys(config.ios.infoPlist).filter((key) => key.endsWith("UsageDescription")).sort();
  assert.deepEqual(Object.keys(readJson("locales/en.json").ios).sort(), usage);
});
