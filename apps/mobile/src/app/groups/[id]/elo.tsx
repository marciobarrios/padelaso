import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../components/tab-frame";
import { EloRankingScreen } from "../../../competition/elo";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupElo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WithTabBar tab="stats" id={id}>
      <EloRankingScreen key={id} id={id} />
    </WithTabBar>
  );
}
