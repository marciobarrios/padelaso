"use client";

import { Ball } from "@/components/layout/ball";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { isSampleGroup } from "@padelaso/domain/groups";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { MatchCard } from "@/components/match/match-card";
import { useMatches, usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { buildPlayerMap } from "@/lib/utils";
import { LoadingStatus } from "@/components/layout/loading-fallback";

export function MatchesPageContent() {
  const t = useTranslations("matches");
  const { activeGroup } = useGroup();
  const { matches, loaded: matchesLoaded } = useMatches(activeGroup?.id);
  const { players, loaded: playersLoaded } = usePlayers(activeGroup?.id);
  const playerMap = buildPlayerMap(players);

  return (
    <>
      <PageHeader backHref="/"
        title={t("title")}
        action={!isSampleGroup(activeGroup?.id) && (
          <Link
            href="/matches/new"
            prefetch={false}
            className={buttonVariants({ size: "icon", variant: "ghost" })}
            aria-label={t("newMatch")}
          >
            <Plus className="size-5" aria-hidden="true" />
          </Link>
        )}
      />
      {!matchesLoaded || !playersLoaded ? (
        <LoadingStatus />
      ) : (
        <div className="max-w-lg mx-auto px-4 py-4 space-y-3">
          {matches.length === 0 ? (
            <p className="text-center text-muted-foreground py-12">
              <Ball />
              {t("list.empty")}
            </p>
          ) : (
            matches.map((match) => (
              <MatchCard key={match.id} match={match} playerMap={playerMap} />
            ))
          )}
        </div>
      )}
    </>
  );
}
