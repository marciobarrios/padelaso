import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import {
  invitePath,
  memberCountLabel,
  normalizeInviteCode,
  normalizePlayerInviteToken,
} from "@padelaso/domain/invites";
import { hasPlayerInGroup } from "@padelaso/data/queries";
import { messageWriter } from "@padelaso/i18n/message";
import { getServerAuth } from "@/lib/server-auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { readInvitePreview, readPlayerInvite } from "./_lib/invite-preview";
import { InviteContent, InvalidInvite } from "./content";

interface Props {
  params: Promise<{ code: string }>;
  /** `p`: a personal invite's token (MAR-309). */
  searchParams: Promise<{ p?: string | string[] }>;
}

async function loadInvite(params: Props["params"]) {
  const code = normalizeInviteCode((await params).code);
  return code ? { code, lookup: await readInvitePreview(code) } : null;
}

/** og:url must be absolute; use the host the link was opened on (prod or preview). */
async function requestOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "app.padelaso.com";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [invite, t, locale] = await Promise.all([
    loadInvite(params),
    getTranslations("join.metadata"),
    getLocale(),
  ]);
  // Invite links are private to a chat; keep them out of search results.
  const robots = { index: false, follow: false };
  if (!invite || typeof invite.lookup === "string") return { title: t("invalidTitle"), robots };

  const { code, lookup: preview } = invite;
  const write = messageWriter(await getTranslations());
  const title = t("title", { name: preview.name });
  const description = t("description", {
    emoji: preview.emoji,
    name: preview.name,
    members: write(memberCountLabel(preview.memberCount)),
  });
  return {
    title,
    description,
    robots,
    openGraph: {
      title,
      description,
      url: new URL(invitePath(code), await requestOrigin()).toString(),
      siteName: "Padelaso",
      type: "website",
      locale: { es: "es_ES", en: "en_GB", ca: "ca_ES" }[locale],
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function JoinPage({ params, searchParams }: Props) {
  const invite = await loadInvite(params);
  if (!invite || invite.lookup === "unknown") return <InvalidInvite />;
  if (invite.lookup === "too-many-attempts") return <InvalidInvite tooManyAttempts />;
  const { p } = await searchParams;
  const playerToken = normalizePlayerInviteToken(typeof p === "string" ? p : null);
  // One canonical link per group, whatever casing was typed or pasted.
  if ((await params).code !== invite.code) redirect(invitePath(invite.code, playerToken));

  const { user } = await getServerAuth();
  let memberGroupId: string | null = null;
  let hasPlayer = false;
  if (user) {
    // Members can read their own group's row (and its code) under RLS; a
    // non-member gets no row. This is how the page knows "already joined".
    const supabase = await createServerSupabaseClient();
    const { data } = await supabase
      .from("groups")
      .select("id")
      .eq("invite_code", invite.code)
      .maybeSingle();
    memberGroupId = (data?.id as string | undefined) ?? null;
    // A member without a player can still claim the link's one (MAR-641).
    if (memberGroupId && playerToken) hasPlayer = await hasPlayerInGroup(supabase, memberGroupId, user.id);
  }

  // A token that no longer links anyone leaves a plain group invite.
  const personal = hasPlayer ? null : await readPlayerInvite(invite.code, playerToken);

  return (
    <InviteContent
      code={invite.code}
      preview={invite.lookup}
      playerToken={playerToken}
      personal={personal}
      signedIn={!!user}
      memberGroupId={memberGroupId}
    />
  );
}
