"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAppearance } from "@/components/appearance";

const options = { system: Monitor, light: Sun, dark: Moon } as const;
const values = ["system", "light", "dark"] as const;

export function AppearanceSetting() {
  const t = useTranslations("settings.appearance");
  const { theme, choose } = useAppearance();
  return (
    <section>
      <fieldset>
        <legend className="mb-3 px-1 text-xl font-heading font-bold">{t("title")}</legend>
        <div className="relative grid grid-cols-3 rounded-[18px] border-[3px] border-line bg-card p-1 shadow-print">
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc((100%_-_0.5rem)/3)] rounded-[11px] bg-foreground transition-transform duration-350 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
            style={{ transform: `translateX(${values.indexOf(theme) * 100}%)` }}
          />
          {values.map((value) => {
            const Icon = options[value];
            return (
              <label
                key={value}
                className="relative flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-[11px] py-2 text-sm font-extrabold text-muted-foreground transition-colors duration-200 hover:not-has-checked:text-foreground has-checked:text-background has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring min-[420px]:flex-row min-[420px]:gap-2"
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
