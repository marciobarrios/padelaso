import { Ball } from "../components/ball";
import { router } from "expo-router";
import { Action, Body, Card, Heading, Screen } from "../components/ui";
import { sampleCourt, teamNames, setWins } from "../sample";
import { useTranslations } from "use-intl";
import { useTeamName } from "../i18n/team";
import { useAuth } from "../auth/provider";
import { AccountHome } from "../auth/account-home";

export { RouteError as ErrorBoundary } from "../components/route-error";

export default function MatchesScreen() {
  const { state } = useAuth();
  const t = useTranslations("native");
  const nav = useTranslations("nav");
  const teamName = useTeamName();
  if (state.session) return <AccountHome />;
  return (
    <Screen>
      <Ball />
      <Heading>{t("sample.subtitle")}</Heading>
      <Body muted>{t("sample.hint")}</Body>
      <Card>
        <Body muted>
          {t("sample.label")} · {t("match.court", { number: sampleCourt })}
        </Body>
        <Heading>
          {setWins.team1Wins} – {setWins.team2Wins}
        </Heading>
        <Body>{teamName(teamNames[0])}</Body>
        <Body>{teamName(teamNames[1])}</Body>
        <Action
          label={t("match.open")}
          onPress={() => router.push("/matches/ejemplo")}
        />
      </Card>
      <Action label={nav("settings")} onPress={() => router.push("/settings")} />
    </Screen>
  );
}
