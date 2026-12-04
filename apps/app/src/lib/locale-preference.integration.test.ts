import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getMyLocalePreference, setMyLocalePreference } from "@padelaso/data/queries";
import { locales } from "@padelaso/i18n";

// MAR-317: each account's language, read and written through @padelaso/data.
const PASSWORD = "integration-test-password";
const run = randomUUID().slice(0, 8);
const options = { auth: { persistSession: false, autoRefreshToken: false } };

let admin: SupabaseClient;
let owner: SupabaseClient;
let other: SupabaseClient;
const userIds: string[] = [];

async function signedInUser(name: string) {
  const email = `locale-${name}-${run}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) throw created.error;
  userIds.push(created.data.user.id);
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return client;
}

beforeAll(async () => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
  owner = await signedInUser("owner");
  other = await signedInUser("other");
});

afterAll(async () => {
  for (const id of userIds) await admin.auth.admin.deleteUser(id);
});

it("starts on Automático, saves a language, and goes back to Automático", async () => {
  expect(await getMyLocalePreference(owner)).toBeNull();

  await setMyLocalePreference(owner, "en");
  expect(await getMyLocalePreference(owner)).toBe("en");

  await setMyLocalePreference(owner, "es");
  expect(await getMyLocalePreference(owner)).toBe("es");

  await setMyLocalePreference(owner, null);
  expect(await getMyLocalePreference(owner)).toBeNull();
});

it("keeps each user's setting to themselves", async () => {
  await setMyLocalePreference(owner, "en");
  await setMyLocalePreference(other, "es");

  expect(await getMyLocalePreference(owner)).toBe("en");
  expect(await getMyLocalePreference(other)).toBe("es");

  // Straight to the table: another user sees no row but their own, and cannot change the owner's.
  const seen = await other.from("user_preferences").select("user_id, locale");
  expect(seen.error).toBeNull();
  expect(seen.data).toEqual([{ user_id: userIds[1], locale: "es" }]);
  const changed = await other.from("user_preferences").update({ locale: "es" }).eq("user_id", userIds[0]).select();
  expect(changed.data).toEqual([]);
  expect(await getMyLocalePreference(owner)).toBe("en");
});

// MAR-329: the database check `user_preferences_locale_supported` must accept
// every language the apps offer. Adding one to @padelaso/i18n without a migration
// that widens the check fails here.
it("saves every language @padelaso/i18n offers", async () => {
  for (const locale of locales) {
    const result = await owner.from("user_preferences").upsert({ locale }, { onConflict: "user_id" });
    expect(result.error, locale).toBeNull();
  }
  await setMyLocalePreference(owner, null);
});

it("rejects unsupported codes in the database too", async () => {
  const result = await owner.from("user_preferences").upsert({ locale: "fr" }, { onConflict: "user_id" });
  expect(result.error?.code).toBe("23514");
});

it("refuses signed-out callers", async () => {
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
  await expect(setMyLocalePreference(anon, "en")).rejects.toMatchObject({ code: "42501" });
  await expect(getMyLocalePreference(anon)).rejects.toMatchObject({ code: "42501" });
});
