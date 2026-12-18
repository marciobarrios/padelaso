import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { Ball } from "../components/ball";
import { Cover } from "../components/cover";
import { Action, Heading } from "../components/ui";

export default function NotFound() {
  const t = useTranslations("join");
  return (
    <Cover>
      <Ball size={96} />
      <Heading>404</Heading>
      <Action label={t("goToApp")} onPress={() => router.replace("/")} />
    </Cover>
  );
}
