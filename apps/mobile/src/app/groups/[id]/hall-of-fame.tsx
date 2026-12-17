import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../components/tab-frame";
import { HallOfFameScreen } from "../../../competition/hall-of-fame";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupHallOfFame() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WithTabBar tab="stats" id={id}>
      <HallOfFameScreen key={id} id={id} />
    </WithTabBar>
  );
}
