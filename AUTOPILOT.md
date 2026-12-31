# Autopilot

Project settings for the global `autopilot` skill. These override its defaults.
Everything in `AGENTS.md` still applies (Next.js docs, Linear and PR rules).

## Basics

- Base branch: `main`. Merge method: `gh pr merge <n> --squash --delete-branch`.
- Linear team: MAR. Confirm the issue belongs to Padelaso before starting.
- Monorepo (pnpm 12 + Turbo): `apps/app` (Next.js web app), `apps/marketing`
  (Next.js, port 3001), `apps/mobile` (Expo dev client + watchOS target),
  `packages/domain`, `packages/data`, `packages/i18n` (message catalogs),
  `supabase/` (migrations, pgTAP tests).
- Read `PRODUCT.md` before any UI work: mobile-first, playful, retro.

## Worktree setup

Copy from the main checkout into each new worktree (gitignored, never
commit): `.env.local`.

Mobile: reuse the installed `Padelaso Dev` dev client (scheme
`padelaso-dev`) for JS-only changes and run only Metro from the worktree
(`pnpm --filter @padelaso/mobile dev --port <free port>`). Rebuild with
`pnpm mobile:ios` only when the change touches `app.config.ts`, `plugins/`,
`modules/`, `targets/`, `eas.json`, or native dependencies. Watch changes
(`targets/`, Swift) always need a native build.

## Commands

CI runs the same steps as `pnpm check`, split into two parallel jobs (`code` and
`database`) behind the required `check` job. Run it all before opening the PR
(needs Docker for local Supabase; `pnpm db:start` also starts Colima when it is
installed and stopped):

```bash
pnpm db:start
pnpm check          # lint, typecheck, build, test, test:db, test:integration
```

Worktrees share the main checkout's `.turbo/cache`, so a new worktree replays
whatever another one already checked. Don't pass `--cache-dir` or set `cacheDir`:
either one turns the sharing off.

Turbo runs at most 4 tasks at once (`concurrency` in `turbo.json`): at its
default of 10, `pnpm check` ran out of memory (exit 137) next to other agents.
On a busy machine, add `--concurrency=2`.

For a fast loop, scope with Turbo/pnpm filters, e.g.
`pnpm --filter @padelaso/domain test`, `pnpm --filter @padelaso/app test`.
The web apps' Turbo `typecheck` waits for their own `build`, so `bun check` reads
finished route types in `.next/types` instead of files `next build` is
rewriting. Root `pnpm typecheck` therefore builds `apps/app` and
`apps/marketing` first; `pnpm --filter @padelaso/app typecheck` skips that
and checks against whatever `.next/types` is already there.
Without Supabase env vars, `build` needs the CI placeholders:

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=local-test-anon-key \
SUPABASE_SERVICE_ROLE_KEY=local-test-service-role-key \
pnpm build
```

- Web dev server: `pnpm dev` (app on `https://app.padelaso.localhost`),
  `pnpm dev:marketing` (`https://marketing.padelaso.localhost`), via portless.
  In a worktree the branch is a subdomain; run `pnpm exec portless list` for the
  exact URL. If the proxy is not running, ask the user to start it with
  `pnpm exec portless proxy start --https` (it needs sudo once).
- iOS: `pnpm mobile:ios` builds the dev client, `pnpm dev:mobile` starts Metro.
  Scheme `padelaso-dev`, bundle ID `com.padelaso.mobile.dev`.
- Watch: `pnpm --filter @padelaso/mobile watch:test` (Swift).
- Never point local runs at the hosted Supabase project. Use the local stack.

## Verification

- Domain logic (scoring, stats, rankings) lives in `packages/domain`: unit
  test (`bun test`) first, failing on base.
- SQL migrations, RLS, constraints, functions and RPC contracts: pgTAP test in
  `supabase/tests` (`pnpm test:db`), including a test that a non-member
  **cannot** read or write.
- Data access: integration test (`pnpm test:integration`) against local
  Supabase, only when the app's own code must run against the real stack.
- Mobile UI: run on the iOS Simulator. In T3 Code, use the device tools and
  release the device with `device_close` (and stop Metro) when done.
- Web UI: run the app and check a phone-sized viewport first, then desktop.

### Signing in on the iOS Simulator (local stack)

Debug builds pointed at a local Supabase stack show a **Development sign-in**
form (email and password) under Google and Apple. Release builds and the
hosted project never show it.

With the stack running and `Padelaso Dev` installed, one command seeds the
accounts, starts Metro, opens the app and signs in:

```bash
pnpm device:session --agent-device <path> --as member   # or admin
```

`<path>` is the `agent-device` command that `device_open` returned. It picks a
free port from 8091, refuses a hosted backend, and prints the Metro log and how
to stop it. Metro keeps running, so later JS edits only need a reload. After
that, wait for what you expect on screen (`agent-device wait text "…"`, or
`--settle` on a press) instead of a fixed `sleep`.

By hand, or when the command fails:

1. Start the stack: `pnpm db:start`.
2. Seed the test accounts (safe to run again; it resets their passwords):
   `pnpm --filter @padelaso/mobile seed:local`. It creates
   `admin@padelaso.test` (admin) and `member@padelaso.test` (member) of
   «🎾 Grupo de prueba», both with password `padelaso-local`, and prints the
   Metro command for this stack.
3. Start Metro from the worktree with the local values in the environment
   (don't edit the main checkout's `apps/mobile/.env.local`):
   `EXPO_PUBLIC_APP_ENV=development EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from supabase status -o env> pnpm --filter @padelaso/mobile dev --localhost --port <free port>`.
   Values set in the shell win over `apps/mobile/.env.local`:
   `apps/mobile/metro.config.cjs` keeps the `.env` files out of the bundle,
   which otherwise let them win (MAR-412). Before opening the app, check that
   Metro printed `Padelaso mobile: Supabase backend 127.0.0.1:54321`. Any
   other host is a hosted project: stop Metro and don't sign in.
   Don't set `CI=1`: Metro then stops watching and serves stale code.
4. Open the installed dev client at that Metro URL
   (`padelaso-dev://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A<port>`),
   scroll to **Development sign-in**, and sign in. iOS then offers to save
   the password: tap **Not Now**. If the home screen says the groups couldn't
   load, tap **Try again**.
5. Sign out from **Account settings** to switch between the admin and the
   member.

## Evidence

- Mobile UI: Simulator screenshots before/after (iPhone size); recording for
  match-recording or scoring interactions.
- Web UI: before/after screenshots, mobile viewport first.
- Scoring, match lifecycle, auth/session or MCP flows: Mermaid diagram
  (`sequenceDiagram` for client ↔ Supabase calls, `stateDiagram-v2` for match
  state), before and after.
- Migrations: the migration's effect in a short table (tables/policies/
  functions added or changed) and the pgTAP output.

## Vercel Preview

- Previews: `on-demand`. Vercel builds `main` only (`git.deploymentEnabled`
  in `apps/app/vercel.json` and `apps/marketing/vercel.json`), so PRs get
  no Git Preview and no Vercel checks. The free plan allows 100
  deployments a day across the team, and Previews for every push used
  them up. Daily deployment budget: 80.
- Keep **Skip deployment** off in both Vercel projects (Build and
  Deployment → Root Directory). When it's on, Vercel records a cancelled
  deployment for every push that doesn't affect a project, PR branches
  included, before it reads `git.deploymentEnabled`, and those use up the
  daily limit too (MAR-659). Off, a push to a branch makes no deployment
  and a merge to `main` makes one per project (about 1 minute each).
- A merge that can't change a site doesn't build it: `ignoreCommand` in each
  `vercel.json` runs `scripts/vercel-skip-build.sh`, and Vercel shows that
  deployment as Canceled, which is expected. Redeploying the same commit always
  builds, such as after changing an environment variable.
- When Vercel refuses a production deploy over the limit, the hourly
  `Redeploy refused` workflow (`.github/workflows/redeploy-refused.yml`)
  opens a GitHub issue assigned to the owner, asks Vercel to deploy `main`
  again until it accepts, and closes the issue. To try at once:
  `gh workflow run redeploy-refused.yml`. It calls one Vercel deploy hook
  per project, for `main`, kept in the `VERCEL_DEPLOY_HOOK_PADELASO` and
  `VERCEL_DEPLOY_HOOK_PADELASO_MARKETING` Actions secrets. A hook URL can
  only start a deploy of `main`, but anyone who has it can use up the
  limit: never print or commit it.
- `vercel-watch` deploys a Preview only when the PR changes what people
  see, and only for the affected projects: `padelaso` from `apps/app`,
  `padelaso-marketing` from `apps/marketing`. A change to a shared package
  deploys only the app whose pages it changes. The mobile app has no
  Preview.
- Depth: `read-only`. Previews talk to the hosted Supabase project, so
  never sign in with a real account, submit forms, create matches, or
  trigger any write. Load the touched pages and check rendering, console
  and network errors only.
- Interactions and data flows are checked locally, after CI is green, in
  the worktree, for every PR that touches `apps/app` or `apps/marketing`
  (even when the Preview is skipped): start the local Supabase stack and
  the dev server for each app the PR touches (`pnpm dev`,
  `pnpm dev:marketing`; see Commands). Load the touched pages at a
  phone-sized viewport, then desktop, and check rendering, console and
  network errors. The local stack holds seed data only, so signing in
  with a seeded user and exercising writes is fine.
- `pnpm check` already runs each app's production build; the dev server
  covers how the pages behave.
- Say in the PR which URLs you loaded locally, and give the Preview URL,
  or why there is none.

## Production monitoring

- Vercel projects: `padelaso` (web app) and `padelaso-marketing`
  (https://padelaso.com). Get the app's production domain from the Vercel
  project (`list_project_domains`) rather than guessing it.
- After a merge: deployment Ready for each project the PR touched (the
  merge to `main` is the first Vercel deployment of the change), smoke
  the touched pages, Vercel runtime errors for 15 minutes, plus Supabase
  MCP `query_logs` (API, auth, Postgres) and `get_advisors` (security) for
  the production project.
- Sentry's `database-jobs` cron monitor alerts when a scheduled database job
  keeps failing, when notifications can't be sent, or when the database stops
  checking in (MAR-824). To see which, read-only:
  `select * from private.health_problems()`. The address it checks in with is
  the one row of `private.health_monitor`.
- PostgREST's «Warp server error: Thread killed by timeout manager» lines
  alone don't mean a request failed (MAR-443). In the sample below they most
  likely came from Warp's timeout manager closing keep-alive connections
  from Supabase's API gateway after 30–60 s without a request: the logs
  don't say which connection each line belongs to, but the lines fall on the
  manager's 30-second tick and rise and fall with traffic. In the 24 hours
  to 23:30 UTC on 8 December 2026 there were 229 of them, while all 2,117
  `/rest/` requests in `edge_logs` returned 200 (slowest 979 ms), Postgres
  logged no cancelled statement, and no route or RPC turned up as affected.
  In two quiet periods a line came about 50 s after the last request: a
  burst of `rpc/hit_mcp_rate_limit` calls ended 02:01:47 and the line
  followed at 02:02:38; another ended 17:01:30, line at 17:02:20.
- So don't count these lines; look for the failures themselves. A stalled
  upload or a response cut off midway can also end in this line, and the
  gateway may still log it as 200. Check `edge_logs` for 5xx on `/rest/`
  and for responses near the role's statement timeout, `postgres_logs` for
  SQLSTATE `57014` («canceling statement due to statement timeout»), and
  Vercel runtime errors for failed Supabase calls. A jump in these lines
  without more traffic is worth a look too.
- Logged-in check (production app: https://app.padelaso.com):
  - Session: the owner's account, limited to the **Test** group
    (`c17cb001-331b-4af7-a5ce-cc096ba7fafe`). The saved state in
    `~/.autopilot/auth/padelaso.json` holds only `app.padelaso.com` cookies
    and storage, no Google login.
  - **One run at a time.** Several runs can monitor production at once, and
    they all load the same refresh token. Supabase rotates it on every
    renewal, and a reused old token revokes the whole session (this logged
    the session out on 9 December 2026). So run the check only through
    `scripts/autopilot-prod-session.sh`, which holds the machine-wide lock
    `~/.autopilot/auth/padelaso.lock` from loading the state to saving it.
  - **One session per machine.** Padelaso threads run on the owner's Linux
    machine and on their Mac. Each keeps its own `padelaso.json` from its
    own sign-in, so each has its own Supabase session. The lock only covers
    one machine, so two machines holding copies of one session would revoke
    it. Never copy the state from one machine to another, or keep a copy
    after moving it. The script needs `perl` and `jq`; macOS 15 and later
    ship both.
  - Start: `scripts/autopilot-prod-session.sh start "<PR or issue>"`. It
    waits up to 5 minutes for the lock, loads the state into the
    `autopilot-padelaso` browser session, opens the app, and prints a
    `LOCK_TOKEN`. If it exits with 75, another run held the lock: skip the
    check and say so in the report. Never load the state any other way, and
    never pass `--state` or `--restore` yourself: a load outside the lock is
    what revokes the session.
  - Then drive the browser with
    `agent-browser --session autopilot-padelaso ...` and work quickly: the
    lock frees itself after 20 minutes, so a crashed run can't block the
    others for longer.
  - Before every page, confirm the header shows the **Test** group. If
    any other group appears, stop, take no screenshots, finish (below), and
    report it. Never use the group switcher.
  - Read-only: open the home, matches, players and stats pages. Never
    record a match, edit a group or player, or change settings.
  - **Always finish**, including after a skip or an error:
    `scripts/autopilot-prod-session.sh finish <LOCK_TOKEN>`. It saves the
    renewed state (only `app.padelaso.com`, mode `600`), closes the browser
    and releases the lock. Without the save, the next run would load a
    token that's already been replaced.
  - If `finish` says the lock expired, it did not save: say in the report
    that the session may now be stale. If it says logged out, it kept the
    old file.
  - Logged out (login page shown): finish, skip the check, say so, and ask
    the owner to refresh the session. Never type credentials or start a
    Google sign-in: Google blocks automated browsers.
  - All players and matches in the Test group are fake, so its
    screenshots may be used as PR evidence. Crop to the app; never show
    other groups, emails, or tokens.
- Refreshing the session (one machine at a time, for the machine whose
  `padelaso.json` is missing or logged out). The owner signs in by hand;
  an agent on that machine installs the state.
  1. Owner: open a throwaway browser profile with sync off and the
     debugging port on. On the machine that needs the session if you're at
     its screen; otherwise on the Mac, and step 2 copies it over.
     - Mac: `mkdir -p -m 700 ~/.autopilot/auth && open -na "Google Chrome" --args --user-data-dir="$HOME/.autopilot/auth/padelaso-chrome" --disable-sync --disable-extensions --no-first-run --no-default-browser-check --remote-debugging-port=9333 https://app.padelaso.com/login`
     - Linux: `mkdir -p -m 700 ~/.autopilot/auth && chromium --user-data-dir="$HOME/.autopilot/auth/padelaso-chrome" --disable-sync --disable-extensions --no-first-run --no-default-browser-check --remote-debugging-port=9333 https://app.padelaso.com/login`

     Sign in to the app with Google and pick the Test group. If the browser
     offers to sign in to it or turn on sync, decline.
  2. Owner, in a terminal on the same machine as the browser: export only
     `app.padelaso.com` (cookies, including `padelaso_active_group_id`, and
     storage) to a staging file, never straight over the live one:
     ```sh
     umask 077
     npx -y agent-browser --cdp 9333 state save /tmp/padelaso-full.json \
       && jq '{cookies: [.cookies[] | select(.domain == "app.padelaso.com" or .domain == ".app.padelaso.com")],
               origins: [.origins[] | select(.origin == "https://app.padelaso.com")]}' \
          /tmp/padelaso-full.json > ~/.autopilot/auth/padelaso.incoming.json \
       && rm /tmp/padelaso-full.json
     ```
     If the session is for the other machine, move it there and keep no
     copy: `scp ~/.autopilot/auth/padelaso.incoming.json <host>:.autopilot/auth/ && rm ~/.autopilot/auth/padelaso.incoming.json`.
  3. Owner: quit that browser instance right away (an open tab renews the
     token within the hour and the export goes stale), then
     `rm -rf ~/.autopilot/auth/padelaso-chrome` (it holds the Google login).
     Quitting doesn't sign out, so the export stays valid.
  4. Agent, on the machine that got the file: check the staging file holds
     only `app.padelaso.com` and the Test group cookie (names and domains
     only, never values), then install it under the lock so no run is
     mid-check. `flock(1)` isn't on macOS, so use Perl on both:
     `cd ~/.autopilot/auth && perl -MFcntl=:flock -e 'open(my $f, ">>", "padelaso.lock") or die $!; flock($f, LOCK_EX) or die $!; rename("padelaso.incoming.json", "padelaso.json") or die $!; chmod(0600, "padelaso.json")'`.
     Verify with a normal check (start, confirm the Test group on the home
     page, finish).

## Migrations

Migrations live in `supabase/migrations/`. Nothing applies them on merge.
Production is the Supabase project `avznvjohrzroiskkypwf` ("Padelaso").

**Apply route: the Supabase CLI**, logged in on the owner's machines, with
`--project-ref avznvjohrzroiskkypwf`. It needs no database password (it
uses a temporary login role). Since CLI 3.5 a write from an agent stops
with `HostedMutationConsentRequiredError` until `--yes` is passed; the safe
list below is the owner's consent, so pass `--yes` only for a migration that
meets it, and never on a dry run. Never run
`supabase link`, and never pass `--db-url` or a password. Don't apply with
the Supabase MCP (`apply_migration`, or writes through `execute_sql`): its
confirmation prompts expire after 10 minutes and ask again after the owner
already answered. The CLI writes to `~/.supabase`, so run it outside a
sandbox.

Read-only, what production has applied:
`pnpm exec supabase migration list --project-ref avznvjohrzroiskkypwf`, or
the Supabase MCP `list_migrations`. If auto mode blocks a read-only MCP
call, use the CLI instead.

**The `Production migrations` check** (`.github/workflows/production-migrations.yml`,
required on `main`) fails while a PR adds a file under `supabase/migrations/`
whose version isn't in production's `supabase_migrations.schema_migrations`,
and names each pending version. PRs without migrations pass it. Once the
migration is applied under the file's version, run
`gh workflow run production-migrations.yml`: it re-runs the failed check on
every open PR (an hourly schedule does the same). GitHub can't re-run a check
older than 30 days: close and reopen that PR to start a fresh one. Never edit
or skip the check to get a PR merged. Fork PRs don't get the token, so a fork
PR with a migration stays red: push its branch to this repository and open the
PR from there.

It reads production's migration history from the Supabase Management API
with the `SUPABASE_MIGRATIONS_READ_TOKEN` Actions secret. The owner creates it
once: a scoped access token (Account → Access Tokens) limited to the
production project, with only **Migrations: Read only**, never a Legacy
token. Set it with `gh secret set SUPABASE_MIGRATIONS_READ_TOKEN`, then add
`Production migrations` to the required checks of the "Protect main" ruleset
and of the `main` branch protection.

The check is meant to fail on a PR with a migration until the apply step
below. For autopilot, a failing `Production migrations` check that lists only
this PR's own migrations doesn't count as a CI failure: keep going through
CI, the Preview check, late reviews and the migration verdict, apply the
migration (if it's safe), re-run the check, and merge only when it's green.
Every other check must still be green before that.

**Safe migrations: apply them yourself, then keep going to the merge.** This
overrides the "never apply a migration yourself" rule in `autopilot`,
`safe-merge` and `check-migrations` for this repo. Don't ask the user.

A migration is safe only when all of these hold:

- `check-migrations` says **run before merge**: the code on `main` keeps
  working against the new schema.
- It only adds: new tables, new nullable columns or columns with a default,
  new indexes, comments, and new `security invoker` functions or views. It
  doesn't drop, rename or change the type of anything, and it doesn't
  backfill or rewrite existing rows.
- It doesn't widen access to existing data. Each new table has RLS enabled,
  policies scoped to the owner or group members, nothing granted to `anon`
  unless the issue asks for it, and the MAR-144 "OAuth clients have no
  access" policy. Grants and policies on existing tables stay the same.
- It adds no `security definer` function and changes no existing function.
- A pgTAP test covers it, including a test that a non-member **cannot** read
  or write, and `pnpm test:db` passes after `supabase db reset`.
- Production has applied every earlier migration on `main`. If one from
  another PR is pending, stop and ask; don't apply it.

Apply it at the very end, when CI, the local Preview check and sol-loop are
green and nothing else blocks the merge:

1. Confirm the file on the PR head is the one CI tested, and work in the
   PR's worktree, up to date with `origin/main`.
2. Dry run: `pnpm exec supabase db push --project-ref avznvjohrzroiskkypwf --dry-run`.
   It must list exactly this PR's migration files and nothing else. If it
   lists another file, or fails (e.g. production has a migration this
   checkout doesn't), stop and ask; don't repair the history.
3. Apply: the same command with `--yes` in place of `--dry-run`:
   `pnpm exec supabase db push --project-ref avznvjohrzroiskkypwf --yes`. It applies the files
   unchanged and records each under its file timestamp. Save the full
   output in `.autopilot/`. Delete `supabase/.temp/linked-project.json`
   afterwards if the CLI created it.
4. Check it read-only: `list_migrations`, the new objects, RLS and policies,
   the privileges for `anon` and `authenticated`, and `get_advisors`
   (security) for new findings.
   `migration list` must show the version on both sides.
5. Run `gh workflow run production-migrations.yml` and wait for the PR's
   `Production migrations` check to turn green.
6. Set the PR's **Migrations** section to "Applied to production on
   <date>" with what you checked, and set the marker to
   `migrations=applied`. Then run `safe-merge` with the verdict "run before
   merge, applied".

If the merge doesn't happen afterwards, the PR stays open; say in the report
that the migration is already in production. If the apply fails, stop, leave
the PR open and tell the user. Don't retry with edited SQL.

Anything that isn't safe by this list (drops, renames, backfills, changes to
existing RLS, grants or `security definer` functions, "run after merge"):
leave the PR open and ask the user, as before.

## Merge rules

Auto-merge allowed at **low** risk when all checks are green. PRs have no
Git-built Vercel checks (see Vercel Preview); their absence is expected, not
a missing check. Never auto-merge when the PR touches the items below. A safe migration
that you applied as described under **Migrations** is the exception: the RLS,
policies, grants and `security invoker` functions it adds don't block the
merge either.

- `supabase/migrations/` (production data, hard to roll back),
- RLS policies, `security definer` functions, grants, or public RPCs,
- auth or sessions (`apps/mobile/AUTH.md` area, Google sign-in, OAuth
  consent, MCP scopes or tools that write data),
- `eas.json`, signing, app identifiers, or the watch target,
- env var handling or anything that could expose a service role key,
- CI (`.github/workflows/`, `.github/scripts/`).

## Don't

- Commit `.env*`, Supabase keys, or captures.
- Show real player names or emails in screenshots; use seed/test data.
- Use a hosted backend for tests or evidence.
