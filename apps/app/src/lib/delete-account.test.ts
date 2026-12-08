import { AuthApiError } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { deleteAccount } from "./delete-account";

// MAR-444: concurrent account deletions can deadlock in the database. Auth
// reports any database failure while deleting a user, a deadlock included, as
// 500 `unexpected_failure` (checked against the local Auth server), and the
// failed delete rolls back completely, so the server tries once more.
const deleteUser = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({
  createAdminSupabaseClient: () => ({
    rpc: async () => ({ data: null, error: null }),
    auth: { admin: { deleteUser } },
  }),
}));

const ok = { data: { user: null }, error: null };
const databaseError = { data: { user: null }, error: new AuthApiError("Database error deleting user", 500, "unexpected_failure") };
const notFound = { data: { user: null }, error: new AuthApiError("User not found", 404, "user_not_found") };

it.each([
  { name: "deletes at once", attempts: [ok], result: "deleted" },
  { name: "tries again once after a database failure", attempts: [databaseError, ok], result: "deleted" },
  { name: "gives up after a second database failure", attempts: [databaseError, databaseError, ok], result: databaseError.error },
  { name: "doesn't try again after another failure", attempts: [notFound, ok], result: notFound.error },
])("$name", async ({ attempts, result }) => {
  deleteUser.mockReset();
  for (const attempt of attempts) deleteUser.mockResolvedValueOnce(attempt);
  const deletion = deleteAccount("user-id", []);
  if (typeof result === "string") await expect(deletion).resolves.toBe(result);
  else await expect(deletion).rejects.toBe(result);
});
