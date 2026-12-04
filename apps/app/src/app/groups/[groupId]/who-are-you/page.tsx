import { WhoAreYouContent } from "./content";

export default async function WhoAreYouPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  return <WhoAreYouContent groupId={groupId} />;
}
