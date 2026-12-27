// Runs the *.integration.test.ts files with Bun against the local Supabase
// stack (`supabase start`). Extra arguments go to `bun test`; name files to run
// only those: `pnpm test:integration elo`.

import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";

// Replays every group in the database, so it runs alone, after the other files:
// alongside them it slows their concurrent refreshes past the statement timeout.
const WHOLE_DATABASE = "competition-reconciliation.integration.test.ts";

// Read once here, not in each test file: the CLI takes over a second to start.
const status = JSON.parse(
  execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
    cwd: path.resolve(import.meta.dirname, "../../.."),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }),
);

// The running stack's keys replace any placeholder build values.
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  SUPABASE_JWT_SECRET: status.JWT_SECRET,
  SUPABASE_DB_URL: status.DB_URL,
};

function bunTest(...args) {
  const run = spawnSync("bun", ["test", "--environment=node", "--timeout=30000", ...args], { env, stdio: "inherit" });
  if (run.error) throw run.error;
  return run.status ?? 1;
}

const named = process.argv.slice(2);
const results = named.length
  ? [bunTest("--path-ignore-patterns=.next/**", ...named)]
  : [
      bunTest("--parallel=4", "--path-ignore-patterns=.next/**", `--path-ignore-patterns=**/${WHOLE_DATABASE}`, ".integration.test.ts"),
      bunTest("--path-ignore-patterns=.next/**", WHOLE_DATABASE),
    ];
process.exitCode = results.some((status) => status !== 0) ? 1 : 0;
