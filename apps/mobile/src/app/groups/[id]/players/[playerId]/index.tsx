import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../../../components/tab-frame";
import { PlayerScreen } from "../../../../../players/player-screen";

export { RouteError as ErrorBoundary } from "../../../../../components/route-error";

export default function GroupPlayer() {
  const { id, playerId } = useLocalSearchParams<{ id: string; playerId: string }>();
  return (
    <WithTabBar tab="players" id={id}>
      <PlayerScreen key={`${id}:${playerId}`} id={id} playerId={playerId} />
    </WithTabBar>
  );
}
