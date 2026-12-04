/** The icons offered when creating a group, on the web and the phone. */
export const GROUP_EMOJIS = [
  "🏸", "🎾", "🏓", "⚽", "🏀", "🎯", "🔥", "⭐",
  "🦁", "🐯", "🦊", "🐻", "🦄", "🎸", "💎", "🏆",
] as const;

export const DEFAULT_GROUP_EMOJI = GROUP_EMOJIS[0];

/** No ambiguous I/1/O/0, so a code read aloud or typed from a screenshot works. */
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A new group's 6-character invite code. The database rejects a duplicate. */
export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  }
  return code;
}

/** Long enough for any real group name, short enough to fit the header. */
export const GROUP_NAME_MAX_LENGTH = 40;
