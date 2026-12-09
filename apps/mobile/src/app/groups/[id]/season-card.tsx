import { useLocalSearchParams } from "expo-router";
import { parseSeasonParam } from "@padelaso/domain/season-recap";
import { SeasonCardScreen } from "../../../competition/season-card";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function GroupSeasonCard() {
  const { id, temporada } = useLocalSearchParams<{ id: string; temporada?: string }>();
  return <SeasonCardScreen key={`${id}:${temporada}`} id={id} season={parseSeasonParam(temporada)} />;
}
