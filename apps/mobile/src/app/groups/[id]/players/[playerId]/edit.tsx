import { useLocalSearchParams } from "expo-router";
import { PlayerFormScreen } from "../../../../../players/players";

export { RouteError as ErrorBoundary } from "../../../../../components/route-error";

export default function EditGroupPlayer() {
  const { id, playerId } = useLocalSearchParams<{ id: string; playerId: string }>();
  return <PlayerFormScreen key={`${id}:${playerId}`} id={id} playerId={playerId} />;
}
