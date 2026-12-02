import { useLocalSearchParams } from "expo-router";
import { HallOfFameScreen } from "../../../competition/hall-of-fame";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupHallOfFame() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <HallOfFameScreen key={id} id={id} />;
}
