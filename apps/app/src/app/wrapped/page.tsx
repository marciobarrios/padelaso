import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireGroupContext } from "@/lib/server-data";
import { loadWrappedStories } from "@/lib/wrapped-data";
import { WrappedView } from "./_components/wrapped-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("wrapped.story");
  // Members only: never indexed.
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * The yearly Wrapped of the active group (MAR-496): the signed-in player's
 * story, or the group's with `?historia=grupo`. Only members get here
 * (requireGroupContext), and RLS limits every read to the member's groups.
 */
export default async function WrappedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { historia } = await searchParams;
  const { user, activeGroup, data } = await requireGroupContext("/wrapped");
  const now = new Date();
  const stories = await loadWrappedStories(user, activeGroup, data, now);
  if (!stories) redirect("/");

  return (
    <WrappedView
      scope={historia === "grupo" || !stories.me ? "group" : "player"}
      year={stories.year}
      group={{ id: activeGroup.id, name: activeGroup.name, emoji: activeGroup.emoji }}
      me={stories.me && { id: stories.me.id, name: stories.me.name, emoji: stories.me.emoji }}
      players={data.players.map(({ id, name, emoji }) => ({ id, name, emoji }))}
      player={stories.player}
      groupWrapped={stories.group}
      readAt={now.toISOString()}
    />
  );
}
