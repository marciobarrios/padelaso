import { Stack, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { ScheduleMatchForm } from "../../../matches/schedule-match";
import { WithScheduledMatch } from "../../../matches/scheduled-match";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

/** Proposes a match; `?match=` edits that one. */
export default function ScheduleMatch() {
  const { id, match } = useLocalSearchParams<{ id: string; match?: string }>();
  const t = useTranslations("matches.upcoming");
  if (!match) return <ScheduleMatchForm groupId={id} />;
  return (
    <>
      <Stack.Screen options={{ title: t("edit") }} />
      <WithScheduledMatch key={match} groupId={id} id={match}>
        {(found) => <ScheduleMatchForm groupId={id} match={found} />}
      </WithScheduledMatch>
    </>
  );
}
