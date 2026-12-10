import { router, useLocalSearchParams } from "expo-router";
import { Action, Body, Card, Heading, Screen } from "../../components/ui";
import { sampleCourt, sampleEvents, sampleMatch, teamNames } from "../../sample";
import { useTranslations } from "use-intl";
import { useTeamName } from "../../i18n/team";
import { useMessage } from "../../i18n/message";
import { useAuth } from "../../auth/provider";
import { LinkedMatch } from "../../auth/linked-match";

export { RouteError as ErrorBoundary } from "../../components/route-error";

export default function MatchScreen() {
  const { id, group } = useLocalSearchParams<{ id: string; group?: string }>();
  const { state } = useAuth();
  const t = useTranslations("native");
  const teamName = useTeamName();
  const m = useMessage();
  if (state.session) return <LinkedMatch key={id} id={id} listGroup={group} />;
  if (id !== sampleMatch.id)
    return (
      <Screen>
        <Heading>{t("app.missingMatch")}</Heading>
        <Action label={t("app.backToMatches")} onPress={() => router.replace("/")} />
      </Screen>
    );
  return (
    <Screen>
      <Body muted>
        {t("sample.label")} · {t("match.court", { number: sampleCourt })}
      </Body>
      <Heading>{teamName(teamNames[0])}</Heading>
      <Body>{t("sample.versus", { team: teamName(teamNames[1]) })}</Body>
      <Card>
        <Heading>{t("sample.result")}</Heading>
        {sampleMatch.sets.map((set, index) => (
          <Body key={index}>
            {t("match.set", { number: index + 1, team1: set.team1Score, team2: set.team2Score })}
          </Body>
        ))}
      </Card>
      <Card>
        <Heading>{t("sample.events")}</Heading>
        {sampleEvents.map((event) => (
          <Body key={event.type}>
            {event.emoji} {m(event.label)}
          </Body>
        ))}
      </Card>
    </Screen>
  );
}
