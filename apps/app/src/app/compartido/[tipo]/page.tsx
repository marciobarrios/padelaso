import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { parseShareLanding, shareLandingPath, shareTargetWebPath } from "@padelaso/domain/share-links";
import { getServerAuth } from "@/lib/server-auth";
import { OpenSharedLink, SharedLinkLanding } from "./content";

interface Props {
  params: Promise<{ tipo: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function toQuery(search: Record<string, string | string[] | undefined>): URLSearchParams {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
  }
  return query;
}

/** og:url must be absolute; use the host the link was opened on (prod or preview). */
async function requestOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "app.padelaso.com";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * The preview chat apps show for a shared card's link (MAR-481). Chat apps
 * fetch it signed out, so it names only the kind of thing shared: never the
 * group, players or results.
 */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ tipo }, search, t] = await Promise.all([params, searchParams, getTranslations("cards.landing")]);
  // Shared links are private to a chat; keep them out of search results.
  const robots = { index: false, follow: false };
  const target = parseShareLanding(tipo, toQuery(search));
  if (!target) return { title: "Padelaso", robots };
  const title = t(`${target.kind}.metadataTitle`);
  const description = t("metadataDescription");
  return {
    title,
    description,
    robots,
    openGraph: {
      title,
      description,
      url: new URL(shareLandingPath(target), await requestOrigin()).toString(),
      siteName: "Padelaso",
      type: "website",
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/**
 * Where a shared card's link lands on the web. A member of the group goes on
 * to what was shared, in that group; anyone else sees what it is and how to
 * open it, without any of the group's data.
 */
export default async function SharedLinkPage({ params, searchParams }: Props) {
  const [{ tipo }, search] = await Promise.all([params, searchParams]);
  const target = parseShareLanding(tipo, toQuery(search));
  if (!target) redirect("/");

  const { user, groups } = await getServerAuth();
  if (user && groups.some((group) => group.id === target.groupId)) {
    return <OpenSharedLink groupId={target.groupId} path={shareTargetWebPath(target)} />;
  }
  return (
    <SharedLinkLanding
      kind={target.kind}
      signedIn={!!user}
      signInPath={`/login?redirectTo=${encodeURIComponent(shareLandingPath(target))}`}
    />
  );
}
