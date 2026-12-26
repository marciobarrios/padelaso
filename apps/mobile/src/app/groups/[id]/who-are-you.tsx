import { useLocalSearchParams, type Href } from "expo-router";
import { linkedHref } from "../../../auth/links";
import { WhoAreYouScreen } from "../../../groups/who-are-you";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

export default function WhoAreYou() {
  // `linked`: an invite link led here, so the group opens marked the same way.
  // `home`: a scheduled match led here, so it goes on to Home, where the matches are. `match`: the one to sign up for.
  const { id, linked, home, match } = useLocalSearchParams<{ id: string; linked?: string; home?: string; match?: string }>();
  const group = `/groups/${id}`;
  return <WhoAreYouScreen key={id} groupId={id} scheduledMatchId={match} next={home ? "/" : (linked ? linkedHref(group) : group) as Href} />;
}
