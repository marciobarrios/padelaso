import { useLocalSearchParams } from "expo-router";
import { StatsScreen } from "../../../stats/stats-screen";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupStats() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StatsScreen key={id} id={id} />;
}
