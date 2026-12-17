import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { RecordMatchScreen } from "../../../../matches/record-match";
import { takeFailedSave } from "../../../../matches/unsaved-matches";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function NewGroupMatch() {
  const { id, retry } = useLocalSearchParams<{ id: string; retry?: string }>();
  // Back from a match screen whose save failed: the form as it was, and why.
  const [restored] = useState(() => (retry ? takeFailedSave(retry) : null));
  return <RecordMatchScreen key={id} id={id} restored={restored} />;
}
