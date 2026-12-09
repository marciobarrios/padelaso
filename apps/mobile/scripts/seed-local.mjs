// Creates the test accounts for signing in on the phone app against the local
// Supabase stack (MAR-404): an admin and a member of one sample group. Safe to
// run again: it reuses the accounts and the group, and resets the passwords.
// Run from the repository root: pnpm --filter @padelaso/mobile seed:local
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const PASSWORD = "padelaso-local";
const ACCOUNTS = { admin: "admin@padelaso.test", member: "member@padelaso.test" };
const GROUP = { name: "Grupo de prueba", emoji: "🎾", timezone: "Europe/Madrid" };
// create_group returns the group an earlier run made with the same key.
const CREATION_KEY = "4f0c1f8e-5a3b-4d0e-9c7a-0d4e1b2a3c40";

const root = fileURLToPath(new URL("../../../", import.meta.url));
let status;
try {
  status = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "env"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
} catch {
  console.error("The local Supabase stack isn't running. Start it with `pnpm exec supabase start`.");
  process.exit(1);
}
const env = Object.fromEntries(
  [...status.matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map((match) => [match[1], match[2]]),
);
const url = env.API_URL;
// Never seed a hosted project: only a stack on this computer.
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
  console.error("supabase status didn't report a local API URL. Nothing was changed.");
  process.exit(1);
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, env.SERVICE_ROLE_KEY, options);

async function account(email) {
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) {
    if (created.error.code !== "email_exists") throw created.error;
    const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    const user = data.users.find((candidate) => candidate.email === email);
    if (!user) throw new Error(`${email} exists but wasn't listed`);
    const reset = await admin.auth.admin.updateUserById(user.id, { password: PASSWORD });
    if (reset.error) throw reset.error;
  }
  const client = createClient(url, env.PUBLISHABLE_KEY, options);
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return client;
}

const owner = await account(ACCOUNTS.admin);
const member = await account(ACCOUNTS.member);
const group = await owner.rpc("create_group", {
  group_name: GROUP.name,
  group_emoji: GROUP.emoji,
  group_timezone: GROUP.timezone,
  group_creation_key: CREATION_KEY,
});
if (group.error) throw group.error;
const joined = await member.rpc("join_group_by_code", { code: group.data.invite_code });
if (joined.error || !joined.data) throw joined.error ?? new Error("The member couldn't join the group");

console.log(`Group: ${GROUP.emoji} ${GROUP.name} (invite code ${group.data.invite_code})
Admin:  ${ACCOUNTS.admin}
Member: ${ACCOUNTS.member}
Password for both: ${PASSWORD}

Start Metro against this stack (it overrides apps/mobile/.env.local):
EXPO_PUBLIC_APP_ENV=development EXPO_PUBLIC_SUPABASE_URL=${url} EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${env.PUBLISHABLE_KEY} pnpm --filter @padelaso/mobile dev --localhost --port 8081
Use another --port if 8081 is busy. Then check that Metro prints "Padelaso mobile: Supabase backend ${new URL(url).host}".`);
