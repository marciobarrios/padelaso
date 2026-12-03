"use client";

import { NextIntlClientProvider } from "next-intl";
import type { ComponentProps } from "react";
import { intlDefaults } from "./config";

/**
 * next-intl's provider with the app's time zone and error handling. Functions
 * like `onError` can't cross from a Server Component, so they're set here.
 */
export function IntlClientProvider(
  props: Omit<ComponentProps<typeof NextIntlClientProvider>, keyof typeof intlDefaults>,
) {
  return <NextIntlClientProvider {...props} {...intlDefaults} />;
}
