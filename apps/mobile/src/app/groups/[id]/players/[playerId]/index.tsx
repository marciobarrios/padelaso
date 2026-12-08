import { useLocalSearchParams } from "expo-router";
import { PlayerEloScreen } from "../../../../../competition/elo";

export { RouteError as ErrorBoundary } from "../../../../../components/route-error";

export default function GroupPlayer() {
  const { id, playerId } = useLocalSearchParams<{ id: string; playerId: string }>();
  return <PlayerEloScreen key={`${id}:${playerId}`} id={id} playerId={playerId} />;
}
