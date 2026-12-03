// Renders components the way the app does: inside next-intl's provider, with
// the Spanish catalog and the app's time zone. Tests assert the Spanish text.

import { render, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import type { Locale } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import { intlDefaults } from "@/i18n/config";

export function IntlProvider({ children, locale = "es" }: { children: ReactNode; locale?: Locale }) {
  return (
    <NextIntlClientProvider locale={locale} messages={spanish} {...intlDefaults}>
      {children}
    </NextIntlClientProvider>
  );
}

/** `render` from Testing Library, inside the Spanish next-intl provider. */
export function renderWithIntl(ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) {
  return render(ui, { wrapper: IntlProvider, ...options });
}
