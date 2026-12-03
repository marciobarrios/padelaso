// Renders components the way the app does: inside next-intl's provider, with
// the Spanish catalog and the app's time zone. Tests assert the Spanish text.

import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import type { Locale } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import { IntlClientProvider } from "@/i18n/intl-client-provider";

export function IntlProvider({ children, locale = "es" }: { children: ReactNode; locale?: Locale }) {
  return (
    <IntlClientProvider locale={locale} messages={spanish}>
      {children}
    </IntlClientProvider>
  );
}

/** `render` from Testing Library, inside the Spanish next-intl provider. */
export function renderWithIntl(ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) {
  return render(ui, { wrapper: IntlProvider, ...options });
}
