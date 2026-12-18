/** The avatars offered for a player, on the web and the phone. */
export const PLAYER_EMOJIS = [
  "😎", "🦁", "🐯", "🦊", "🐻", "🐸", "🦄", "🐙",
  "🎃", "👻", "🤖", "👽", "🧙", "🧛", "🥷", "🏄",
  "⚡", "🌟", "🔥", "💎", "🎯", "🏆", "🎸", "🎭",
] as const;

export const DEFAULT_PLAYER_EMOJI = PLAYER_EMOJIS[0];

/** Long enough for a name and a surname, short enough for a standings row. */
export const PLAYER_NAME_MAX_LENGTH = 40;

/** Why a player name can't be saved: empty, too long, or another player in the group already has it. */
export type PlayerNameProblem = "required" | "tooLong" | "duplicate";

/** The name as it is saved: no spaces at the ends, and single spaces inside. */
export const cleanPlayerName = (name: string) => name.trim().replace(/\s+/g, " ");

/** «Lucía», «lucia» and «LUCÍA » are the same name to the people reading a standings table. */
const comparable = (name: string) =>
  cleanPlayerName(name).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

/** The player in this group who already has `name`, in any spelling the database takes as the same. */
export function playerWithName<P extends { id: string; name: string }>(name: string, players: readonly P[]): P | undefined {
  const key = comparable(name);
  return players.find((player) => comparable(player.name) === key);
}

/**
 * A player typed into the match form (MAR-547). Only the form holds it, under an
 * ID made there, until the match is saved: an abandoned form leaves nobody behind.
 */
export interface TypedPlayer {
  id: string;
  name: string;
  emoji: string;
}

/** The typed player as it will be saved, with an avatar nobody in `players` has while there is one. */
export const typedPlayer = (id: string, name: string, players: readonly { emoji: string }[]): TypedPlayer => ({
  id,
  name: cleanPlayerName(name),
  emoji: PLAYER_EMOJIS.find((emoji) => !players.some((player) => player.emoji === emoji)) ?? DEFAULT_PLAYER_EMOJI,
});

/**
 * Whether the database lets `userId` rename this player or change its avatar:
 * its creator, the account linked to it, or any member while none is linked.
 * Only decides what the app offers; the database checks every change.
 */
export const canEditPlayer = (
  player: { userId: string | null; createdBy: string | null },
  userId: string | undefined,
) => !!userId && (player.userId === null || player.userId === userId || player.createdBy === userId);

/**
 * What stops `name` from being saved for a player in this group, or null.
 * `selfId` is the player being renamed, so keeping its own name is fine.
 */
export function playerNameProblem(
  name: string,
  players: readonly { id: string; name: string }[],
  selfId?: string,
): PlayerNameProblem | null {
  const cleaned = cleanPlayerName(name);
  if (!cleaned) return "required";
  if (cleaned.length > PLAYER_NAME_MAX_LENGTH) return "tooLong";
  return playerWithName(cleaned, players.filter((player) => player.id !== selfId)) ? "duplicate" : null;
}
