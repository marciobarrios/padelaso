import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { deleteAccount } from "@/lib/delete-account";
import { createAnonSupabaseClient } from "@/lib/supabase-user";

const noStore = { "Cache-Control": "no-store" };
const reply = (result: string, status: number) => Response.json({ result }, { status, headers: noStore });

const body = z.object({ groupIds: z.array(z.uuid()).max(500) });

/**
 * Deletes the caller's account from the iOS and Android app (MAR-421), with
 * the same steps as Settings on the web (MAR-409). `groupIds` are the groups
 * the person was told would be deleted. The token is only read from the
 * header. Tokens Supabase's OAuth server issued to an MCP client carry
 * `client_id` and are refused: only the person's own app session may do this.
 */
export async function DELETE(request: Request) {
  const header = request.headers.get("authorization");
  const token = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return reply("unauthorized", 401);

  // getClaims reads `client_id`; getUser asks Auth, so a signed-out session's token fails too.
  const auth = createAnonSupabaseClient().auth;
  const [{ data, error }, { data: current }] = await Promise.all([auth.getClaims(token), auth.getUser(token)]);
  const claims = data?.claims;
  if (error || !claims?.sub || claims.is_anonymous || "client_id" in claims || current.user?.id !== claims.sub) {
    return reply("unauthorized", 401);
  }

  let parsed;
  try {
    parsed = body.safeParse(await request.json());
  } catch {
    return reply("invalid", 400);
  }
  if (!parsed.success) return reply("invalid", 400);

  try {
    const result = await deleteAccount(claims.sub, parsed.data.groupIds);
    return reply(result, result === "deleted" ? 200 : 409);
  } catch (failure) {
    Sentry.captureException(failure, { tags: { operation: "delete-account-native" } });
    return reply("failed", 500);
  }
}
