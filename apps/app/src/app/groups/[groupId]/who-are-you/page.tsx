import { redirect } from "next/navigation";
import { getServerAuth } from "@/lib/server-auth";
import { whoAreYouPath } from "@/lib/utils";
import { WhoAreYouContent } from "./content";

export default async function WhoAreYouPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ match?: string | string[] }>;
}) {
  const { groupId } = await params;
  const { match } = await searchParams;
  const scheduledMatchId = typeof match === "string" ? match : undefined;
  const { user } = await getServerAuth();
  if (!user) redirect(`/login?redirectTo=${encodeURIComponent(whoAreYouPath(groupId, scheduledMatchId))}`);
  return <WhoAreYouContent groupId={groupId} scheduledMatchId={scheduledMatchId} />;
}
