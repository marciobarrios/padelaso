import { router } from "expo-router";
import { useTranslations } from "use-intl";
import { Ball } from "../components/ball";
import { Cover } from "../components/cover";
import { Action, Heading } from "../components/ui";
import { useAuth } from "../auth/provider";
import { settings } from "../config/settings";

export default function NotFound() {
  const t = useTranslations("join");
  // Signed out, the router has no Inicio to go to.
  const home = useAuth().state.status === "ready" || settings.status === "sample" ? "/" : "/sign-in";
  return (
    <Cover>
      <Ball size={96} />
      <Heading>404</Heading>
      <Action label={t("goToApp")} onPress={() => router.replace(home)} />
    </Cover>
  );
}
