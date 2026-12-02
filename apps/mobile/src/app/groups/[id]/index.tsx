import { useLocalSearchParams } from "expo-router";
import { parseSeasonParam } from "@padelaso/domain/season-recap";
import { GroupSeasonScreen } from "../../../competition/group-season";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupScreen() {
  // `temporada` («2026-Q1») opens that season, as the web's season links do.
  const { id, temporada } = useLocalSearchParams<{ id: string; temporada?: string }>();
  return <GroupSeasonScreen key={id} id={id} season={parseSeasonParam(temporada)} />;
}
