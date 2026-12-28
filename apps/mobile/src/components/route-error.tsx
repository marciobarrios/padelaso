import type { ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Ball } from "./ball";
import { Cover } from "./cover";
import { Action, Body, Heading } from "./ui";
import { getLocales } from "expo-localization";
import { IntlProvider, useTranslations } from "use-intl";
import { reportError } from "../diagnostics/crash-reports";
import { catalogs } from "../i18n/catalogs";
import { resolveLocale } from "../i18n/locale";

export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const t = useTranslations("native.app");
  const common = useTranslations("common");
  useEffect(() => reportError(error), [error]);
  // Do not render raw errors: they can contain URLs, credentials or stack traces.
  return (
    <Cover>
      <Ball />
      <Heading>{t("error")}</Heading>
      <Body>{t("errorHint")}</Body>
      <Action
        label={common("retry")}
        onPress={() => {
          void retry();
        }}
      />
    </Cover>
  );
}

/**
 * The root layout's boundary renders in place of the layout and its providers,
 * so it picks the phone's language itself (no account: auth is gone too), and
 * the status bar's white text.
 */
export function RootRouteError(props: ErrorBoundaryProps) {
  const locale = resolveLocale(null, getLocales().map((entry) => entry.languageTag));
  return (
    <IntlProvider locale={locale} messages={catalogs[locale]}>
      <StatusBar style="light" />
      <RouteError {...props} />
    </IntlProvider>
  );
}
