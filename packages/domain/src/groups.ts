/** The icons offered when creating a group, on the web and the phone. */
export const GROUP_EMOJIS = [
  "🏸", "🎾", "🏓", "⚽", "🏀", "🎯", "🔥", "⭐",
  "🦁", "🐯", "🦊", "🐻", "🦄", "🎸", "💎", "🏆",
] as const;

export const DEFAULT_GROUP_EMOJI = GROUP_EMOJIS[0];

/** Long enough for any real group name, short enough to fit the header. */
export const GROUP_NAME_MAX_LENGTH = 40;
