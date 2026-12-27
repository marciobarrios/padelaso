// How seasons read on screen (MAR-236 §2), shared by web, native (MAR-244)
// and MCP (MAR-245). The domain returns messages (keys and values, MAR-318);
// the wording lives in the shared catalog, in the `seasons` namespace. Elo
// wording is in the `elo` namespace (elo-display).
import type { GroupSeason, SeasonStatus } from "./season-lifecycle";
import { message, type Message, type MessageValue } from "./message";
import { getLocalDate, type NextPosition, type SeasonStanding } from "./seasons";

/** «En curso», «En cierre», «Cerrada». */
export const seasonStatusLabel = (status: SeasonStatus): Message => message(`seasons.status.${status}`);

/** The picker button's spoken label: «Temporada T4 2026, En curso. Cambiar temporada». */
export const seasonPickerLabel = (season: Pick<GroupSeason, "year" | "quarter" | "status">) =>
  message("seasons.pickerLabel", { season: seasonName(season), status: seasonStatusLabel(season.status) });

/** The standings heading: provisional while the season is closing, final once snapshotted. */
export function standingsHeading(status: SeasonStatus, final: boolean): Message {
  if (status === "closing") return message("seasons.standingsHeading.provisional");
  return message(final ? "seasons.standingsHeading.final" : "seasons.standingsHeading.current");
}

/** «T4 2026». */
export const seasonShortName = (season: Pick<GroupSeason, "year" | "quarter">) =>
  message("seasons.shortName", { quarter: season.quarter, year: season.year });

/** «Temporada T4 2026». */
export const seasonName = (season: Pick<GroupSeason, "year" | "quarter">) =>
  message("seasons.name", { season: seasonShortName(season) });

/** «3.º». */
export const ordinal = (rank: number) => message("seasons.ordinal", { rank });

/** «+12», «−8» (a real minus sign), «0». */
export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";
}

/** «7 de enero» in `locale`, in the group's timezone. */
function formatSeasonDate(instant: string | Date, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone }).format(new Date(instant));
}

/** «7 de enero» in `locale` for a local calendar day (YYYY-MM-DD), whatever the viewer's zone. */
export function formatLocalDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/** «7 de enero» in `locale`: the last day matches still count, the day before the season closes. */
export const seasonLastDay = (season: Pick<GroupSeason, "closesAt" | "timezone">, locale: string): string =>
  formatSeasonDate(new Date(new Date(season.closesAt).getTime() - 1), season.timezone, locale);

/** «La temporada T<n> está en cierre hasta el <fecha>…», up to its last day. */
export function graceBanner(season: GroupSeason, locale: string): Message {
  return message("seasons.graceBanner", { season: seasonShortName(season), lastDay: seasonLastDay(season, locale) });
}

/** «Corregido el <fecha>» for a season whose standings changed after it ended (MAR-255); null if never. */
export function correctedLabel(season: Pick<GroupSeason, "correctedAt" | "timezone">, locale: string): Message | null {
  return season.correctedAt ? correctedOnLabel(season.correctedAt, season.timezone, locale) : null;
}

/** `corrected.label`: «Corregido el <fecha>», in the group's timezone. */
export function correctedOnLabel(instant: string | Date, timeZone: string, locale: string): Message {
  return message("seasons.correctedOn", { date: formatSeasonDate(instant, timeZone, locale) });
}

/** `retroactive.label`: «Otorgado con carácter retroactivo el <fecha>», in the group's timezone. */
export function retroactiveLabel(instant: string, timeZone: string, locale: string): Message {
  return message("seasons.retroactiveOn", { date: formatSeasonDate(instant, timeZone, locale) });
}

/** Calendar days left in a season, today included, in its timezone; null once it has ended. */
export function daysLeft(season: Pick<GroupSeason, "endsOn" | "timezone">, now: Date = new Date()): number | null {
  const today = getLocalDate(now, season.timezone);
  if (today > season.endsOn) return null;
  return Math.round((Date.parse(season.endsOn) - Date.parse(today)) / 86_400_000) + 1;
}

/** A list of names: «Ana», «Ana y Luis», «Ana, Luis y Marta». */
export function joinNames(names: readonly string[]): MessageValue {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return message("seasons.namePair", { first: names[0], second: names[1] });
  return message("seasons.nameList", { names: names.slice(0, -1).join(", "), last: names[names.length - 1] });
}

/**
 * The `next.position*` copy for a hint; `nameOf` resolves player names.
 * `viewer` is false when the line is about someone else (the player card):
 * «Va primero» instead of «Vas primero».
 */
export function nextPositionText(
  hint: NextPosition,
  nameOf: (playerId: string) => string,
  viewer = true,
): Message {
  switch (hint.kind) {
    case "leader":
      return message(viewer ? "seasons.next.leader" : "seasons.next.leaderOther");
    case "tied": {
      const others = hint.playerIds.length === 1
        ? nameOf(hint.playerIds[0])
        : message("seasons.next.players", { count: hint.playerIds.length });
      return message(hint.rank === 1 ? "seasons.next.tiedAtTop" : "seasons.next.tied", { others });
    }
    case "tiebreak":
      return message("seasons.next.tiebreak", { names: joinNames(hint.playerIds.map(nameOf)) });
    case "gap":
      return message("seasons.next.gap", { points: hint.points, rank: ordinal(hint.rank) });
  }
}

/** Regions of the time zone database with a name of their own in the catalog. */
const REGIONS = new Set(["Europe", "America", "Africa", "Atlantic", "Pacific", "Indian"]);

/** «Europa/Madrid» for "Europe/Madrid". */
export function timeZoneLabel(timeZone: string): MessageValue {
  const [region, ...rest] = timeZone.split("/");
  const regionName = REGIONS.has(region) ? message(`seasons.regions.${region.toLowerCase()}`) : region.replaceAll("_", " ");
  if (rest.length === 0) return regionName;
  return message("seasons.timeZone", { region: regionName, place: rest.join("/").replaceAll("_", " ") });
}

/** A standings row's movement on the last match day: «▲2» and its spoken form; null when unmoved or new. */
export function rankMovementCopy(delta: number | null | undefined): { text: string; spoken: Message; up: boolean } | null {
  if (delta == null || delta === 0) return null;
  const places = Math.abs(delta);
  return {
    text: `${delta > 0 ? "▲" : "▼"}${places}`,
    spoken: message(delta > 0 ? "seasons.rankUp" : "seasons.rankDown", { places }),
    up: delta > 0,
  };
}

/** «3V 1E 0D · 4 partidos · +5 juegos», plus « · Nivel Elo 1530» when the player has a rating. */
export function standingRecordLine(
  standing: Pick<SeasonStanding, "wins" | "draws" | "losses" | "matches" | "gameDifference">,
  rating?: number,
): Message {
  const record = message("seasons.recordLine", {
    wins: standing.wins,
    draws: standing.draws,
    losses: standing.losses,
    matches: standing.matches,
    games: formatSigned(standing.gameDifference),
  });
  return rating === undefined ? record : message("seasons.recordLineWithElo", { record, rating: Math.round(rating) });
}
