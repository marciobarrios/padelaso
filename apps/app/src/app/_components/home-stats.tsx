"use client";

import { useFormatter, useTranslations } from "next-intl";
import { shownElo } from "@padelaso/domain/elo-display";
import { currentSeasonStandings } from "@padelaso/domain/season-lifecycle";
import { ordinal } from "@padelaso/domain/season-copy";
import { calculatePlayerStats, getCountedMatches } from "@padelaso/domain/stats";
import type { Match, Player } from "@padelaso/domain/types";
import { useAuth } from "@/components/auth/auth-provider";
import { useMessage } from "@/i18n/message";
import { useGroupRatings, type Competition } from "@/lib/db-hooks";

/**
 * Inicio's header boxes: the viewer's place this season, Elo rating, winning
 * streak and win rate. Nothing for a viewer without a player in the group.
 */
export function HomeStats({
  groupId,
  matches,
  players,
  competition,
}: {
  groupId: string;
  matches: Match[];
  players: readonly Player[];
  competition: Competition | undefined;
}) {
  const t = useTranslations("matches.home.mine");
  const format = useFormatter();
  const m = useMessage();
  const { user } = useAuth();
  const { ratings } = useGroupRatings(groupId);
  const me = user ? players.find((p) => p.userId === user.id) : undefined;
  if (!me) return null;

  const stats = calculatePlayerStats(me.id, getCountedMatches(matches));
  const current = competition ? currentSeasonStandings(competition.seasons, competition.standings) : null;
  const place = current?.standings.find((standing) => standing.playerId === me.id)?.rank;
  const rating = ratings?.find((r) => r.playerId === me.id);

  const boxes = [
    ...(current ? [{ label: t("season"), value: place ? m(ordinal(place)) : "—" }] : []),
    { label: t("elo"), value: rating ? format.number(shownElo(rating.rating)) : "—" },
    { label: t("streak"), value: format.number(Math.max(stats.currentStreak, 0)) },
    { label: t("winRate"), value: stats.matches ? format.number(stats.winRate, { style: "percent" }) : "—" },
  ];

  return (
    <dl className="mt-4 grid auto-cols-fr grid-flow-col gap-2 font-sans">
      {boxes.map(({ label, value }) => (
        <div key={label} className="flex min-w-0 flex-col-reverse rounded-[14px] border-2 border-white/35 bg-white/12 px-1 py-2 sm:px-2.5">
          <dt className="truncate text-xs text-[#e6ecff]">{label}</dt>
          <dd className="font-heading text-2xl leading-tight font-extrabold text-white tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
