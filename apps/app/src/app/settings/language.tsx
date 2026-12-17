"use client";

import { startTransition, useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { localeNames, type Locale } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";
import { Button } from "@/components/ui/button";
import { saveLanguage } from "./actions";
import { AUTOMATIC } from "./language-choice";

interface LanguageSettingProps {
  /** The languages to offer, besides Automático. */
  choices: readonly Locale[];
  /** The account's saved language, `null` for Automático. */
  current: LocalePreference;
  /** The language Automático resolves to: the browser's. */
  automatic: Locale;
}

/**
 * The language picker in settings: Automático and each complete language,
 * written in its own language. Radios only select; the save button applies,
 * so moving through them with the arrow keys doesn't switch the page.
 */
export function LanguageSetting({ choices, current, automatic }: LanguageSettingProps) {
  const t = useTranslations("settings.language");
  const [state, save, pending] = useActionState(saveLanguage, "idle");
  const saved = current ?? AUTOMATIC;
  const [selected, setSelected] = useState<string>(saved);
  const unchanged = pending || selected === saved;
  const options: { value: string; label: string; lang?: Locale }[] = [
    { value: AUTOMATIC, label: t("automatic", { language: localeNames[automatic] }) },
    ...choices.map((locale) => ({ value: locale, label: localeNames[locale], lang: locale })),
  ];

  return (
    <section aria-labelledby="language-title" className="space-y-3">
      <h2 id="language-title" className="text-xl font-bold font-heading">{t("title")}</h2>
      <form
        action={save}
        // Submitting by hand skips React's reset of the form after the
        // action, which would put the radios back on the old language. The
        // `action` still works before hydration.
        onSubmit={(event) => {
          event.preventDefault();
          if (unchanged) return;
          const formData = new FormData(event.currentTarget);
          startTransition(() => save(formData));
        }}
        data-box
        className="space-y-4"
      >
        <fieldset aria-labelledby="language-title" aria-describedby="language-hint" className="space-y-2">
          <p id="language-hint" className="text-sm text-muted-foreground">{t("browserHint")}</p>
          {options.map(({ value, label, lang }) => (
            <label
              key={value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-4 py-2 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            >
              <input
                type="radio"
                name="locale"
                value={value}
                checked={selected === value}
                onChange={() => setSelected(value)}
                className="size-4 accent-primary focus-visible:outline-none"
              />
              <span lang={lang}>{label}</span>
            </label>
          ))}
        </fieldset>
        {/* aria-disabled, not disabled: the button keeps keyboard focus after a save. */}
        <Button type="submit" className="min-h-11 aria-disabled:pointer-events-none aria-disabled:opacity-50" aria-disabled={unchanged}>
          {pending ? t("saving") : t("save")}
        </Button>
        <p role="status" className="text-sm">
          {state === "saved" && !pending && selected === saved ? t("saved") : ""}
        </p>
        {state === "failed" && !pending && (
          <p role="alert" className="text-sm">{t("saveFailed")}</p>
        )}
      </form>
    </section>
  );
}
