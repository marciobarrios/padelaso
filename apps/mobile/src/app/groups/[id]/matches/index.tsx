import { useLocalSearchParams } from "expo-router";
import { MatchesScreen } from "../../../../matches/matches";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function GroupMatches() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MatchesScreen key={id} id={id} />;
}
