// How seasonal awards, season recaps and the Hall of Fame read on screen
// (MAR-242). Names and copy follow plans/seasons-elo-ux.md §2 and §4.7–4.9;
// the award rules are in season-awards.ts. Shared by web, native (MAR-244)
// and MCP (MAR-245), so the wording stays identical.

import {
  SEASON_AWARD_RULES,
  SEASON_AWARD_TYPES,
  getSeasonAwardProgress,
  type SeasonAward,
  type SeasonAwardType,
} from "./season-awards";
import { shownElo } from "./elo-display";
import { correctedOnLabel, formatLocalDay, joinNames, plural, retroactiveLabel } from "./season-copy";
import { SEASON_MIN_MATCHES, type SeasonStanding } from "./seasons";
import type { SeasonStatus } from "./season-lifecycle";
import { canonicalPairIds, canonicalPairKey } from "./stats";
import type { PlayerId } from "./types";

type NameOf = (id: PlayerId) => string;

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

/** Fixed recap copy (MAR-242), next to the spec's keys in season-copy. */
export const RECAP_COPY = {
  podium: { final: "Podio final", provisional: "Podio provisional" },
  vacantPlace: { final: "Desierto", provisional: "Sin ocupar" },
  awards: { final: "Trofeos", live: "Logros de la temporada" },
  liveChip: "en juego",
  liveExplainer: "Pueden cambiar de manos hasta que se cierre la temporada. Al cerrarla se convierten en trofeos.",
  holderNow: "Ahora mismo:",
  weekState: { final: "Conseguido", live: "En juego" },
  notFinalYet: "El resumen final de esta temporada aún no está listo. Vuelve a cargar en un momento.",
  share: "Compartir resumen",
  shareCopied: "Enlace copiado. Solo lo abren los miembros del grupo.",
  historyLink: "Campeones y salón de la fama",
  hallOfFame: "Salón de la fama",
  championsBySeason: "Campeones por temporada",
  noTrophiesYet: "Nadie ha ganado trofeos todavía.",
} as const;

const collator = new Intl.Collator("es");
const byName = (nameOf: NameOf) => (a: PlayerId, b: PlayerId) => collator.compare(nameOf(a), nameOf(b));

/** Names joined in Spanish, alphabetically: «Ana», «Ana y Luis», «Ana, Luis y Marta». */
export function joinNamesSorted(playerIds: readonly PlayerId[], nameOf: NameOf): string {
  return joinNames(playerIds.map(nameOf).sort(collator.compare));
}

/** «52 partidos · 9 jugadores». */
export const seasonRecapLine = (matches: number, players: number) =>
  `${plural(matches, "partido", "partidos")} · ${plural(players, "jugador", "jugadores")}`;

/**
 * The line above the podium. Before the season closes nobody is «Campeón»
 * yet (spec §4.4): the live champion holders «van primero».
 */
export function championLine(championIds: readonly PlayerId[], status: SeasonStatus, nameOf: NameOf): string {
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
  /** Podium award holders on this rank, by name; empty when the place is vacant («Desierto»). */
  playerIds: PlayerId[];
  /** The holders' points; null when vacant. */
  points: number | null;
}

/**
 * The podium places of a table (spec §4.7): every rank 1–3 the table has
 * (a shared rank once), each with its podium award holders. A ranked player
 * below the match minimum leaves their place vacant and nobody is promoted.
 */
export function seasonPodium(
  standings: readonly SeasonStanding[],
  awards: readonly SeasonAward[],
  nameOf: NameOf,
): PodiumPlace[] {
  const ranks = [...new Set(standings.map((s) => s.rank))].filter((rank) => rank <= 3).sort((a, b) => a - b);
  return ranks.map((rank) => {
    const holders = awards.filter(
      (a): a is Extract<SeasonAward, { award: "podium" }> => a.award === "podium" && a.evidence.rank === rank,
    );
    return {
      rank,
      playerIds: holders.map((a) => a.playerId).sort(byName(nameOf)),
      points: holders[0]?.evidence.points ?? null,
    };
  });
}

const percent = (value: number) => `${Math.round(value * 100)} %`;
const decimal = (value: number) => value.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const matchesWord = (n: number) => plural(n, "partido", "partidos");

/** Why the holder has the award, in words (spec §4.7: «Luis · 68%», «Ana · +84 Elo»). */
export function awardEvidenceText(award: SeasonAward, nameOf: NameOf): string {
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
        (p) => `${plural(p.wins, "victoria", "victorias")} en ${matchesWord(p.matches)} juntos`,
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

const minMatchesReason = (min: number) => ({ final: `nadie llegó a ${min} partidos`, live: `hacen falta ${min} partidos` });

const VACANT_REASON: Record<SeasonAwardType, { final: string; live: string }> = {
  champion: minMatchesReason(SEASON_AWARD_RULES.champion.minMatches),
  podium: minMatchesReason(SEASON_AWARD_RULES.podium.minMatches),
  best_win_rate: minMatchesReason(SEASON_AWARD_RULES.best_win_rate.minMatches),
  most_improved: {
    final: `nadie subió de nivel con ${SEASON_AWARD_RULES.most_improved.minMatches} partidos o más`,
    live: `hacen falta ${SEASON_AWARD_RULES.most_improved.minMatches} partidos y subir de nivel`,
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

/**
 * The viewer's way to the trophies with a match minimum («Tú», spec §4.2):
 * one line per minimum not met yet. Champion and podium share theirs, so it
 * is said once.
 */
export function awardProgressLines(standing: Pick<SeasonStanding, "matches">): { award: SeasonAwardType; text: string }[] {
  return getSeasonAwardProgress(standing)
    .filter((progress) => !progress.met && progress.award !== "podium")
    .map((progress) => ({
      award: progress.award,
      text: `${AWARD_LABEL[progress.award].name}: llevas ${progress.matches} de ${progress.required} partidos`,
    }));
}

export interface AwardHolder {
  /** One player, or the two partners of a Dream Team pair. */
  playerIds: PlayerId[];
  /** The award to explain (for a pair: one partner's, with only that pair). */
  award: SeasonAward;
}

export interface AwardGroup {
  award: SeasonAwardType;
  /** By name, then week; empty when nobody holds it (vacant). */
  holders: AwardHolder[];
}

/**
 * A quarter's awards by type, in display order, with every type listed (an
 * empty `holders` is vacant). A Dream Team pair is one holder, not two.
 */
export function awardGroups(awards: readonly SeasonAward[], nameOf: NameOf): AwardGroup[] {
  return SEASON_AWARD_TYPES.map((type) => {
    const holders: (AwardHolder & { label: string })[] = [];
    const pairs = new Set<string>();
    for (const award of awards) {
      if (award.award !== type) continue;
      if (award.award !== "dream_team") {
        holders.push({ playerIds: [award.playerId], award, label: nameOf(award.playerId) });
        continue;
      }
      for (const partner of award.evidence.partners) {
        const key = canonicalPairKey(award.playerId, partner.partnerId);
        if (pairs.has(key)) continue;
        pairs.add(key);
        const playerIds = canonicalPairIds(award.playerId, partner.partnerId);
        holders.push({
          playerIds,
          award: { ...award, evidence: { partners: [partner] } },
          label: joinNamesSorted(playerIds, nameOf),
        });
      }
    }
    holders.sort(
      (a, b) => collator.compare(a.label, b.label) || (a.award.weekStart ?? "").localeCompare(b.award.weekStart ?? ""),
    );
    return { award: type, holders: holders.map(({ playerIds, award }) => ({ playerIds, award })) };
  });
}

/** A holder as it is shown: with its podium place and its partners. */
function holderKey(award: SeasonAward): string {
  const detail =
    award.award === "podium" ? award.evidence.rank
    : award.award === "dream_team" ? award.evidence.partners.map((p) => p.partnerId).sort().join("+")
    : "";
  return `${award.playerId}:${award.weekStart ?? ""}:${detail}`;
}

/** Award types whose holders (who, which week, podium place, partners) differ between two versions. */
export function changedAwards(before: readonly SeasonAward[], after: readonly SeasonAward[]): Set<SeasonAwardType> {
  const holders = (awards: readonly SeasonAward[], type: SeasonAwardType) =>
    awards.filter((a) => a.award === type).map(holderKey).sort().join(",");
  return new Set(SEASON_AWARD_TYPES.filter((type) => holders(before, type) !== holders(after, type)));
}

/**
 * The awards a correction changed, from a season's snapshot versions (oldest
 * first), each with when the last version that changed its holders was taken.
 * A correction back to the original holders is still a correction.
 */
export function correctedAwards(
  versions: readonly { awards: readonly SeasonAward[]; takenAt: string }[],
): Map<SeasonAwardType, string> {
  const corrected = new Map<SeasonAwardType, string>();
  versions.slice(1).forEach((version, i) => {
    for (const type of changedAwards(versions[i].awards, version.awards)) corrected.set(type, version.takenAt);
  });
  return corrected;
}

/**
 * «Semana invicta» weeks a correction changed (who held the week), each with
 * when the last version that changed it was taken: a card can hold several
 * weeks corrected on different days.
 */
export function correctedWeeks(
  versions: readonly { awards: readonly SeasonAward[]; takenAt: string }[],
): Map<string, string> {
  const holders = (awards: readonly SeasonAward[], week: string) =>
    awards.filter((a) => a.award === "unbeaten_week" && a.weekStart === week).map((a) => a.playerId).sort().join(",");
  const corrected = new Map<string, string>();
  versions.slice(1).forEach((version, i) => {
    const weeks = new Set(
      [...versions[i].awards, ...version.awards].flatMap((a) => (a.award === "unbeaten_week" && a.weekStart ? [a.weekStart] : [])),
    );
    for (const week of weeks) {
      if (holders(versions[i].awards, week) !== holders(version.awards, week)) corrected.set(week, version.takenAt);
    }
  });
  return corrected;
}

export interface SeasonAwardNotes {
  /** «Corregido el …» for each award type a correction changed. */
  correctedNotes: Map<SeasonAwardType, string>;
  /** «Corregido el …» for each corrected unbeaten week, by its Monday. */
  correctedWeekNotes: Map<string, string>;
  /** «Otorgado con carácter retroactivo el …» for a backfilled season (spec §4.5). */
  retroactiveNote: string | null;
  /** The podium card's notes: retroactive, then the latest champion or podium correction. */
  podiumNotes: string[];
}

/**
 * A closed season's correction and retroactive notes, from its snapshot
 * versions (oldest first), dated in the group's timezone. Empty when the
 * season has no final snapshot (`final` false): live awards are never
 * "corrected".
 */
export function seasonAwardNotes(
  versions: readonly { kind: string; takenAt: string; awards: readonly SeasonAward[] }[],
  final: boolean,
  timeZone: string,
): SeasonAwardNotes {
  if (!final || versions.length === 0)
    return { correctedNotes: new Map(), correctedWeekNotes: new Map(), retroactiveNote: null, podiumNotes: [] };
  const corrections = correctedAwards(versions);
  const label = (at: string) => correctedOnLabel(at, timeZone);
  const podiumCorrectedAt = [corrections.get("champion"), corrections.get("podium")]
    .filter((at): at is string => at !== undefined)
    .sort()
    .pop();
  const retroactiveNote = versions[0].kind === "retroactive" ? retroactiveLabel(versions[0].takenAt, timeZone) : null;
  return {
    correctedNotes: new Map([...corrections].map(([type, at]) => [type, label(at)])),
    correctedWeekNotes: new Map([...correctedWeeks(versions)].map(([week, at]) => [week, label(at)])),
    retroactiveNote,
    podiumNotes: [retroactiveNote, podiumCorrectedAt ? label(podiumCorrectedAt) : null].filter(
      (note): note is string => note !== null,
    ),
  };
}

/**
 * Each season's current result: its latest snapshot version (MAR-240), newest
 * season first. Snapshots are never rewritten; a correction adds a version.
 */
export function latestVersions<T extends { season: string; version: number }>(snapshots: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const snapshot of snapshots) {
    const current = latest.get(snapshot.season);
    if (!current || snapshot.version > current.version) latest.set(snapshot.season, snapshot);
  }
  return [...latest.values()].sort((a, b) => (a.season < b.season ? 1 : -1));
}

export interface HallOfFameEntry {
  playerId: PlayerId;
  /** Seasons won (champion, co-champions included). */
  titles: number;
  /** Every other trophy: podiums and the rest of the catalog, each unbeaten week once. */
  trophies: number;
  counts: Partial<Record<SeasonAwardType, number>>;
}

/**
 * «Salón de la fama» (spec §4.8): trophy counts per player across finalized
 * seasons (latestVersions of the snapshots), sorted by titles, then trophies,
 * then name. Only what people won; never a «worst» list.
 */
export function buildHallOfFame(
  seasons: readonly { awards: readonly Pick<SeasonAward, "award" | "playerId">[] }[],
  nameOf: NameOf,
): HallOfFameEntry[] {
  const entries = new Map<PlayerId, HallOfFameEntry>();
  for (const { award, playerId } of seasons.flatMap((season) => season.awards)) {
    let entry = entries.get(playerId);
    if (!entry) entries.set(playerId, (entry = { playerId, titles: 0, trophies: 0, counts: {} }));
    entry.counts[award] = (entry.counts[award] ?? 0) + 1;
    if (award === "champion") entry.titles++;
    else entry.trophies++;
  }
  return [...entries.values()].sort(
    (a, b) => b.titles - a.titles || b.trophies - a.trophies || byName(nameOf)(a.playerId, b.playerId),
  );
}

/**
 * The path of a season's recap, the link people share. It carries only the
 * group id and the season: opening it needs a signed-in member of that group
 * (RLS), so it reveals no names or results. Native clients (MAR-244) should
 * open this same URL.
 */
export function seasonLinkPath(groupId: string, season: string): string {
  return `/stats?${new URLSearchParams({ grupo: groupId, temporada: season })}`;
}

/**
 * The link «Compartir resumen» shares. On a phone with the app installed it
 * opens the season there (Universal Links and App Links claim only this path,
 * so other web links stay in the browser); on the web it redirects to
 * seasonLinkPath.
 */
export function seasonSharePath(groupId: string, season: string): string {
  return `/temporada?${new URLSearchParams({ grupo: groupId, temporada: season })}`;
}

/** A season key from a link («2026-Q3»), or null when it is not one. */
export function parseSeasonParam(value: string | null | undefined): string | null {
  return value && /^\d{4}-Q[1-4]$/.test(value) ? value : null;
}
