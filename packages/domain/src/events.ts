// Match events, votes and fun awards. Their names live in the shared catalog's
// `events` namespace (MAR-318): `label` and `title` are messages.
import { message, messageKeyOf, type Message, type MessageValue } from "./message";
import { MatchEventType, PlayerId, VoteType } from "./types";

export interface EventConfig {
  type: MatchEventType;
  emoji: string;
  /** The event's name; a type Padelaso doesn't know shows its stored name. */
  label: MessageValue;
  sentiment: "positive" | "negative" | "fun";
}

export interface VoteConfig {
  type: VoteType;
  emoji: string;
  label: Message;
}

const withLabel = (event: Omit<EventConfig, "label">): EventConfig =>
  ({ ...event, label: message(`events.types.${messageKeyOf(event.type)}`) });

export const VOTE_CONFIGS: VoteConfig[] = ([
  { type: "mvp", emoji: "🏆" },
  { type: "jugada_del_partido", emoji: "⭐" },
] as const).map((vote) => ({ ...vote, label: message(`events.votes.${messageKeyOf(vote.type)}`) }));

// Kept for rendering and calculating stats from matches recorded before the
// event was retired. Legacy events must not be offered when logging new ones.
const LEGACY_EVENT_CONFIGS: EventConfig[] = ([
  { type: "bola_fuera", emoji: "🚀", sentiment: "negative" },
  { type: "bola_perdida", emoji: "🫠", sentiment: "negative" },
  { type: "vibora", emoji: "🐍", sentiment: "positive" },
  { type: "bajada_muro", emoji: "🧱", sentiment: "positive" },
  { type: "caida_epica", emoji: "🤸", sentiment: "negative" },
  { type: "raquetazo_cristal", emoji: "😤", sentiment: "negative" },
  { type: "chiquita", emoji: "🥷", sentiment: "positive" },
  { type: "remontada", emoji: "🔄", sentiment: "positive" },
  { type: "raquetazo_companero", emoji: "🏓", sentiment: "fun" },
  { type: "globo", emoji: "🎈", sentiment: "positive" },
  { type: "magic", emoji: "✨", sentiment: "fun" },
  { type: "cano", emoji: "⚽", sentiment: "fun" },
  { type: "set_perfecto", emoji: "💎", sentiment: "positive" },
  { type: "bandeja", emoji: "🍳", sentiment: "positive" },
] as const).map(withLabel);

// Picker order: descending production usage as of 2026-11-16, excluding test
// groups. Keep a stable default order; live scorekeeping also ranks by group usage.
export const EVENT_CONFIGS: EventConfig[] = ([
  { type: "remate_red", emoji: "🕸️", sentiment: "negative" },
  { type: "ace", emoji: "🎯", sentiment: "positive" },
  { type: "doble_falta", emoji: "❌", sentiment: "negative" },
  { type: "remate", emoji: "💣", sentiment: "positive" },
  { type: "dejada_imposible", emoji: "🪦", sentiment: "positive" },
  { type: "tomahawk", emoji: "☄️", sentiment: "negative" },
  { type: "salvada_top", emoji: "🦸", sentiment: "positive" },
  { type: "por_4_metros", emoji: "🦅", sentiment: "positive" },
  { type: "por_3_metros", emoji: "🤯", sentiment: "positive" },
  { type: "grito_guerra", emoji: "🗣️", sentiment: "fun" },
  { type: "cinta", emoji: "🍀", sentiment: "fun" },
  { type: "pelotazo", emoji: "💥", sentiment: "negative" },
  { type: "por_debajo_piernas", emoji: "🦵🏽", sentiment: "positive" },
  { type: "tocaste_techo", emoji: "🏠", sentiment: "fun" },
  { type: "por_la_puerta", emoji: "🚪", sentiment: "positive" },
] as const).map(withLabel);

export const EVENT_MAP = new Map(
  [...LEGACY_EVENT_CONFIGS, ...EVENT_CONFIGS].map((e) => [e.type, e]),
);

export function getEventConfig(type: MatchEventType): EventConfig {
  return (
    EVENT_MAP.get(type) ?? {
      type,
      emoji: "❓",
      label: type,
      sentiment: "fun",
    }
  );
}

export interface FunAwardConfig {
  id: string;
  emoji: string;
  title: Message;
  events: MatchEventType[];
}

export const FUN_AWARD_CONFIGS: FunAwardConfig[] = ([
  { id: "muro", emoji: "🧱", events: ["bajada_muro", "salvada_top"] },
  { id: "showman", emoji: "🗣️", events: ["grito_guerra", "caida_epica"] },
  { id: "manosDeMantequilla", emoji: "🫠", events: ["bola_perdida", "bola_fuera"] },
  { id: "sniper", emoji: "🎯", events: ["ace", "dejada_imposible"] },
  { id: "tapia", emoji: "🪄", events: ["por_3_metros", "bajada_muro"] },
  { id: "vikingo", emoji: "⚡", events: ["grito_guerra", "tomahawk"] },
  { id: "suertudo", emoji: "🤞🏽", events: ["cinta", "ace"] },
  { id: "ronaldinho", emoji: "⚽", events: ["por_debajo_piernas", "cano"] },
  { id: "killer", emoji: "🪓", events: ["raquetazo_companero", "tomahawk"] },
  { id: "francotirador", emoji: "🔫", events: ["ace", "ace"] },
  { id: "falton", emoji: "🚫", events: ["doble_falta", "doble_falta"] },
  { id: "tripleCastigo", emoji: "🛑", events: ["doble_falta", "doble_falta", "doble_falta"] },
  { id: "acrobata", emoji: "🦎", events: ["caida_epica", "salvada_top"] },
  { id: "destructivo", emoji: "🧨", events: ["tomahawk", "raquetazo_cristal"] },
  { id: "mago", emoji: "🎩", events: ["cano", "dejada_imposible"] },
  { id: "suicida", emoji: "🤕", events: ["remate_red", "caida_epica"] },
  { id: "laParedHumana", emoji: "🏗️", events: ["bajada_muro", "bajada_muro"] },
  { id: "laVibora", emoji: "🐍", events: ["vibora", "chiquita"] },
  { id: "reyDelAire", emoji: "👑", events: ["por_3_metros", "por_4_metros"] },
  { id: "despegueVertical", emoji: "🚀", events: ["por_4_metros", "por_4_metros"] },
  { id: "artilleriaPesada", emoji: "💥", events: ["por_4_metros", "remate"] },
  { id: "canonero", emoji: "🔨", events: ["pelotazo", "por_la_puerta"] },
  { id: "laRuleta", emoji: "🎱", events: ["cano", "cinta", "tocaste_techo"] },
  { id: "desastre", emoji: "💀", events: ["bola_fuera", "bola_perdida", "remate_red"] },
  { id: "techo", emoji: "🏠", events: ["tocaste_techo", "tocaste_techo"] },
  { id: "griton", emoji: "📢", events: ["grito_guerra", "grito_guerra"] },
  { id: "cirujano", emoji: "🪡", events: ["dejada_imposible", "dejada_imposible"] },
  { id: "bombardero", emoji: "💣", events: ["remate", "remate"] },
  { id: "impecable", emoji: "💎", events: ["set_perfecto", "ace"] },
  { id: "incombustible", emoji: "🔄", events: ["remontada", "salvada_top"] },
  { id: "controladorAereo", emoji: "🎈", events: ["globo", "globo"] },
  { id: "sigiloso", emoji: "🥷", events: ["chiquita", "dejada_imposible"] },
  { id: "ilusionista", emoji: "✨", events: ["magic", "cano", "dejada_imposible"] },
  { id: "imanDelCristal", emoji: "🧲", events: ["raquetazo_cristal", "tomahawk", "tocaste_techo"] },
  { id: "agujeroNegro", emoji: "🕳️", events: ["bola_perdida", "bola_perdida"] },
  { id: "coleccionistaDeRed", emoji: "🕸️", events: ["remate_red", "remate_red"] },
  { id: "cerrajero", emoji: "🚪", events: ["por_la_puerta", "por_la_puerta"] },
  { id: "fuegoAmigo", emoji: "🏓", events: ["raquetazo_companero", "pelotazo"] },
] satisfies Omit<FunAwardConfig, "title">[]).map((award) => ({ ...award, title: message(`events.funAwards.${award.id}`) }));

/** A match's MVP (or any vote) needs this many votes before it has a winner. */
export const MIN_VOTES_FOR_WINNER = 3;

/**
 * Who won a vote in one match: nobody until MIN_VOTES_FOR_WINNER votes are in,
 * then the most voted, every one of them on a tie. `votes` may hold other
 * categories and other matches' votes only if the caller filtered by match.
 */
export function voteWinners(
  votes: readonly { voteType: string; votedForPlayerId: PlayerId }[],
  type: VoteType,
): PlayerId[] {
  const tally = new Map<PlayerId, number>();
  let total = 0;
  for (const vote of votes) {
    if (vote.voteType !== type) continue;
    total++;
    tally.set(vote.votedForPlayerId, (tally.get(vote.votedForPlayerId) ?? 0) + 1);
  }
  if (total < MIN_VOTES_FOR_WINNER) return [];
  const max = Math.max(...tally.values());
  return [...tally].filter(([, count]) => count === max).map(([id]) => id);
}

export interface MatchHighlight {
  type: MatchEventType;
  playerId: PlayerId;
  /** How many times this player did it in the match. */
  count: number;
}

const SENTIMENT_RANK: Record<EventConfig["sentiment"], number> = { fun: 0, positive: 1, negative: 2 };

/**
 * A match's standout moments for its share card: each player's events of one
 * type counted together, Showtime (fun) first, then hits, then misses; within
 * each, the most repeated, then the one that happened first.
 */
export function matchHighlights(
  events: readonly { type: MatchEventType; playerId: PlayerId; createdAt: string | Date }[],
  limit = 3,
): MatchHighlight[] {
  const groups = new Map<string, MatchHighlight & { first: number }>();
  for (const event of events) {
    const key = `${event.playerId}\u0000${event.type}`;
    const at = new Date(event.createdAt).getTime();
    const group = groups.get(key);
    if (group) {
      group.count++;
      group.first = Math.min(group.first, at);
    } else {
      groups.set(key, { type: event.type, playerId: event.playerId, count: 1, first: at });
    }
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        SENTIMENT_RANK[getEventConfig(a.type).sentiment] - SENTIMENT_RANK[getEventConfig(b.type).sentiment] ||
        b.count - a.count ||
        a.first - b.first,
    )
    .slice(0, limit)
    .map(({ type, playerId, count }) => ({ type, playerId, count }));
}
