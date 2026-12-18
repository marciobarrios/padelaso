import { useLocalSearchParams, type Href } from "expo-router";
import { linkedHref } from "../../../auth/links";
import { WhoAreYouScreen } from "../../../groups/who-are-you";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function WhoAreYou() {
  // `linked`: an invite link led here, so the group opens marked the same way.
  const { id, linked } = useLocalSearchParams<{ id: string; linked?: string }>();
  const group = `/groups/${id}`;
  return <WhoAreYouScreen key={id} groupId={id} next={(linked ? linkedHref(group) : group) as Href} />;
}
