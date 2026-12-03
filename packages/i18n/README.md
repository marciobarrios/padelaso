# @padelaso/i18n

One message catalog for the web app, the marketing site and the native app
(MAR-316). The web apps read it with next-intl, the native app with use-intl.
Nothing uses it yet; the apps move their copy here in later issues.

## Layout

| Path | What it holds |
| --- | --- |
| `messages/es.json` | Spanish, the source. Every key starts here. |
| `messages/en.json` | English. Starts empty. |
| `src/locales.ts` | `locales`, `defaultLocale`, `isLocale`, `matchLocale`, `localeNames`, `completeLocales` (the package root, `@padelaso/i18n`) |
| `src/types.ts` | `Locale` and `Messages` types (`@padelaso/i18n/types`) |
| `scripts/check-messages.ts` | The catalog check |

## API

```ts
import { defaultLocale, isLocale, locales, matchLocale } from "@padelaso/i18n";

locales; // ["es", "en"]
defaultLocale; // "es"
isLocale("en"); // true; use it to validate a stored setting or cookie
matchLocale(["en-GB", "es"]); // "en"
matchLocale(["fr-FR"]); // "es"
matchLocale([]); // "es"
```

`matchLocale` takes preferred language tags, most preferred first, and returns
the first one whose language is supported. Only the language counts: `en-GB`,
`en_US` and `EN` all match `en`. Callers build the list in the agreed order:
account setting, then the browser's or phone's languages; Spanish is the
fallback. Parsing and sorting an `Accept-Language` header is the caller's job.

Locales are language-only tags (`es`, `en`) for now.

The language picker in settings (MAR-324) lists `localeNames` (each language
written in its own language) for the languages `completeLocales` returns:
those whose catalog has every Spanish message. Until a second language is
complete, the list is only Spanish and the apps hide the picker.

```ts
completeLocales({ es: spanish, en: english }); // ["es"] while English is partial
```

Catalogs load as JSON: `import messages from "@padelaso/i18n/messages/es.json"`.
To load one locale on demand, map each locale to an import with a literal path
(Metro can't bundle an `import()` with an interpolated path):

```ts
const loaders = {
  es: () => import("@padelaso/i18n/messages/es.json"),
  en: () => import("@padelaso/i18n/messages/en.json"),
} satisfies Record<Locale, () => Promise<{ default: object }>>;
```

## Typed keys

Each app adds this to a `global.d.ts` of its own (use `"use-intl"` in the native
app):

```ts
import type { Locale, Messages } from "@padelaso/i18n/types";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
```

A key or namespace that isn't in `es.json`, or a locale that isn't supported,
then fails `pnpm typecheck`. The augmentation lives in each app, not here,
because TypeScript resolves the augmented module from the file that declares it,
and pnpm can give this package a different copy of use-intl than the app's.
`tests/typed-keys.ts` shows the same setup.

## Writing messages

- Messages use ICU MessageFormat: `{count, plural, one {# partido} other {# partidos}}`,
  `{gender, select, …}`, rich text `<b>{name}</b>`.
- Namespaces by area, not by component: `common`, `matches`, `scorekeeper`,
  `stats`, `seasons`, `groups`, `settings`, `auth`, `errors`, `mcp`.
- Keys are camelCase and never contain dots (next-intl reads dots as namespace
  separators).
- When moving copy here, keep the Spanish word-for-word.
- `@padelaso/domain` stays free of i18n: it returns codes and values, and the
  apps turn them into messages.

## Catalog check

`pnpm --filter @padelaso/i18n check:messages` runs in the package's `lint`, so
`pnpm check` and CI run it. It fails when:

- a catalog isn't valid JSON, or a message isn't a string or a namespace,
- a message doesn't parse as ICU MessageFormat,
- a translation has a key `es.json` doesn't have,
- a translation uses different arguments or rich-text tags than the Spanish
  message.

Missing translations are listed but don't fail yet. Pass `--require-complete`
to make them fail (the English issue turns this on):

```bash
node packages/i18n/scripts/check-messages.ts --require-complete
```
