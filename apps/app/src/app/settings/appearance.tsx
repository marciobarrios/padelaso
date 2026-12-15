"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAppearance } from "@/components/appearance";

const options = { system: Monitor, light: Sun, dark: Moon } as const;

export function AppearanceSetting() {
  const t = useTranslations("settings.appearance");
  const { theme, choose } = useAppearance();
  return (
    <section>
      <fieldset>
        <legend className="mb-3 text-xl font-heading font-bold">{t("title")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {(["system", "light", "dark"] as const).map((value) => {
            const Icon = options[value];
            return (
              <label
                key={value}
                className="relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-border px-1 py-3 text-sm font-bold hover:bg-muted has-checked:border-ink has-checked:bg-sun has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
              >
                <input
                  type="radio"
                  name="appearance"
                  className="sr-only"
                  checked={theme === value}
                  onChange={() => choose(value)}
                />
                <Icon aria-hidden="true" className="size-6" />
                {t(value)}
                {theme === value && <Check aria-hidden="true" strokeWidth={3} className="absolute right-1 top-1 size-4" />}
              </label>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
