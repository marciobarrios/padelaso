import { useLocalSearchParams } from "expo-router";
import { PlayerFormScreen } from "../../../../players/players";

export { RouteError as ErrorBoundary } from "../../../../components/route-error";

export default function NewGroupPlayer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlayerFormScreen key={id} id={id} />;
}
