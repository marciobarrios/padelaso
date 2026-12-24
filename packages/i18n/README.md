# @padelaso/i18n

One message catalog for the web app, the marketing site and the native app
(MAR-316). The web apps read it with next-intl, the native app with use-intl.

## Layout

| Path | What it holds |
| --- | --- |
| `messages/es.json` | Spanish, the source. Every key starts here. |
| `messages/en.json` | English, drafted by `scripts/translate.ts` and reviewed. |
| `messages/ca.json` | Catalan (MAR-355), reviewed like English. |
| `messages/{pt,fr,it,de}.json` | European Portuguese, French, Italian and German (MAR-414): complete drafts, waiting for a fluent speaker's review before the apps offer them. |
| `translated-from/<locale>.json` | The Spanish each translation was drafted from, so the script knows what changed |
| `GLOSSARY.md` | How padel and Padelaso terms read in each language, and the tone |
| `src/locales.ts` | `locales`, `draftLocales`, `defaultLocale`, `isLocale`, `isCatalogLocale`, `matchLocale`, `localeNames`, `completeLocales` (the package root, `@padelaso/i18n`) |
| `src/types.ts` | `Locale` and `Messages` types (`@padelaso/i18n/types`) |
| `scripts/check-messages.ts` | The catalog check |
| `scripts/translate.ts` | Drafts translations for new or changed Spanish messages |

## API

```ts
import { defaultLocale, isLocale, locales, matchLocale } from "@padelaso/i18n";

locales; // ["es", "en", "ca"]
draftLocales; // ["pt", "fr", "it", "de"]
defaultLocale; // "es"
isLocale("en"); // true; use it to validate a stored setting or cookie
matchLocale(["en-GB", "es"]); // "en"
matchLocale(["ca-ES", "es"]); // "ca"
matchLocale(["fr-FR"]); // "es"
matchLocale([]); // "es"
```

`matchLocale` takes preferred language tags, most preferred first, and returns
the first one whose language is supported. Only the language counts: `en-GB`,
`en_US` and `EN` all match `en`. Callers build the list in the agreed order:
account setting, then the browser's or phone's languages; Spanish is the
fallback. `findLocale` is the same match without the Spanish fallback
(`undefined` when nothing matches).

```ts
parseAcceptLanguage("fr;q=0.5, en-GB, es;q=0.8"); // ["en-GB", "es", "fr"]
matchLocale(parseAcceptLanguage(request.headers.get("accept-language")));
```

`parseAcceptLanguage` turns an `Accept-Language` header into language tags,
most preferred first, ready for `matchLocale`.

Every surface (web app, marketing site, native app) loads a translated catalog
with `withSpanishFallback(spanish, translation)`, so a message not translated
yet shows in Spanish rather than as its key, and formats dates in `TIME_ZONE`
(`Europe/Madrid`), so a match falls on the same day wherever it's read. Pass
`TIME_ZONE` as `timeZone` to next-intl's request config or use-intl's
`IntlProvider`.

Locales are language-only tags (`es`, `en`, `ca`) for now. To add a language, add
its tag to `draftLocales` and an empty `messages/<tag>.json`. The catalog check
covers it from then on, but the apps don't offer or match it. Once it's
translated, add it to `--require-complete=` in `check:messages`, then move the
tag from `draftLocales` to `locales` and add it to `localeNames` and the
loaders below once a fluent speaker has reviewed it. Catalan went through
these steps in MAR-355. Portuguese (`pt`, European Portuguese), French,
Italian and German are drafts today (MAR-414): complete and required by the
catalog check, but not offered until they're reviewed. The marketing site's
catalogs in `apps/marketing/messages/` have the same languages.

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

The web app declares `ClientMessages` instead of `Messages`: its pages don't send
`native` (except `native.record`) or `shortcut` to the browser. A component that
needs one of those messages adds it to `loadClientMessages` in
`apps/app/src/i18n/messages.ts`.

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

## Translating

Write new copy in Spanish (`es.json`) first. Then draft the other languages:

```bash
pnpm --filter @padelaso/i18n translate --check   # what's new or changed, no network
pnpm --filter @padelaso/i18n translate           # draft it with Claude
```

The script sends only the Spanish messages that are new or changed since the
last draft (it compares `es.json` with `translated-from/<locale>.json`),
together with [`GLOSSARY.md`](GLOSSARY.md). It never sends user data. Each draft
must pass the catalog check (valid ICU, same arguments and tags as the Spanish)
before it's written; the ones that fail are retried once, then listed. Have a
fluent speaker review the drafts in the PR.

It needs one of these, read from the environment:

| Variable | Use |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude API key. |
| `AI_GATEWAY_API_KEY` | Vercel AI Gateway key, used when `ANTHROPIC_API_KEY` isn't set. |
| `TRANSLATE_MODEL` | Optional. Overrides the model (`claude-opus-5-5`, or `anthropic/claude-opus-5.5` on the gateway). |

With neither key set, the script uses an `ant auth login` profile.

After writing or editing a translation by hand, or changing Spanish wording
that doesn't change the meaning, run `translate --accept` to record the
current Spanish as the source of every existing translation. `--accept`
trusts every existing translation: only run it once they all match the
current Spanish.

Change a term in `GLOSSARY.md` before redrafting the messages that use it.

## Catalog check

`pnpm --filter @padelaso/i18n check:messages` runs in the package's `lint`, so
`pnpm check` and CI run it. It fails when:

- a catalog isn't valid JSON, or a message isn't a string or a namespace,
- a message doesn't parse as ICU MessageFormat,
- a translation has a key `es.json` doesn't have,
- a translation uses different arguments or rich-text tags than the Spanish
  message,
- a translation is missing a message `es.json` has (`--require-complete`).

`pnpm lint` runs it with `--require-complete=en,ca,pt,fr,it,de`, so every new
Spanish message needs all six translations in the same PR: run `translate` (or write
them by hand and run `translate --accept`) before pushing. Missing messages in a
draft locale are only listed. `--require-complete=<locales>` makes those languages
strict, and `--require-complete` alone makes every translation strict.

```bash
node packages/i18n/scripts/check-messages.ts --require-complete=en,ca,pt,fr,it,de
```

The package's `lint` also runs `translate --check` (MAR-352). It fails when a
Spanish message changed since its translation was drafted or accepted (it
compares `es.json` with `translated-from/<locale>.json`) and names each
message as `changed  <key>`. It also fails when a translation has no entry in
`translated-from/<locale>.json`, which happens when it was written by hand
without `translate --accept` (MAR-433), and names each message as
`unrecorded  <key>`: without that entry, a later change to its Spanish would go
unnoticed. It makes no network call and needs no API key.
To fix it, redraft with `translate`, or update the translations by hand and
run `translate --accept`.
