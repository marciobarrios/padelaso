"use client";

import { useTranslations } from "next-intl";
import { isSampleGroup } from "@padelaso/domain/groups";
import { PlayerList } from "@/components/players/player-list";
import { CreatePlayerDialog } from "@/components/players/create-player-dialog";
import { TabHeader } from "@/components/layout/page-header";
import { usePlayers } from "@/lib/db-hooks";
import { useGroup } from "@/components/group/group-provider";
import { LoadingStatus } from "@/components/layout/loading-fallback";

export function PlayersPageContent() {
  const t = useTranslations("players");
  const { activeGroup } = useGroup();
  const { players, loaded } = usePlayers(activeGroup?.id);

  return (
    <>
      <TabHeader title={t("title")} action={!isSampleGroup(activeGroup?.id) && <CreatePlayerDialog />} />
      <div className="max-w-lg mx-auto">
        {loaded ? <PlayerList players={players} /> : <LoadingStatus />}
      </div>
    </>
  );
}
