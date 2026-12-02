import { useLocalSearchParams } from "expo-router";
import { EloRankingScreen } from "../../../competition/elo";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupElo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EloRankingScreen key={id} id={id} />;
}
