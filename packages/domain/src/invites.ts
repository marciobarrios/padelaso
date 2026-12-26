import { message, type Message } from "./message";

/**
 * Group invite links. Web and native share one path, `/join/CODE`, so a link
 * opens the same invite wherever it is tapped.
 */

/**
 * Current codes are 6 characters from an unambiguous alphabet; the oldest
 * groups have 6 uppercase hex characters. Accept a little more than that so a
 * future longer code doesn't need a client release.
 */
const INVITE_CODE = /^[A-Z0-9]{4,16}$/;

/** The canonical form of a typed, pasted or linked code, or null when it can't be one. */
export function normalizeInviteCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return INVITE_CODE.test(code) ? code : null;
}

/**
 * The invite link's path. With a personal invite's token (MAR-309) it also
 * links whoever joins to that player; apps that don't know `p` join plainly.
 */
export function invitePath(code: string, playerToken?: string | null): string {
  return playerToken ? `/join/${code}?p=${playerToken}` : `/join/${code}`;
}

/**
 * A scheduled match's link (MAR-798): the group's code and the match. Not under
 * `/join/`, which the phone app opens: it has no scheduled matches yet.
 */
export function scheduledMatchPath(code: string, scheduledMatchId: string): string {
  return `/partido/${code}/${scheduledMatchId}`;
}

/** Personal invite tokens are 128 random bits in hex; null for anything else. */
export function normalizePlayerInviteToken(raw: string | null | undefined): string | null {
  const token = raw?.trim().toLowerCase();
  return token && /^[0-9a-f]{32}$/.test(token) ? token : null;
}

/** The message sent with an invite link (WhatsApp shows it above the preview). */
export function inviteShareText(group: { name: string; emoji: string }): Message {
  return message("invites.shareText", { name: group.name, emoji: group.emoji });
}

/** The message sent with a personal invite: the group and the player it is for. */
export function personalInviteShareText(group: { name: string; emoji: string }, playerName: string): Message {
  return message("invites.personalShareText", { name: group.name, emoji: group.emoji, player: playerName });
}

/** A join link in a match's invite: one friend's personal link, or the group's when it names nobody. */
export interface MatchInviteLink {
  playerName: string | null;
  url: string;
}

/** The first line sent with a match's image to the friends who played it without an account (MAR-548). */
export function matchInviteShareText(group: { name: string; emoji: string }): Message {
  return message("invites.matchShareText", { name: group.name, emoji: group.emoji });
}

/** The whole message: the first line, then a link per line with the name of whom it is for. */
export function matchInviteMessage(intro: string, links: readonly MatchInviteLink[]): string {
  return [intro, ...links.map(({ playerName, url }) => (playerName ? `${playerName}: ${url}` : url))].join("\n");
}

/**
 * A link that opens WhatsApp (the app, or WhatsApp Web on a computer) with the
 * invite message and link ready to send to any chat. Without `url`, the text
 * already holds its links. Not the shorter wa.me: its redirect to this same
 * page turns the group's emoji into U+FFFD (MAR-578).
 */
export function whatsAppShareUrl(text: string, url?: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(url ? `${text} ${url}` : text)}`;
}

/** «1 miembro», «5 miembros». */
export const memberCountLabel = (count: number): Message => message("invites.memberCount", { count });

/**
 * Why joining (or previewing) by code failed, from the error the client got:
 * an unknown code ("P0002", which joinGroupByCode also uses when the database
 * finds no group), or too many wrong codes in the last hour ("PT429", HTTP
 * 429). Null for anything else, such as a network error.
 */
export function inviteCodeFailure(error: unknown): "unknown-code" | "too-many-attempts" | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "P0002") return "unknown-code";
  if (code === "PT429") return "too-many-attempts";
  return null;
}
