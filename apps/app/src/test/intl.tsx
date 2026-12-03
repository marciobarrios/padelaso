// Renders components the way the app does: inside next-intl's provider, with
// the Spanish catalog and the app's time zone. Tests assert the Spanish text.

import { render, renderHook, type RenderHookOptions, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import type { Locale } from "@padelaso/i18n";
import spanish from "@padelaso/i18n/messages/es.json";
import { onIntlError, TIME_ZONE } from "@/i18n/config";

export function IntlProvider({ children, locale = "es" }: { children: ReactNode; locale?: Locale }) {
  return (
    <NextIntlClientProvider locale={locale} messages={spanish} timeZone={TIME_ZONE} onError={onIntlError}>
      {children}
    </NextIntlClientProvider>
  );
}

/** `render` from Testing Library, inside the Spanish next-intl provider. */
export function renderWithIntl(ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) {
  return render(ui, { wrapper: IntlProvider, ...options });
}

/** `renderHook` from Testing Library, inside the Spanish next-intl provider. */
export function renderHookWithIntl<Result, Props>(
  hook: (props: Props) => Result,
  options?: Omit<RenderHookOptions<Props>, "wrapper">,
) {
  return renderHook(hook, { wrapper: IntlProvider, ...options });
}
