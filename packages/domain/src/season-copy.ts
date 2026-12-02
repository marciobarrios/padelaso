// User-facing season copy (MAR-236 §2), shared by web, native (MAR-244) and
// MCP (MAR-245) so the wording stays identical. Keep it equal to the spec.
// Elo wording lives in ELO_COPY (elo-display).
import type { GroupSeason, SeasonStatus } from "./season-lifecycle";
import type { SeasonAwardType } from "./season-awards";
import { ELO_COPY } from "./elo-display";
import { getLocalDate, type NextPosition, type SeasonStanding } from "./seasons";

export const SEASON_COPY = {
  pointsExplainer: ELO_COPY.pointsExplainer,
  pointsShort: "Victoria 3 · Empate 2 · Derrota 1",
  tiebreakExplainer:
    "Empate a puntos: decide quién tiene más victorias y, después, mejor diferencia de juegos. Si siguen empatados, comparten puesto.",
  highlightsDontCount: "Los momentos destacados y los votos MVP no suman puntos.",
  lowData: "Aún no hay partidos esta temporada. ¡El primero suma puntos para los cuatro!",
  disabledNotice:
    "Las temporadas están desactivadas en este grupo. El nivel Elo y las estadísticas siguen funcionando.",
  settingDescription:
    "Clasificación por trimestres con puntos de temporada y trofeos. El nivel Elo funciona siempre.",
  disableTitle: "¿Desactivar las temporadas?",
  disableDescription:
    "Se ocultarán la clasificación y los trofeos. No se borra nada y puedes volver a activarlas cuando quieras.",
  oneWinGap: "Una victoria suma 3 pts",
  /** Spoken unit for a points total (screen readers). */
  pointsName: "puntos de temporada",
} as const;

/** Shown in place of a deleted player's name (MAR-257). */
export const DELETED_PLAYER_LABEL = "[Jugador eliminado]";

export const SEASON_STATUS_LABEL: Record<SeasonStatus, string> = {
  active: "En curso",
  closing: "En cierre",
  closed: "Cerrada",
};

/** Award names (MAR-236 §2). */
export const SEASON_AWARD_NAMES: Record<SeasonAwardType, string> = {
  champion: "Campeón de la temporada",
  podium: "Podio",
  most_improved: "Mayor subida",
  best_win_rate: "Mejor porcentaje de victorias",
  on_fire: "En racha",
  giant_killer: "Matagigantes",
  dream_team: "Pareja de oro",
  unbeaten_week: "Semana invicta",
  most_matches: "Incombustible",
};

/** The season picker (MAR-236 §4.1). */
export const SEASON_PICKER_COPY = {
  older: "Temporada anterior",
  newer: "Temporada siguiente",
  history: "Historial de temporadas",
  noMatches: "Sin partidos",
  retroactive: "Retroactiva",
} as const;

/** The picker button's spoken label: «Temporada T4 2026, En curso. Cambiar temporada». */
export const seasonPickerLabel = (season: Pick<GroupSeason, "year" | "quarter" | "status">) =>
  `${seasonName(season)}, ${SEASON_STATUS_LABEL[season.status]}. Cambiar temporada`;

/** The standings heading: provisional while the season is closing, final once snapshotted. */
export function standingsHeading(status: SeasonStatus, final: boolean): string {
  if (status === "closing") return "Podio provisional y clasificación";
  return final ? "Clasificación final" : "Clasificación de la temporada";
}

/** «T4 2026». */
export const seasonShortName = (season: Pick<GroupSeason, "year" | "quarter">) => `T${season.quarter} ${season.year}`;

/** «Temporada T4 2026». */
export const seasonName = (season: Pick<GroupSeason, "year" | "quarter">) => `Temporada ${seasonShortName(season)}`;

/** «3.º». */
export const ordinal = (rank: number) => `${rank}.º`;

/** «+12», «−8» (a real minus sign), «0». */
export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0";
}

/** «7 de enero», in the group's timezone. */
function formatSeasonDate(instant: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone }).format(new Date(instant));
}

/** «7 de enero» for a local calendar day (YYYY-MM-DD), whatever the viewer's zone. */
export function formatLocalDay(day: string): string {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/**
 * «La temporada T<n> está en cierre hasta el <fecha>…», where the date is the
 * last day matches still count: the day before the season closes.
 */
export function graceBanner(season: GroupSeason): string {
  const lastDay = formatSeasonDate(new Date(new Date(season.closesAt).getTime() - 1), season.timezone);
  return `La temporada ${seasonShortName(season)} está en cierre hasta el ${lastDay}. Los partidos de esas fechas que se registren ahora todavía cuentan.`;
}

/** «Corregido el <fecha>» for a season whose standings changed after it ended (MAR-255); null if never. */
export function correctedLabel(season: Pick<GroupSeason, "correctedAt" | "timezone">): string | null {
  return season.correctedAt ? correctedOnLabel(season.correctedAt, season.timezone) : null;
}

/** `corrected.label`: «Corregido el <fecha>», in the group's timezone. */
export function correctedOnLabel(instant: string, timeZone: string): string {
  return `Corregido el ${formatSeasonDate(instant, timeZone)}`;
}

/** `retroactive.label`: «Otorgado con carácter retroactivo el <fecha>», in the group's timezone. */
export function retroactiveLabel(instant: string, timeZone: string): string {
  return `Otorgado con carácter retroactivo el ${formatSeasonDate(instant, timeZone)}`;
}

/** «1 partido», «2 partidos». */
export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Calendar days left in a season, today included, in its timezone; null once it has ended. */
export function daysLeft(season: Pick<GroupSeason, "endsOn" | "timezone">, now: Date = new Date()): number | null {
  const today = getLocalDate(now, season.timezone);
  if (today > season.endsOn) return null;
  return Math.round((Date.parse(season.endsOn) - Date.parse(today)) / 86_400_000) + 1;
}

/** Names joined in Spanish: «Ana», «Ana y Luis», «Ana, Luis y Marta». */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/** The `next.position*` copy for a hint; `nameOf` resolves player names. */
export function nextPositionText(hint: NextPosition, nameOf: (playerId: string) => string): string {
  switch (hint.kind) {
    case "leader":
      return "Vas primero";
    case "tied": {
      const others = hint.playerIds.length === 1
        ? nameOf(hint.playerIds[0])
        : `${hint.playerIds.length} jugadores`;
      return `Empatado con ${others}${hint.rank === 1 ? " en cabeza" : ""}`;
    }
    case "tiebreak":
      return `Mismos puntos que ${joinNames(hint.playerIds.map(nameOf))}: decide el desempate`;
    case "gap":
      return `A ${hint.points} pts del ${ordinal(hint.rank)} puesto`;
  }
}

const REGIONS: Record<string, string> = {
  Europe: "Europa",
  America: "América",
  Africa: "África",
  Atlantic: "Atlántico",
  Pacific: "Pacífico",
  Indian: "Índico",
};

/** «Europa/Madrid» for "Europe/Madrid". */
export function timeZoneLabel(timeZone: string): string {
  const [region, ...rest] = timeZone.split("/");
  return [REGIONS[region] ?? region, ...rest].join("/").replaceAll("_", " ");
}

/** A standings row's movement on the last match day: «▲2» and its spoken form; null when unmoved or new. */
export function rankMovementCopy(delta: number | null | undefined): { text: string; spoken: string; up: boolean } | null {
  if (delta == null || delta === 0) return null;
  const places = Math.abs(delta) === 1 ? "puesto" : "puestos";
  return {
    text: `${delta > 0 ? "▲" : "▼"}${Math.abs(delta)}`,
    spoken: `${delta > 0 ? "Sube" : "Baja"} ${Math.abs(delta)} ${places} en la última jornada`,
    up: delta > 0,
  };
}

/** «3V 1E 0D · 4 partidos · +5 juegos», plus « · Nivel Elo 1530» when the player has a rating. */
export function standingRecordLine(
  standing: Pick<SeasonStanding, "wins" | "draws" | "losses" | "matches" | "gameDifference">,
  rating?: number,
): string {
  const record = `${standing.wins}V ${standing.draws}E ${standing.losses}D · ${plural(standing.matches, "partido", "partidos")} · ${formatSigned(standing.gameDifference)} juegos`;
  return rating === undefined ? record : `${record} · Nivel Elo ${Math.round(rating)}`;
}
