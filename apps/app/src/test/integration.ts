// Setup shared by the `*.integration.test.ts` files, which run against the
// local Supabase stack (`scripts/test-integration.mjs` sets its URL and keys).

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const PASSWORD = "integration-test-password";
const NO_SESSION_STORAGE = { auth: { persistSession: false, autoRefreshToken: false } };

export interface TestUser {
  id: string;
  /** The user's access token, for routes that read a bearer header. */
  jwt: string;
  /** A Data API client signed in as the user. */
  client: SupabaseClient;
}

/** Unwraps a Supabase result, throwing its error. */
export function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

/** A Data API client with the anon key, sending `jwt` as its bearer token when given. */
export function anonClient(jwt?: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    ...NO_SESSION_STORAGE,
    global: jwt ? { headers: { Authorization: `Bearer ${jwt}` } } : undefined,
  });
}

/**
 * One test file's fixtures: a service-role client, a run id that keeps names
 * unique across files and runs, and the users and groups the file creates.
 * Call `cleanup` in `afterAll` to delete them.
 */
export function integrationFixtures(prefix: string) {
  const run = randomUUID().slice(0, 8);
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, NO_SESSION_STORAGE);
  const users: string[] = [];
  const groups: string[] = [];

  /** A confirmed user, signed in. */
  async function createUser(name: string): Promise<TestUser> {
    const email = `${prefix}-${name}-${run}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (error) throw error;
    users.push(data.user.id);
    const client = anonClient();
    const session = await client.auth.signInWithPassword({ email, password: PASSWORD });
    if (session.error) throw session.error;
    return { id: data.user.id, jwt: session.data.session.access_token, client };
  }

  /** A group created by `ownerId`, who joins it with `role`. */
  async function createGroup(name: string, ownerId: string, role: "admin" | "member" = "admin"): Promise<string> {
    const group = must(await admin.from("groups")
      .insert({ name, emoji: "P", invite_code: randomUUID().slice(0, 8), created_by: ownerId })
      .select("id").single()) as { id: string };
    groups.push(group.id);
    must(await admin.from("group_members").insert({ group_id: group.id, user_id: ownerId, role }));
    return group.id;
  }

  /** Deletes in `cleanup` a group the test made some other way, e.g. through the app's own calls. */
  function trackGroup(id: string) {
    groups.push(id);
  }

  async function cleanup() {
    for (const id of groups) {
      await admin.from("matches").delete().eq("group_id", id);
      await admin.from("players").delete().eq("group_id", id);
      await admin.from("groups").delete().eq("id", id);
    }
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }

  return { run, admin, createUser, createGroup, trackGroup, cleanup };
}
