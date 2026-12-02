// How seasonal awards, season recaps and the Hall of Fame read on screen
// (MAR-242). Names and copy follow plans/seasons-elo-ux.md §2 and §4.7–4.9;
// the award rules are in season-awards.ts. Shared by web, native (MAR-244)
// and MCP (MAR-245), so the wording stays identical.

import {
  SEASON_AWARD_RULES,
  SEASON_AWARD_TYPES,
  compareSeasonAwards,
  type SeasonAward,
  type SeasonAwardType,
} from "./season-awards";
import { shownElo } from "./elo-display";
import { formatLocalDay, formatSeasonDate } from "./season-copy";
import { SEASON_MIN_MATCHES, type SeasonStanding } from "./seasons";
import type { SeasonStatus } from "./season-lifecycle";
import type { PlayerId } from "./types";

/** Award names and icons (spec §2). Icons are decoration: always show the name too. */
export const AWARD_LABEL: Record<SeasonAwardType, { name: string; icon: string }> = {
  champion: { name: "Campeón de la temporada", icon: "🏆" },
  podium: { name: "Podio", icon: "🥇" },
  most_improved: { name: "Mayor subida", icon: "📈" },
  best_win_rate: { name: "Mejor porcentaje de victorias", icon: "🎯" },
  on_fire: { name: "En racha", icon: "🔥" },
  giant_killer: { name: "Matagigantes", icon: "🪓" },
  dream_team: { name: "Pareja de oro", icon: "🤝" },
  unbeaten_week: { name: "Semana invicta", icon: "🛡️" },
  most_matches: { name: "Incombustible", icon: "🔋" },
};

export const PODIUM_MEDALS = ["🥇", "🥈", "🥉"] as const;

/** Names joined in Spanish, alphabetically: «Ana», «Ana y Luis», «Ana, Luis y Marta». */
export function joinNamesSorted(playerIds: readonly PlayerId[], nameOf: (id: PlayerId) => string): string {
  const names = playerIds.map(nameOf).sort((a, b) => a.localeCompare(b, "es"));
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/**
 * The line above the podium. Before the season closes nobody is «Campeón»
 * yet (spec §4.4): the live champion holders «van primero».
 */
export function championLine(
  championIds: readonly PlayerId[],
  status: SeasonStatus,
  nameOf: (id: PlayerId) => string,
): string {
  const names = joinNamesSorted(championIds, nameOf);
  if (status !== "closed") {
    if (championIds.length === 0) return `Nadie llega aún a ${SEASON_MIN_MATCHES} partidos para el título`;
    return championIds.length === 1 ? `Va primero: ${names}` : `Van primeros: ${names}`;
  }
  if (championIds.length === 0) return "Sin campeón esta temporada";
  return championIds.length === 1 ? `Campeón: ${names}` : `Campeones (empate): ${names}`;
}

export interface PodiumPlace {
  rank: number;
  /** Podium award holders on this rank; empty when the place is vacant («Desierto»). */
  playerIds: PlayerId[];
}

/**
 * The podium places of a table (spec §4.7): every rank 1–3 the table has
 * (a shared rank once), each with its podium award holders. A ranked player
 * below the match minimum leaves their place vacant and nobody is promoted.
 */
export function seasonPodium(
  standings: readonly SeasonStanding[],
  awards: readonly SeasonAward[],
  nameOf?: (id: PlayerId) => string,
): PodiumPlace[] {
  const ranks = [...new Set(standings.map((s) => s.rank))].filter((rank) => rank <= 3).sort((a, b) => a - b);
  const byName = (a: PlayerId, b: PlayerId) =>
    nameOf ? nameOf(a).localeCompare(nameOf(b), "es") : a < b ? -1 : a > b ? 1 : 0;
  return ranks.map((rank) => ({
    rank,
    playerIds: awards
      .filter((a) => a.award === "podium" && a.evidence.rank === rank)
      .map((a) => a.playerId)
      .sort(byName),
  }));
}

const percent = (value: number) => `${Math.round(value * 100)} %`;
const decimal = (value: number) => value.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const matchesWord = (n: number) => `${n} ${n === 1 ? "partido" : "partidos"}`;

/** Why the holder has the award, in words (spec §4.7: «Luis · 68%», «Ana · +84 Elo»). */
export function awardEvidenceText(award: SeasonAward, nameOf: (id: PlayerId) => string): string {
  switch (award.award) {
    case "champion":
    case "podium":
      return `${award.evidence.points} pts · ${matchesWord(award.evidence.matches)}`;
    case "most_matches":
      return matchesWord(award.evidence.matches);
    case "best_win_rate": {
      const { wins, matches } = award.evidence;
      return `${percent(wins / matches)} de victorias · ${wins} de ${matches}`;
    }
    case "most_improved": {
      const { gain, ratingBefore, ratingAfter } = award.evidence;
      return `+${decimal(gain)} de nivel Elo · de ${shownElo(ratingBefore)} a ${shownElo(ratingAfter)}`;
    }
    case "on_fire":
      return `${award.evidence.streak} victorias seguidas`;
    case "giant_killer":
      return `Ganó con un ${percent(award.evidence.expected)} de opciones`;
    case "dream_team": {
      const parts = award.evidence.partners.map(
        (p) => `${p.wins} ${p.wins === 1 ? "victoria" : "victorias"} en ${matchesWord(p.matches)} juntos`,
      );
      if (parts.length === 1) return parts[0];
      return award.evidence.partners.map((p, i) => `Con ${nameOf(p.partnerId)}: ${parts[i]}`).join(" · ");
    }
    case "unbeaten_week": {
      const { matches } = award.evidence;
      return `Semana del ${formatLocalDay(award.weekStart!)} · ${matches} de ${matches} ganados`;
    }
  }
}

const VACANT_REASON: Record<SeasonAwardType, { final: string; live: string }> = {
  champion: {
    final: `nadie llegó a ${SEASON_AWARD_RULES.champion.minMatches} partidos`,
    live: `hacen falta ${SEASON_AWARD_RULES.champion.minMatches} partidos`,
  },
  podium: {
    final: `nadie llegó a ${SEASON_AWARD_RULES.podium.minMatches} partidos`,
    live: `hacen falta ${SEASON_AWARD_RULES.podium.minMatches} partidos`,
  },
  most_improved: {
    final: `nadie subió de nivel con ${SEASON_AWARD_RULES.most_improved.minMatches} partidos o más`,
    live: `hacen falta ${SEASON_AWARD_RULES.most_improved.minMatches} partidos y subir de nivel`,
  },
  best_win_rate: {
    final: `nadie llegó a ${SEASON_AWARD_RULES.best_win_rate.minMatches} partidos`,
    live: `hacen falta ${SEASON_AWARD_RULES.best_win_rate.minMatches} partidos`,
  },
  on_fire: {
    final: `nadie encadenó ${SEASON_AWARD_RULES.on_fire.minStreak} victorias`,
    live: `hacen falta ${SEASON_AWARD_RULES.on_fire.minStreak} victorias seguidas`,
  },
  giant_killer: {
    final: "ninguna victoria contra pronóstico",
    live: "hace falta ganar contra pronóstico, sin jugadores en calibración",
  },
  dream_team: {
    final: `ninguna pareja ganó en ${SEASON_AWARD_RULES.dream_team.minMatchesTogether} partidos juntos`,
    live: `hacen falta ${SEASON_AWARD_RULES.dream_team.minMatchesTogether} partidos juntos con alguna victoria`,
  },
  unbeaten_week: {
    final: `nadie ganó sus ${SEASON_AWARD_RULES.unbeaten_week.minMatches} o más partidos de una semana`,
    live: `hay que ganar todos los partidos de una semana, con ${SEASON_AWARD_RULES.unbeaten_week.minMatches} como mínimo`,
  },
  most_matches: { final: "sin partidos", live: "sin partidos" },
};

/** A vacant award: «Desierto: …» once final, «Aún nadie: …» while in play. */
export function vacantAwardText(award: SeasonAwardType, final: boolean): string {
  return final ? `Desierto: ${VACANT_REASON[award].final}` : `Aún nadie: ${VACANT_REASON[award].live}`;
}

/** Under a podium with a vacant place: nobody below is promoted (spec §4.7). */
export function vacantPlaceNote(final: boolean): string {
  const min = SEASON_AWARD_RULES.podium.minMatches;
  return final
    ? `Desierto: quien ocupa ese puesto no llegó a ${min} partidos, y nadie sube en su lugar.`
    : `Sin ocupar: quien ocupa ese puesto aún no llega a ${min} partidos.`;
}

/** `retroactive.label` (spec §2), in the group's timezone. */
export function retroactiveLabel(instant: string, timeZone: string): string {
  return `Otorgado con carácter retroactivo el ${formatSeasonDate(instant, timeZone)}`;
}

export interface AwardHolder {
  /** One player, or the two partners of a Dream Team pair. */
  playerIds: PlayerId[];
  /** The award to explain (for a pair: one partner's, with only that pair). */
  award: SeasonAward;
}

export interface AwardGroup {
  award: SeasonAwardType;
  /** Empty when nobody holds it (vacant). */
  holders: AwardHolder[];
}

/**
 * A quarter's awards by type, in display order, with every type listed (an
 * empty `holders` is vacant). A Dream Team pair is one holder, not two.
 */
export function awardGroups(
  awards: readonly SeasonAward[],
  { exclude = [] }: { exclude?: readonly SeasonAwardType[] } = {},
): AwardGroup[] {
  const sorted = [...awards].sort(compareSeasonAwards);
  return SEASON_AWARD_TYPES.filter((type) => !exclude.includes(type)).map((type) => {
    const holders: AwardHolder[] = [];
    const pairs = new Set<string>();
    for (const award of sorted) {
      if (award.award !== type) continue;
      if (award.award !== "dream_team") {
        holders.push({ playerIds: [award.playerId], award });
        continue;
      }
      for (const partner of award.evidence.partners) {
        const key = [award.playerId, partner.partnerId].sort().join(":");
        if (pairs.has(key)) continue;
        pairs.add(key);
        holders.push({
          playerIds: [award.playerId, partner.partnerId].sort(),
          award: { ...award, evidence: { partners: [partner] } },
        });
      }
    }
    return { award: type, holders };
  });
}

/** Award types whose holders (who, and for which week) differ between two versions. */
export function changedAwards(before: readonly SeasonAward[], after: readonly SeasonAward[]): Set<SeasonAwardType> {
  const holders = (awards: readonly SeasonAward[], type: SeasonAwardType) =>
    awards.filter((a) => a.award === type).map((a) => `${a.playerId}:${a.weekStart ?? ""}`).sort().join(",");
  return new Set(SEASON_AWARD_TYPES.filter((type) => holders(before, type) !== holders(after, type)));
}

export interface HallOfFameEntry {
  playerId: PlayerId;
  /** Seasons won (champion, co-champions included). */
  titles: number;
  /** Every other trophy: podiums and the rest of the catalog, each unbeaten week once. */
  trophies: number;
  counts: Partial<Record<SeasonAwardType, number>>;
  /** Season keys of the titles, oldest first. */
  titleSeasons: string[];
}

/**
 * «Salón de la fama» (spec §4.8): trophy counts per player across finalized
 * seasons (pass each closed season's latest snapshot), sorted by titles, then
 * trophies, then name. Only what people won; never a «worst» list.
 */
export function buildHallOfFame(
  seasons: readonly { season: string; awards: readonly Pick<SeasonAward, "award" | "playerId">[] }[],
  nameOf: (id: PlayerId) => string,
): HallOfFameEntry[] {
  const entries = new Map<PlayerId, HallOfFameEntry>();
  for (const { season, awards } of [...seasons].sort((a, b) => (a.season < b.season ? -1 : 1))) {
    for (const { award, playerId } of awards) {
      let entry = entries.get(playerId);
      if (!entry) entries.set(playerId, (entry = { playerId, titles: 0, trophies: 0, counts: {}, titleSeasons: [] }));
      entry.counts[award] = (entry.counts[award] ?? 0) + 1;
      if (award === "champion") {
        entry.titles++;
        entry.titleSeasons.push(season);
      } else entry.trophies++;
    }
  }
  return [...entries.values()].sort(
    (a, b) => b.titles - a.titles || b.trophies - a.trophies || nameOf(a.playerId).localeCompare(nameOf(b.playerId), "es"),
  );
}

/**
 * A link to a season's recap. It carries only the group id and the season:
 * opening it needs a signed-in member of that group (RLS), so sharing it
 * reveals no names or results.
 */
export function seasonShareLink(origin: string, groupId: string, season: string): string {
  return `${origin}${seasonLinkPath(groupId, season)}`;
}

/** The in-app path of a season's recap (see seasonShareLink). */
export function seasonLinkPath(groupId: string, season: string): string {
  return `/stats?${new URLSearchParams({ grupo: groupId, temporada: season })}`;
}

/** A season key from a link («2026-Q3»), or null when it is not one. */
export function parseSeasonParam(value: string | null | undefined): string | null {
  return value && /^\d{4}-Q[1-4]$/.test(value) ? value : null;
}
