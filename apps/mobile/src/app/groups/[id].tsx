import { useLocalSearchParams } from "expo-router";
import { GroupSeasonScreen } from "../../competition/group-season";

export { RouteError as ErrorBoundary } from "../../components/route-error";

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GroupSeasonScreen key={id} id={id} />;
}
