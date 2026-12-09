import { useLocalSearchParams } from "expo-router";
import { RecordMatchScreen } from "../../../../matches/record-match";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function NewGroupMatch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecordMatchScreen key={id} id={id} />;
}
