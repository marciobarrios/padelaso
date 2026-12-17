import { Ball } from "../components/ball";
import { router } from "expo-router";
import { Action, Heading, Screen } from "../components/ui";
import { useTranslations } from "use-intl";

export default function NotFound() {
  const t = useTranslations("native.app");
  return (
    <Screen>
      <Ball />
      <Heading>{t("missingMatch")}</Heading>
      <Action label={t("backToMatches")} onPress={() => router.replace("/")} />
    </Screen>
  );
}
