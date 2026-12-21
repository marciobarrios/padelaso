// Hermes on React Native 0.88 has Intl.NumberFormat, Intl.DateTimeFormat and
// Intl.getCanonicalLocales, but no Intl.Locale, Intl.PluralRules or
// Intl.ListFormat, so every ICU plural message and list of names would fail. Each polyfill installs itself only when the
// engine lacks the feature, in FormatJS's required order, with Spanish,
// English and Catalan data only. Loaded before the app (src/entry.ts).
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/es.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/ca.js";
import "@formatjs/intl-listformat/polyfill.js";
import "@formatjs/intl-listformat/locale-data/es.js";
import "@formatjs/intl-listformat/locale-data/en.js";
import "@formatjs/intl-listformat/locale-data/ca.js";
