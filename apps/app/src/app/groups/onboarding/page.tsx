import { redirect } from "next/navigation";
import { invitePath, normalizeInviteCode } from "@padelaso/domain/invites";
import { GroupOnboardingContent } from "./content";

export default async function GroupOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Invite links shared before /join existed keep working.
  const { code: raw, create } = await searchParams;
  const code = typeof raw === "string" ? normalizeInviteCode(raw) : null;
  if (code) redirect(invitePath(code));

  return <GroupOnboardingContent create={create !== undefined} />;
}
