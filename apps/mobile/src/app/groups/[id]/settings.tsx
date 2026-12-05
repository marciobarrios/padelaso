import { useLocalSearchParams } from "expo-router";
import { GroupSettingsScreen } from "../../../groups/group-settings";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupSettingsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <GroupSettingsScreen key={id} id={id} />;
}
