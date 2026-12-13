/**
 * Drawn characters a player can wear as an avatar instead of an emoji. The art is
 * the front-facing cell of each page-mascot character (MIT © Kamran Ahmed,
 * https://github.com/nilbuild/page-mascot), cut by `scripts/mascots/build.sh` into
 * `apps/app/public/mascots` and `apps/mobile/assets/mascots`.
 *
 * Each one carries an emoji. Choosing a character saves that emoji too, so what
 * shows only text (the MCP tools, Shortcuts, the watch, share-card names, an app
 * build from before characters) still shows something close.
 */
export const PLAYER_MASCOTS = [
  // Animals
  { id: "fox", emoji: "🦊" },
  { id: "bear", emoji: "🐻" },
  { id: "bunny", emoji: "🐰" },
  { id: "cat", emoji: "🐱" },
  { id: "deer", emoji: "🦌" },
  { id: "dino", emoji: "🦕" },
  { id: "frog", emoji: "🐸" },
  { id: "hamster", emoji: "🐹" },
  { id: "hedgehog", emoji: "🦔" },
  { id: "koala", emoji: "🐨" },
  { id: "mouse", emoji: "🐭" },
  { id: "otter", emoji: "🦦" },
  { id: "owl", emoji: "🦉" },
  { id: "panda", emoji: "🐼" },
  { id: "penguin", emoji: "🐧" },
  { id: "pug", emoji: "🐶" },
  { id: "raccoon", emoji: "🦝" },
  { id: "redpanda", emoji: "🐾" },
  { id: "sheep", emoji: "🐑" },
  { id: "sloth", emoji: "🦥" },
  { id: "tiger", emoji: "🐯" },
  // People
  { id: "afro", emoji: "👩🏾‍🦱" },
  { id: "astronaut", emoji: "🧑‍🚀" },
  { id: "bald", emoji: "🧑🏾‍🦲" },
  { id: "ballerina", emoji: "🩰" },
  { id: "beard", emoji: "🧔" },
  { id: "builder", emoji: "👷" },
  { id: "cap", emoji: "🧢" },
  { id: "chef", emoji: "🧑‍🍳" },
  { id: "glasses", emoji: "🤓" },
  { id: "grandpa", emoji: "👴" },
  { id: "granny", emoji: "👵" },
  { id: "hijabi", emoji: "🧕" },
  { id: "nurse", emoji: "🧑‍⚕️" },
  { id: "pirate", emoji: "🏴‍☠️" },
  { id: "scientist", emoji: "🧑‍🔬" },
  { id: "sikh", emoji: "👳" },
  { id: "skater", emoji: "🛹" },
  { id: "wizard", emoji: "🧙" },
  // Robots and things
  { id: "clockwork", emoji: "⚙️" },
  { id: "crt", emoji: "🖥️" },
  { id: "cube", emoji: "🧊" },
  { id: "drone", emoji: "🛸" },
  { id: "gearbot", emoji: "🤖" },
  { id: "knight", emoji: "🛡️" },
  { id: "lantern", emoji: "🏮" },
  { id: "postbot", emoji: "📮" },
  { id: "radio", emoji: "📻" },
  { id: "rocket", emoji: "🚀" },
  { id: "scout", emoji: "🔭" },
  { id: "toaster", emoji: "🍞" },
  { id: "tv", emoji: "📺" },
] as const;

export type PlayerMascot = (typeof PLAYER_MASCOTS)[number];
export type PlayerMascotId = PlayerMascot["id"];

const byId = new Map<string, PlayerMascot>(PLAYER_MASCOTS.map((mascot) => [mascot.id, mascot]));

/**
 * The character saved as `id`, or null. An id this build doesn't know (one added
 * after it shipped) is null too, and the player shows their emoji instead.
 */
export const playerMascot = (id: string | null | undefined): PlayerMascot | null =>
  (id && byId.get(id)) || null;

/** What a player's avatar is saved as: the emoji always, and the character when there is one. */
export interface PlayerAvatarChoice {
  emoji: string;
  mascot: PlayerMascotId | null;
}

export const chooseEmoji = (emoji: string): PlayerAvatarChoice => ({ emoji, mascot: null });

export const chooseMascot = (mascot: PlayerMascot): PlayerAvatarChoice => ({ emoji: mascot.emoji, mascot: mascot.id });
