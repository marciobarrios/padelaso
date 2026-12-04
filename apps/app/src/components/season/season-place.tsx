"use client";

import { useTranslations } from "next-intl";
import { getNextPosition, type SeasonStanding } from "@padelaso/domain/seasons";
import { nextPositionText, ordinal } from "@padelaso/domain/season-copy";
import { useMessage } from "@/i18n/message";

/**
 * «4.º · 41 pts · A 2 pts del 3.º puesto»: a player's place in a live season,
 * as the Temporada tab, Inicio and the player card show it. `viewer` is false
 * when the line is about someone else. Pass `hint={false}` for a closed season.
 */
export function SeasonPlace({
  standing,
  standings,
  nameOf,
  viewer = true,
  hint = true,
}: {
  standing: SeasonStanding;
  standings: readonly SeasonStanding[];
  nameOf: (playerId: string) => string;
  viewer?: boolean;
  hint?: boolean;
}) {
  const t = useTranslations("seasons");
  const m = useMessage();
  const next = hint ? getNextPosition(standings, standing.playerId) : null;
  return (
    <>
      {m(ordinal(standing.rank))} · {standing.points} {t("pointsUnit")}
      {next && <> · {m(nextPositionText(next, nameOf, viewer))}</>}
    </>
  );
}
