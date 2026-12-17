import { useLocalSearchParams } from "expo-router";
import { WithTabBar } from "../../../components/tab-frame";
import { GroupSettingsScreen } from "../../../groups/group-settings";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupSettingsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WithTabBar tab="settings" id={id}>
      <GroupSettingsScreen key={id} id={id} />
    </WithTabBar>
  );
}
