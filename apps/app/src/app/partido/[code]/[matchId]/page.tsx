import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { normalizeInviteCode } from "@padelaso/domain/invites";
import { InvalidInvite } from "@/app/join/[code]/content";
import { matchDay, matchTime } from "@/i18n/config";
import { getServerAuth } from "@/lib/server-auth";
import { readMatchInvite } from "./_lib/match-invite";
import { ClosedMatch, MatchInviteContent, OpenGroupMatch } from "./content";

interface Props {
  params: Promise<{ code: string; matchId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code, matchId } = await params;
  const [invite, t, upcoming, format] = await Promise.all([
    readMatchInvite(code, matchId),
    getTranslations("join.match"),
    getTranslations("matches.upcoming"),
    getFormatter(),
  ]);
  // Private to a chat, like group invites.
  const robots = { index: false, follow: false };
  if (invite.kind !== "invite") return { title: t("metadataTitle"), robots };

  const { group, startsAt, place, spotsLeft, state } = invite.match;
  const date = new Date(startsAt);
  const title = `${format.dateTime(date, { ...matchDay, timeZone: group.timezone })}, ${format.dateTime(date, { ...matchTime, timeZone: group.timezone })}`;
  const status = state !== "open" ? t(state) : spotsLeft > 0 ? upcoming("spotsLeft", { count: spotsLeft }) : upcoming("full");
  const description = [`${group.emoji} ${group.name}`, place, status].filter(Boolean).join(" · ");
  return {
    title,
    description,
    robots,
    openGraph: { title, description, siteName: "Padelaso", type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function ScheduledMatchPage({ params }: Props) {
  const { code: rawCode, matchId } = await params;
  const invite = await readMatchInvite(rawCode, matchId);
  if (invite.kind === "member") {
    return invite.state === "open"
      ? <OpenGroupMatch groupId={invite.groupId} matchId={matchId} />
      : <ClosedMatch state={invite.state} groupId={invite.groupId} />;
  }
  const code = normalizeInviteCode(rawCode);
  if (invite.kind !== "invite" || !code) return <InvalidInvite tooManyAttempts={invite.kind === "too-many-attempts"} />;
  const { match } = invite;
  if (match.state !== "open") return <ClosedMatch state={match.state} group={match.group} code={code} />;

  const { user } = await getServerAuth();
  return <MatchInviteContent code={code} matchId={matchId} match={match} signedIn={!!user} />;
}
