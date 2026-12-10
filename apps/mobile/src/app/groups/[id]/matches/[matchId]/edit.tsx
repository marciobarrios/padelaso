import { useLocalSearchParams } from "expo-router";
import { EditMatchScreen } from "../../../../../matches/edit-match";

export { RouteError as ErrorBoundary } from "../../../../../components/route-error";

export default function EditGroupMatch() {
  const { id, matchId } = useLocalSearchParams<{ id: string; matchId: string }>();
  return <EditMatchScreen key={`${id}:${matchId}`} groupId={id} matchId={matchId} />;
}
