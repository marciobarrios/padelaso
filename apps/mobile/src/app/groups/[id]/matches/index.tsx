import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../../components/tab-frame";
import { MatchesScreen } from "../../../../matches/matches";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function GroupMatches() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WithTabBar tab="home" id={id}>
      <MatchesScreen key={id} id={id} />
    </WithTabBar>
  );
}
