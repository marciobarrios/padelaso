import { useEffect, useState } from "react";
import { Stack, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { RecordMatchScreen } from "../../../../matches/record-match";
import { WithScheduledMatch } from "../../../../matches/scheduled-match";
import { discardFailedSave, failedSave } from "../../../../matches/unsaved-matches";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

/** `?scheduled=` records that scheduled match's result: its players, date and court are filled in (MAR-799). */
export default function NewGroupMatch() {
  const { id, retry, scheduled } = useLocalSearchParams<{ id: string; retry?: string; scheduled?: string }>();
  const t = useTranslations("matches.upcoming");
  // Back from a match whose save failed: the form as it was, and why.
  const [restored] = useState(() => (retry ? failedSave(retry) : null));
  useEffect(() => {
    if (retry) discardFailedSave(retry);
  }, [retry]);
  const title = (scheduled || restored?.draft.scheduled) && <Stack.Screen options={{ title: t("recordResult") }} />;
  if (scheduled && !restored)
    return (
      <>
        {title}
        <WithScheduledMatch key={scheduled} groupId={id} id={scheduled} ready={(match) => Date.parse(match.startsAt) <= Date.now()}>
          {(match) => <RecordMatchScreen id={id} scheduled={match} />}
        </WithScheduledMatch>
      </>
    );
  return (
    <>
      {title}
      <RecordMatchScreen key={id} id={id} restored={restored} scheduled={restored?.draft.scheduled} />
    </>
  );
}
