// Hermes on React Native 0.88 has Intl.NumberFormat, Intl.DateTimeFormat and
// Intl.getCanonicalLocales, but no Intl.Locale or Intl.PluralRules, so every
// ICU plural message would fail. Each polyfill installs itself only when the
// engine lacks the feature, in FormatJS's required order, with Spanish,
// English and Catalan plural data only. Loaded before the app (src/entry.ts).
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/es.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/ca.js";
