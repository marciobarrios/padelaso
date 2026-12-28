/** The icons offered when creating a group, on the web and the phone. */
export const GROUP_EMOJIS = [
  "🏸", "🎾", "🏓", "⚽", "🏀", "🎯", "🔥", "⭐",
  "🦁", "🐯", "🦊", "🐻", "🦄", "🎸", "💎", "🏆",
] as const;

export const DEFAULT_GROUP_EMOJI = GROUP_EMOJIS[0];

/** Long enough for any real group name, short enough to fit the header. */
export const GROUP_NAME_MAX_LENGTH = 40;

/**
 * The made-up group everyone signed in can read and nobody can change
 * (`private.sample_group_id()` in the database). It is in nobody's list of
 * groups, so the apps know it by its ID (MAR-552).
 */
export const SAMPLE_GROUP_ID = "5a3b1e00-0000-4000-8000-000000000552";

export const isSampleGroup = (groupId: string | null | undefined): boolean => groupId === SAMPLE_GROUP_ID;
