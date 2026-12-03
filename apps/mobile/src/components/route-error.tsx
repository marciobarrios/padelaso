import type { ErrorBoundaryProps } from "expo-router";
import { Action, Body, Heading, Screen } from "./ui";
import { useTranslations } from "use-intl";

export function RouteError({ retry }: ErrorBoundaryProps) {
  const t = useTranslations("native.app");
  const common = useTranslations("common");
  // Do not render raw errors: they can contain URLs, credentials or stack traces.
  return (
    <Screen>
      <Heading>{t("error")}</Heading>
      <Body>{t("errorHint")}</Body>
      <Action
        label={common("retry")}
        onPress={() => {
          void retry();
        }}
      />
    </Screen>
  );
}
