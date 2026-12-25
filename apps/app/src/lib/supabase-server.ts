import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";

/**
 * The visitor's Supabase client, shared by everything in one render: an
 * expired session is then refreshed once, not once per client. `cache` keeps
 * it to that render. Route handlers and server actions run outside a render,
 * where each call makes a new client.
 */
export const createServerSupabaseClient = cache(async () => {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // setAll is called when Supabase refreshes the auth token.
            // In Server Components (layouts, pages), cookies are read-only —
            // the write fails safely here. Token refresh still works via the
            // auth callback route handler where cookies ARE writable.
          }
        },
      },
    }
  );
});
