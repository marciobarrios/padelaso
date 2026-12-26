# Padelaso

## Next.js

`apps/app` and `apps/marketing` run a Next.js version whose APIs, conventions and file structure may differ from your training data. Before writing Next.js code in either app, read its `AGENTS.md` and the relevant guide in that app's `node_modules/next/dist/docs/` (`next` isn't installed at the repo root).

## Copy and languages

- Text people read lives in the message catalogs, never in components. The web app and the native app share `packages/i18n/messages/<locale>.json`; the marketing site has its own in `apps/marketing/messages/`.
- To add a message: write the Spanish in `es.json` first, under the namespace for its area (`common`, `matches`, `stats`, …), then add the English, Catalan, Portuguese, French, Italian and German (`pnpm --filter @padelaso/i18n translate` drafts them) and follow `packages/i18n/GLOSSARY.md`. Read it with `useTranslations` / `getTranslations` (next-intl) on the web and `useTranslations` (use-intl) on the phone. `packages/i18n/README.md` has the details.
- When moving existing copy, keep the Spanish word for word. `@padelaso/domain` returns codes and values, never sentences.
- `pnpm lint` fails on text written in JSX or in `aria-label`, `placeholder`, `title`, `alt`, `accessibilityLabel`, `accessibilityHint`, `label` and `description`, and in the screen titles of `options` and `screenOptions` (`title`, `headerTitle`, `headerBackTitle`, `tabBarLabel`, `drawerLabel`; rule in `packages/eslint-config/copy.js`). Other props, object fields such as `{ label: "home" }`, and strings passed to functions aren't checked, so keep their text in the catalogs too. Tests are exempt, and so is text made only of numbers, symbols or the words Padelaso, Elo and MVP. For text that really is the same in every language (a sample name), add `// eslint-disable-next-line padelaso/no-literal-copy -- <why>`.

## Tests

- Add a test only for a rule a reader can't verify from the diff. It must meet at least one of: an external boundary (Supabase, PostgREST, Auth, a provider or file format), money, auth, permissions, data loss or privacy, concurrency, time zones or ordering, a large input space (parsers, formatters, validators), a regression that actually happened (cite the issue), or a public contract others depend on (MCP tools, native API, app links). Everything else is checked by reading.
- One test per behavior, at the strongest boundary that owns it. Prefer a new row in an existing table test over a near-copy. Don't repeat a check that a shared wrapper or another layer already owns.
- No tests for private helpers, restated constants or copy, mock call arguments, or what TypeScript already guarantees. Removing or moving code needs no test that it's gone.
- A bug-fix regression test must fail on the code before the fix.
- No sleeps, retries or raised timeouts. Await the real signal, or control the clock with fake timers.
- Database rules (RLS, RPC contracts, constraints) belong in `supabase/tests` (pgTAP). Use `*.integration.test.ts` only when the app's own code must run against the real stack.

## Supabase migrations

- Nothing applies `supabase/migrations/` on merge. The required `Production migrations` check fails while a PR adds a migration that production hasn't recorded, and lists the pending versions.
- Apply a migration to production yourself only when it meets every condition of the safe list in the **Migrations** section of [AUTOPILOT.md](AUTOPILOT.md), using the steps there; for any other migration, leave the PR open and ask the user, because a production schema change is hard to roll back. Once it's applied under the file's version, run `gh workflow run production-migrations.yml` to re-run the check on open PRs. Never edit or skip the check to merge.

## Linear issues and pull requests

- For every PR that completes a Linear issue, include a closing keyword and the issue identifier in the PR description, on its own line: `Fixes MAR-43` (replace with the actual issue ID). Use one line per completed issue, and preserve these lines when editing the description.
- Use `Refs MAR-43` for partial work that should leave the issue open. Closing keywords belong only on PRs that complete the issue.
- Before handing off a PR, verify that its description contains the intended closing lines and that Linear shows the PR linked with a closing relationship. A bare issue ID, URL, or PR comment is not a substitute for the closing line.
- Linear's team workflow must map **On PR or commit merge** to **Done** for automatic completion. If a merged PR left an issue open, verify the merge, repair the link, and confirm the final issue status; do not claim automatic completion without checking it.

Reference: [Linear GitHub integration](https://linear.app/docs/github).

## Waiting

Wait for the event, not for a guessed time: a `sleep` is either too short, so you wait again, or keeps you waiting after the work is done.

- Vercel deployment: `vercel inspect <deployment url or id> --wait --timeout 10m` returns when the build finishes (Previews take about 1 minute). `vercel deploy` already waits.
- PR checks: the harness's PR watch when it has one (T3 Code: `watch_pull_request`), otherwise `gh pr checks <n> --watch --fail-fast`.
- Your own build, test run or server: run it in the background and act on its completion notice. For a server, poll its port or log every second with a time limit.
- Simulator or emulator: `agent-device wait text "…"` (or a selector) for what should appear, or `--settle` on the press or fill. Keep a fixed delay only when the timing itself is what you're testing, such as an animation frame.

## Simulators and emulators

- When you finish testing on an iOS Simulator or Android Emulator, release it before your final reply: close every device you opened (in T3 Code, `device_close`). An open device keeps its claim, and other threads get `DEVICE_IN_USE` until it is released.
- Release only devices you opened. Never close another thread's session unless the user asks.
- Also stop any dev server you started for device testing.

## Shared machine

Several agents run on the same computer, so what one leaves behind slows the others.

- `/tmp`, scratchpads included, is held in memory on the Linux machine. Keep only small files there. Put extra worktrees, dependency installs, builds and recordings on disk, under `~/.t3/worktrees/padelaso/`, and remove them when you finish.
- Before your final reply, stop what you started: dev servers, Metro, browsers, emulators you booted, and any extra Supabase stack (one with its own `project_id`: `pnpm exec supabase stop --no-backup --workdir <dir>`). Leave the shared `padelaso` stack and anything you didn't start.
- While you iterate, run one package's task (`pnpm --filter @padelaso/domain test`). Run the full `pnpm check` once, before the PR, and not at the same time as a native build.

## Saved browser session for Padelaso

- Before declaring an authenticated browser check blocked, read the **Production monitoring** section of [AUTOPILOT.md](AUTOPILOT.md), even outside an autopilot run. It documents the saved `agent-browser` state at `~/.autopilot/auth/padelaso.json` (one per machine: Linux or Mac) and the only supported way to load, save and refresh it.
- The state is local to this machine; check that it exists. Never print, commit, upload or copy its cookies or tokens into the repository.
- Its authorization is limited to read-only production checks in the **Test** group. It does not authorize Preview sign-in, settings changes, revoking connections, or other writes. Follow the documented page scope and group checks.
- Load and save the state only through the locked start and finish steps in that section, and always finish, even after an error: Supabase rotates refresh tokens, so loading a second copy revokes the session. If the lock stays held, skip the check and say so. If the session has expired, report it and follow the documented owner refresh flow.
