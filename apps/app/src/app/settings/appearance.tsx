"use client";

import { Monitor, Moon, Sun } from "lucide-react";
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
        <div className="grid grid-cols-3 rounded-2xl border-2 border-line bg-muted p-1">
          {(["system", "light", "dark"] as const).map((value) => {
            const Icon = options[value];
            return (
              <label
                key={value}
                className="relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-transparent py-2 text-sm font-bold text-muted-foreground hover:text-foreground has-checked:border-ink has-checked:bg-sun has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring min-[420px]:flex-row min-[420px]:gap-2"
              >
                <input
                  type="radio"
                  name="appearance"
                  className="sr-only"
                  checked={theme === value}
                  onChange={() => choose(value)}
                />
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                {t(value)}
              </label>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
