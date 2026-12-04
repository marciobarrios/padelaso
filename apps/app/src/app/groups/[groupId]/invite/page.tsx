import { InviteStepContent } from "./content";

export default async function GroupInvitePage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  return <InviteStepContent groupId={groupId} />;
}
