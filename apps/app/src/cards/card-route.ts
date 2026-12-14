import type { ReactElement } from "react";
import { ImageResponse } from "next/og";
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Locale } from "@padelaso/i18n";
import type { WriteMessage } from "@padelaso/i18n/message";
import { cardFormats, type CardFormat } from "@padelaso/data/cards";
import { getMemberGroup, getMyLocalePreference, type GroupSummary } from "@padelaso/data/queries";
import { resolveLocale } from "@/i18n/locale";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { createAnonSupabaseClient, createUserSupabaseClient } from "@/lib/supabase-user";
import { keepTextCovered } from "./glyphs";
import { cardFonts, cardLayout, type CardLayout } from "./theme";

export type CardTranslator = Awaited<ReturnType<typeof getTranslator>>;

/** What a card's `render` gets: the caller's database client, their group, the size and the language. */
export interface CardContext {
  /** Acts as the caller: RLS only shows the groups they belong to. */
  client: SupabaseClient;
  /** The caller's account. */
  userId: string;
  /** The group in the URL, already checked: the caller is a member. */
  group: GroupSummary;
  layout: CardLayout;
  locale: Locale;
  t: CardTranslator;
  /** Writes the domain's messages (`seasonName(…)`, `awardName(…)`). */
  write: WriteMessage;
}

export interface CardDefinition<Params> {
  /** The card's route name, as in `/api/cards/<name>`; also names the PNG file. */
  name: string;
  /** The card's own query parameters, besides `group` and `format`. */
  params: z.ZodType<Params>;
  /**
   * The card's JSX, built on `CardFrame`. Read data through `context.client`,
   * never with the service role. Return null when what the card shows doesn't
   * exist in the group (a match from another group, say): the route answers 404.
   */
  render(context: CardContext, params: Params): Promise<ReactElement | null>;
}

const query = z.object({ group: z.uuid(), format: z.enum(cardFormats) });

const failure = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A card's `GET` handler: `export const GET = cardRoute(myCard)` in
 * `app/api/cards/<name>/route.ts`. Only a signed-in member of the group gets
 * the PNG: the web sends its session cookie, the native app its access token
 * as `Authorization: Bearer …`. Answers 401 without a session, 404 for a group
 * that doesn't exist or isn't the caller's (the two look the same), 400 for a
 * bad query. The PNG is never cached by shared caches nor indexed.
 */
export function cardRoute<Params>(card: CardDefinition<Params>) {
  return async function GET(request: Request): Promise<Response> {
    const search = Object.fromEntries(new URL(request.url).searchParams);
    const base = query.safeParse(search);
    const params = card.params.safeParse(search);
    if (!base.success || !params.success) return failure("invalid", 400);

    try {
      const caller = await callerClient(request);
      if (!caller) return failure("unauthorized", 401);
      const { client, userId } = caller;

      const group = await getMemberGroup(client, base.data.group);
      if (!group) return failure("not_found", 404);

      const locale = await cardLocale(request, client);
      const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);
      const layout = cardLayout(base.data.format);
      const element = await card.render({ client, userId, group, layout, locale, t, write }, params.data);
      if (!element) return failure("not_found", 404);

      return await renderCard(element, base.data.format, `padelaso-${card.name}-${base.data.format}.png`);
    } catch (error) {
      Sentry.captureException(error, { tags: { operation: "card-image", card: card.name } });
      return failure("failed", 500);
    }
  };
}

/** A card's PNG, private to whoever asked for it. */
export async function renderCard(element: ReactElement, format: CardFormat, filename: string): Promise<Response> {
  const { width, height } = cardLayout(format);
  const { fonts, covered } = await cardFonts();
  // Text the fonts lack would be sent to Google Fonts: see glyphs.ts.
  const image = new ImageResponse(keepTextCovered(element, covered) as ReactElement, {
    width,
    height,
    fonts,
    headers: {
      // Overrides next/og's default of a public, year-long cache: a card shows a private group.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Disposition": `inline; filename="${filename}"`,
    },
  });
  // Rendering is lazy: read it here so a failure answers 500 instead of a broken stream.
  const png = await image.arrayBuffer();
  return new Response(png, { headers: image.headers });
}

/**
 * The caller as a database client, with their account, or null when nobody
 * valid is signed in.
 * The bearer token comes only from the header, never from the URL.
 */
async function callerClient(request: Request): Promise<{ client: SupabaseClient; userId: string } | null> {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    const token = header.slice(7).trim();
    if (!token) return null;
    const { data } = await createAnonSupabaseClient().auth.getUser(token);
    return data.user ? { client: createUserSupabaseClient(token), userId: data.user.id } : null;
  }
  // The web's session cookies. Without one, skip asking Supabase Auth, as `getServerAuth` does.
  if (!/(?:^|;\s*)sb-/.test(request.headers.get("cookie") ?? "")) return null;
  // Through `next/headers`, so a refreshed session is saved on the response.
  const client = await createServerSupabaseClient();
  const { data } = await client.auth.getUser();
  return data.user ? { client, userId: data.user.id } : null;
}

/**
 * The caller's saved language, else `Accept-Language`, as the app's pages
 * resolve it for someone signed in. A failed read counts as Automático.
 */
async function cardLocale(request: Request, client: SupabaseClient): Promise<Locale> {
  let account: Locale | null = null;
  try {
    account = await getMyLocalePreference(client);
  } catch (error) {
    Sentry.captureException(error, { tags: { operation: "card-locale" } });
  }
  return resolveLocale({ account, acceptLanguage: request.headers.get("accept-language") });
}
