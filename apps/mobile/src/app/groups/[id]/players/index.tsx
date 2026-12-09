import { useLocalSearchParams } from "expo-router";
import { PlayersScreen } from "../../../../players/players";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function GroupPlayers() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlayersScreen key={id} id={id} />;
}
