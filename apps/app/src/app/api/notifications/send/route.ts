import { sendDueNotifications } from "@/lib/notifications";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import * as z from "zod";

export const maxDuration = 60;

/**
 * Sends the notifications that are due. The database calls this every minute
 * there is something to send (private.send_due_notifications, MAR-819), with
 * its own key, which the database checks again before handing anything out.
 */
export async function POST(request: Request) {
  const key = z.uuid().safeParse(request.headers.get("authorization")?.replace(/^Bearer /, ""));
  if (!key.success) return new Response(null, { status: 401 });

  const allowed = await sendDueNotifications(createAdminSupabaseClient(), key.data);
  return new Response(null, { status: allowed ? 204 : 401 });
}
