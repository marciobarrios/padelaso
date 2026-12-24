// How seasonal awards, season recaps and the Hall of Fame read on screen
// (MAR-242). Names and copy follow plans/seasons-elo-ux.md §2 and §4.7–4.9;
// the award rules are in season-awards.ts. Shared by web, native (MAR-244)
// and MCP (MAR-245). The wording lives in the shared catalog's `awards`
// namespace: these functions return messages (MAR-318). Functions that sort
// names or write dates take the reader's language.

import {
  SEASON_AWARD_RULES,
  SEASON_AWARD_TYPES,
  getSeasonAwardProgress,
  type SeasonAward,
  type SeasonAwardType,
} from "./season-awards";
import { shownElo } from "./elo-display";
import { message, messageKeyOf, type Message, type MessageValue } from "./message";
import { correctedOnLabel, formatLocalDay, joinNames, retroactiveLabel } from "./season-copy";
import { SEASON_MIN_MATCHES, type SeasonStanding } from "./seasons";
import type { SeasonStatus } from "./season-lifecycle";
import { canonicalPairIds, canonicalPairKey } from "./stats";
import type { PlayerId } from "./types";

type NameOf = (id: PlayerId) => string;

/** An award's name: «Campeón de la temporada». */
export const awardName = (award: SeasonAwardType): Message => message(`awards.names.${messageKeyOf(award)}`);

/** Award names and icons (spec §2). Icons are decoration: always show the name too. */
export const AWARD_LABEL: Record<SeasonAwardType, { name: Message; icon: string }> = {
  champion: { name: awardName("champion"), icon: "🏆" },
  podium: { name: awardName("podium"), icon: "🥇" },
  most_improved: { name: awardName("most_improved"), icon: "📈" },
  best_win_rate: { name: awardName("best_win_rate"), icon: "🎯" },
  on_fire: { name: awardName("on_fire"), icon: "🔥" },
  giant_killer: { name: awardName("giant_killer"), icon: "🪓" },
  dream_team: { name: awardName("dream_team"), icon: "🤝" },
  unbeaten_week: { name: awardName("unbeaten_week"), icon: "🛡️" },
  most_matches: { name: awardName("most_matches"), icon: "🔋" },
  challenge_met: { name: awardName("challenge_met"), icon: "🙌" },
};

export const PODIUM_MEDALS = ["🥇", "🥈", "🥉"] as const;

// One collator per language: building one loads its collation data.
const collators = new Map<string, Intl.Collator>();
function collatorFor(locale: string) {
  let collator = collators.get(locale);
  if (!collator) collators.set(locale, (collator = new Intl.Collator(locale)));
  return collator;
}

const byName = (nameOf: NameOf, locale: string) => {
  const collator = collatorFor(locale);
  return (a: PlayerId, b: PlayerId) => collator.compare(nameOf(a), nameOf(b));
};

/** Names in `locale`'s alphabetical order: «Ana», «Ana y Luis», «Ana, Luis y Marta». */
export function joinNamesSorted(playerIds: readonly PlayerId[], nameOf: NameOf, locale: string): MessageValue {
  return joinNames(playerIds.map(nameOf).sort(collatorFor(locale).compare));
}

/** «52 partidos · 9 jugadores». */
export const seasonRecapLine = (matches: number, players: number) => message("awards.recapLine", { matches, players });

/**
 * The line above the podium. Before the season closes nobody is «Campeón»
 * yet (spec §4.4): the live champion holders «van primero».
 */
export function championLine(championIds: readonly PlayerId[], status: SeasonStatus, nameOf: NameOf, locale: string): Message {
  const names = joinNamesSorted(championIds, nameOf, locale);
  if (status !== "closed") {
    if (championIds.length === 0) return message("awards.championLine.nobodyYet", { matches: SEASON_MIN_MATCHES });
    return message(championIds.length === 1 ? "awards.championLine.leader" : "awards.championLine.leaders", { names });
  }
  if (championIds.length === 0) return message("awards.championLine.none");
  return message(championIds.length === 1 ? "awards.championLine.champion" : "awards.championLine.champions", { names });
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
  locale: string,
): PodiumPlace[] {
  const ranks = [...new Set(standings.map((s) => s.rank))].filter((rank) => rank <= 3).sort((a, b) => a - b);
  return ranks.map((rank) => {
    const holders = awards.filter(
      (a): a is Extract<SeasonAward, { award: "podium" }> => a.award === "podium" && a.evidence.rank === rank,
    );
    return {
      rank,
      playerIds: holders.map((a) => a.playerId).sort(byName(nameOf, locale)),
      points: holders[0]?.evidence.points ?? null,
    };
  });
}

/** Why the holder has the award, in words (spec §4.7: «Luis · 68%», «Ana · +84 Elo»). */
export function awardEvidenceText(award: SeasonAward, nameOf: NameOf, locale: string): Message {
  switch (award.award) {
    case "champion":
    case "podium":
      return message("awards.evidence.points", { points: award.evidence.points, matches: award.evidence.matches });
    case "challenge_met":
      return message("awards.evidence.challenge", { goal: award.evidence.goal });
    case "most_matches":
      return message("awards.evidence.matches", { matches: award.evidence.matches });
    case "best_win_rate": {
      const { wins, matches } = award.evidence;
      return message("awards.evidence.winRate", { percent: Math.round((wins / matches) * 100), wins, matches });
    }
    case "most_improved": {
      const { gain, ratingBefore, ratingAfter } = award.evidence;
      return message("awards.evidence.improved", {
        gain: gain.toLocaleString(locale, { maximumFractionDigits: 1 }),
        from: shownElo(ratingBefore),
        to: shownElo(ratingAfter),
      });
    }
    case "on_fire":
      return message("awards.evidence.streak", { streak: award.evidence.streak });
    case "giant_killer":
      return message("awards.evidence.upset", { percent: Math.round(award.evidence.expected * 100) });
    case "dream_team": {
      const parts = award.evidence.partners.map((p) =>
        message("awards.evidence.together", { wins: p.wins, matches: p.matches }));
      if (parts.length === 1) return parts[0];
      return award.evidence.partners
        .map((p, i) => message("awards.evidence.withPartner", { name: nameOf(p.partnerId), record: parts[i] }))
        .reduce((first, second) => message("awards.evidence.partners", { first, second }));
    }
    case "unbeaten_week": {
      const { matches } = award.evidence;
      return message("awards.evidence.unbeatenWeek", { week: formatLocalDay(award.weekStart!, locale), matches });
    }
  }
}

/** Why an award is vacant, once final and while in play; the values its messages need. */
const VACANT_VALUES: Record<SeasonAwardType, Record<string, number>> = {
  champion: { matches: SEASON_AWARD_RULES.champion.minMatches },
  podium: { matches: SEASON_AWARD_RULES.podium.minMatches },
  best_win_rate: { matches: SEASON_AWARD_RULES.best_win_rate.minMatches },
  most_improved: { matches: SEASON_AWARD_RULES.most_improved.minMatches },
  on_fire: { streak: SEASON_AWARD_RULES.on_fire.minStreak },
  giant_killer: {},
  dream_team: { matches: SEASON_AWARD_RULES.dream_team.minMatchesTogether },
  unbeaten_week: { matches: SEASON_AWARD_RULES.unbeaten_week.minMatches },
  most_matches: {},
  challenge_met: {},
};

/** A vacant award: «Desierto: …» once final, «Aún nadie: …» while in play. */
export function vacantAwardText(award: SeasonAwardType, final: boolean): Message {
  const state = final ? "final" : "live";
  const reason = message(`awards.vacantReason.${messageKeyOf(award)}.${state}`, VACANT_VALUES[award]);
  return message(`awards.vacant.${state}`, { reason });
}

/** Under a podium with a vacant place: nobody below is promoted (spec §4.7). */
export function vacantPlaceNote(final: boolean): Message {
  return message(final ? "awards.vacantPlaceNote.final" : "awards.vacantPlaceNote.live", {
    matches: SEASON_AWARD_RULES.podium.minMatches,
  });
}

/**
 * The viewer's way to the trophies with a match minimum («Tú», spec §4.2):
 * one line per minimum not met yet. Champion and podium share theirs, so it
 * is said once.
 */
export function awardProgressLines(standing: Pick<SeasonStanding, "matches">): { award: SeasonAwardType; text: Message }[] {
  return getSeasonAwardProgress(standing)
    .filter((progress) => !progress.met && progress.award !== "podium")
    .map((progress) => ({
      award: progress.award,
      text: message("awards.progress", {
        award: awardName(progress.award),
        matches: progress.matches,
        required: progress.required,
      }),
    }));
}

export interface AwardHolder {
  /** One player, the two partners of a Dream Team pair, or everyone who met the challenge. */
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
 * empty `holders` is vacant). A Dream Team pair is one holder, not two, and
 * everyone who met the season's challenge is one holder together. The challenge award is left out when nobody holds it, unless `hasChallenge`:
 * seasons that ended before challenges existed (MAR-778) had none to meet.
 */
export function awardGroups(
  awards: readonly SeasonAward[],
  nameOf: NameOf,
  locale: string,
  hasChallenge = false,
): AwardGroup[] {
  const collator = collatorFor(locale);
  const types = SEASON_AWARD_TYPES.filter(
    (type) => type !== "challenge_met" || hasChallenge || awards.some((award) => award.award === type),
  );
  return types.map((type) => {
    // Sorted by name; a pair by its names in alphabetical order.
    const holders: (AwardHolder & { label: string })[] = [];
    const pairs = new Set<string>();
    for (const award of awards) {
      if (award.award !== type) continue;
      if (award.award === "challenge_met") {
        if (holders[0]) holders[0].playerIds.push(award.playerId);
        else holders.push({ playerIds: [award.playerId], award, label: "" });
        continue;
      }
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
          label: playerIds.map(nameOf).sort(collator.compare).join(" "),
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
  correctedNotes: Map<SeasonAwardType, Message>;
  /** «Corregido el …» for each corrected unbeaten week, by its Monday. */
  correctedWeekNotes: Map<string, Message>;
  /** «Otorgado con carácter retroactivo el …» for a backfilled season (spec §4.5). */
  retroactiveNote: Message | null;
  /** The podium card's notes: retroactive, then the latest champion or podium correction. */
  podiumNotes: Message[];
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
  locale: string,
): SeasonAwardNotes {
  if (!final || versions.length === 0)
    return { correctedNotes: new Map(), correctedWeekNotes: new Map(), retroactiveNote: null, podiumNotes: [] };
  const corrections = correctedAwards(versions);
  const label = (at: string) => correctedOnLabel(at, timeZone, locale);
  const podiumCorrectedAt = [corrections.get("champion"), corrections.get("podium")]
    .filter((at): at is string => at !== undefined)
    .sort()
    .pop();
  const retroactiveNote = versions[0].kind === "retroactive" ? retroactiveLabel(versions[0].takenAt, timeZone, locale) : null;
  return {
    correctedNotes: new Map([...corrections].map(([type, at]) => [type, label(at)])),
    correctedWeekNotes: new Map([...correctedWeeks(versions)].map(([week, at]) => [week, label(at)])),
    retroactiveNote,
    podiumNotes: [retroactiveNote, podiumCorrectedAt ? label(podiumCorrectedAt) : null].filter(
      (note): note is Message => note !== null,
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
  locale: string,
): HallOfFameEntry[] {
  const entries = new Map<PlayerId, HallOfFameEntry>();
  for (const { award, playerId } of seasons.flatMap((season) => season.awards)) {
    let entry = entries.get(playerId);
    if (!entry) entries.set(playerId, (entry = { playerId, titles: 0, trophies: 0, counts: {} }));
    entry.counts[award] = (entry.counts[award] ?? 0) + 1;
    if (award === "champion") entry.titles++;
    else entry.trophies++;
  }
  const compareNames = byName(nameOf, locale);
  return [...entries.values()].sort(
    (a, b) => b.titles - a.titles || b.trophies - a.trophies || compareNames(a.playerId, b.playerId),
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
