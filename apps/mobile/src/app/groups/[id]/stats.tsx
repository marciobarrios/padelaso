import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../components/tab-frame";
import { StatsScreen } from "../../../stats/stats-screen";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupStats() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WithTabBar tab="stats" id={id}>
      <StatsScreen key={id} id={id} />
    </WithTabBar>
  );
}
