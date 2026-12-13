/** The avatars offered for a player, on the web and the phone. */
export const PLAYER_EMOJIS = [
  "😎", "🦁", "🐯", "🦊", "🐻", "🐸", "🦄", "🐙",
  "🎃", "👻", "🤖", "👽", "🧙", "🧛", "🥷", "🏄",
  "⚡", "🌟", "🔥", "💎", "🎯", "🏆", "🎸", "🎭",
] as const;

export const DEFAULT_PLAYER_EMOJI = PLAYER_EMOJIS[0];

/**
 * The DiceBear «Fun Emoji» avatar for `seed` (https://www.dicebear.com): the
 * same seed always draws the same face. The style is by Davis Uche, CC BY 4.0.
 */
export const playerAvatarUrl = (seed: string, format: "svg" | "png" = "svg") =>
  `https://api.dicebear.com/9.x/fun-emoji/${format}?seed=${encodeURIComponent(seed)}`;

/** Long enough for a name and a surname, short enough for a standings row. */
export const PLAYER_NAME_MAX_LENGTH = 40;

/** Why a player name can't be saved: empty, too long, or another player in the group already has it. */
export type PlayerNameProblem = "required" | "tooLong" | "duplicate";

/** The name as it is saved: no spaces at the ends, and single spaces inside. */
export const cleanPlayerName = (name: string) => name.trim().replace(/\s+/g, " ");

/** «Lucía», «lucia» and «LUCÍA » are the same name to the people reading a standings table. */
const comparable = (name: string) =>
  cleanPlayerName(name).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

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
  const key = comparable(cleaned);
  return players.some((player) => player.id !== selfId && comparable(player.name) === key) ? "duplicate" : null;
}
