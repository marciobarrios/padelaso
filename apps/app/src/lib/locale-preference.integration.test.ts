import { afterAll, beforeAll, expect, it } from "vitest";
import { getMyLocalePreference, setMyLocalePreference } from "@padelaso/data/queries";
import { locales } from "@padelaso/i18n";
import { anonClient, integrationFixtures, type TestUser } from "@/test/integration";

// MAR-317: each account's language, read and written through @padelaso/data.
const { createUser, cleanup } = integrationFixtures("locale");

let ownerUser: TestUser;
let otherUser: TestUser;
let owner: TestUser["client"];
let other: TestUser["client"];

beforeAll(async () => {
  ownerUser = await createUser("owner");
  otherUser = await createUser("other");
  owner = ownerUser.client;
  other = otherUser.client;
});

afterAll(cleanup);

// MAR-329: the database check `user_preferences_locale_supported` must accept
// every language @padelaso/i18n offers, so adding one there without a migration
// that widens the check fails here.
it("starts on Automático, saves every offered language, and goes back to Automático", async () => {
  expect(await getMyLocalePreference(owner)).toBeNull();

  for (const locale of locales) {
    await setMyLocalePreference(owner, locale);
    expect(await getMyLocalePreference(owner)).toBe(locale);
  }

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
  expect(seen.data).toEqual([{ user_id: otherUser.id, locale: "es" }]);
  const changed = await other.from("user_preferences").update({ locale: "es" }).eq("user_id", ownerUser.id).select();
  expect(changed.data).toEqual([]);
  expect(await getMyLocalePreference(owner)).toBe("en");
});

it("rejects unsupported codes in the database too", async () => {
  const result = await owner.from("user_preferences").upsert({ locale: "fr" }, { onConflict: "user_id" });
  expect(result.error?.code).toBe("23514");
});

it("refuses signed-out callers", async () => {
  const anon = anonClient();
  await expect(setMyLocalePreference(anon, "en")).rejects.toMatchObject({ code: "42501" });
  await expect(getMyLocalePreference(anon)).rejects.toMatchObject({ code: "42501" });
});
