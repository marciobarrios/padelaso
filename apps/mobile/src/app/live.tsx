import { Body, Screen } from "../components/ui";
import { useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import { ScorerScreen } from "../live/scorer-screen";

export { RouteError as ErrorBoundary } from "../components/route-error";

export default function LiveScorerRoute() {
  const { state } = useAuth();
  const t = useTranslations("native");
  const userId = state.session?.user.id;
  if (!userId)
    return (
      <Screen>
        <Body>{t("scorer.signedOut")}</Body>
      </Screen>
    );
  return <ScorerScreen userId={userId} />;
}
