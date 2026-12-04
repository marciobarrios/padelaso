import { redirect } from "next/navigation";
import { getServerAuth } from "@/lib/server-auth";
import { WhoAreYouContent } from "./content";

export default async function WhoAreYouPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  const { user } = await getServerAuth();
  if (!user) redirect(`/login?redirectTo=${encodeURIComponent(`/groups/${groupId}/who-are-you`)}`);
  return <WhoAreYouContent groupId={groupId} />;
}
