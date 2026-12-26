/**
 * Remembers, in this tab only, that the visitor tapped «Unirme» before being
 * sent to sign in. Back from Google, the page joins without a second tap. A
 * crafted link can't set it, so opening a link never joins anyone by itself.
 */
const JOIN_INTENT_KEY = "padelaso:join-intent";

export type JoinChoice = "plain" | "personal";

/**
 * Keyed by the exact link, token included, so another personal link never
 * joins by itself. Also keeps which join was tapped: a plain «Unirme» on a
 * personal link that wasn't linking stays plain, even if its player became
 * free during sign-in (MAR-407).
 */
export function rememberJoinIntent(link: string, choice: JoinChoice) {
  try {
    sessionStorage.setItem(JOIN_INTENT_KEY, JSON.stringify({ link, choice }));
  } catch {
    // Without storage the visitor taps «Unirme» once more after signing in.
  }
}

export function takeJoinIntent(link: string): JoinChoice | null {
  try {
    const stored = sessionStorage.getItem(JOIN_INTENT_KEY);
    sessionStorage.removeItem(JOIN_INTENT_KEY);
    const intent: unknown = stored ? JSON.parse(stored) : null;
    if (typeof intent !== "object" || intent === null) return null;
    const { link: storedLink, choice } = intent as { link?: unknown; choice?: unknown };
    if (storedLink !== link) return null;
    return choice === "personal" ? "personal" : "plain";
  } catch {
    return null;
  }
}
