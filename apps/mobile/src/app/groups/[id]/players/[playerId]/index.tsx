import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../../../components/tab-frame";
import { PlayerEloScreen } from "../../../../../competition/elo";

export { RouteError as ErrorBoundary } from "../../../../../components/route-error";

export default function GroupPlayer() {
  const { id, playerId } = useLocalSearchParams<{ id: string; playerId: string }>();
  return (
    <WithTabBar tab="players" id={id}>
      <PlayerEloScreen key={`${id}:${playerId}`} id={id} playerId={playerId} />
    </WithTabBar>
  );
}
