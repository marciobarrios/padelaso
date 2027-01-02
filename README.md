# Padelaso

Padelaso is a playful match tracker for groups of friends who play padel. This
repository is a pnpm/Turborepo monorepo containing the public marketing site,
the authenticated product, an Expo mobile app, and shared framework-neutral game logic.

## Workspace

```text
apps/
├── app/                    # Next.js product → app.padelaso.com
├── marketing/              # Next.js landing page → padelaso.com
└── mobile/                 # Expo iOS/Android development client
packages/
├── domain/                 # Types, events, scoring and statistics
├── eslint-config/          # Shared Next.js ESLint configuration
└── typescript-config/      # Shared TypeScript configuration
supabase/
├── migrations/             # Shared database schema history
└── tests/                  # pgTAP policy and mutation coverage
```

The product uses **Next.js 16**, **React 19**, **TypeScript**, **Supabase**,
**Tailwind CSS 4**, and **shadcn/ui**. Both web applications deploy independently
on Vercel while Turborepo coordinates local and CI tasks.

## Getting started

### Prerequisites

- Node.js 26.13.1, Bun 1.5.0 and pnpm 12.23.0, pinned in `mise.toml` (run `mise install`)
- A Supabase project for the authenticated application
- Docker or Podman for the local Supabase test stack

Install all workspaces:

```bash
pnpm install
```

Create `apps/app/.env.local` with the product credentials:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

`SUPABASE_SERVICE_ROLE_KEY` is required only for server routes that explicitly
use the administrative client. Never expose it with a `NEXT_PUBLIC_` prefix.

Once the iOS app is on the App Store, set `NEXT_PUBLIC_APPLE_APP_ID` to its
numeric Apple ID on both Vercel projects (`padelaso` and `padelaso-marketing`)
and redeploy. Safari on iOS then shows Apple's Smart App Banner, and the
marketing footer and the web login page link to the App Store. Leave it empty
until then: both sites omit the banner and the link.

## Development

```bash
pnpm dev                 # Product at https://app.padelaso.localhost
pnpm dev:marketing       # Marketing at https://marketing.padelaso.localhost
pnpm dev:all             # All applications, including Metro
pnpm dev:mobile          # Metro for an installed native development client
pnpm mobile:ios          # Compile/install an iOS development client
pnpm mobile:android      # Compile/install an Android development client
pnpm lint                # Lint every relevant workspace
pnpm typecheck           # Type-check the dependency graph (builds the web apps first)
pnpm build               # Build every workspace
pnpm test                # Run domain and component behavior tests
pnpm test:db             # Run pgTAP against the local Supabase stack
pnpm check               # Lint, type-check, build, and run every test
```

Web dev servers run through [portless](https://portless.sh), which gives each
app a stable HTTPS `.localhost` name instead of a port. The first run needs
`sudo` once to bind port 443 and trust its local certificate; if a non-interactive
run fails with "no TTY is available for sudo", start the proxy yourself with
`pnpm exec portless proxy start --https`. In a git worktree the branch becomes a
subdomain, for example `https://fix-ui.app.padelaso.localhost`, so worktrees can
run side by side. `pnpm exec portless list` shows the running URLs, and
`PORTLESS=0 pnpm dev` skips the proxy and serves on a plain port.

Tests, lint and type checks run on [Bun](https://bun.com)'s built-in tools: `bun test`,
`bun lint` (with each workspace's ESLint config) and `bun check`. `mise.toml` pins the
version, and `mise install` installs it. pnpm still manages the packages, and the apps
still run on Node. The mobile tests stay on `node --test`.

Database tests require the disposable local stack to be running:

```bash
pnpm db:start
pnpm test:db
pnpm db:stop
```

`pnpm db:start` runs `supabase start`, and first starts Colima when Docker is
not running and Colima is installed.
It starts only the services the apps and tests use; `pnpm db:start --full` adds
Studio, Mailpit, Storage and the rest. A stack that's already running keeps its
services until `pnpm db:stop`.

`pnpm check` includes `pnpm test:db`, so start the local stack before running the
complete gate. CI creates and tears down its own stack automatically.

Run a single workspace directly when needed:

```bash
pnpm --filter @padelaso/app build
pnpm --filter @padelaso/marketing dev
pnpm --filter @padelaso/domain typecheck
```

The included Superset setup links the developer's existing root `.env.local`
into `apps/app/.env.local` and then installs the workspace.

## Shared domain package

`@padelaso/domain` is deliberately independent of React, Next.js, and Supabase.
Use its explicit subpath exports:

```ts
import type { Match, Player } from "@padelaso/domain/types";
import { EVENT_CONFIGS } from "@padelaso/domain/events";
import { getSetWins } from "@padelaso/domain/matches";
import { calculatePlayerStats } from "@padelaso/domain/stats";
```

Browser utilities, database mapping, authentication, and UI components remain
inside `apps/app`. The Expo app in `apps/mobile` consumes this package directly without web runtime imports.
See [the mobile setup guide](apps/mobile/README.md) for native toolchains,
development builds, backend settings, and native-source ownership.

## Deployment

Create two Vercel projects from this repository:

| Project | Root directory | Domain | Environment |
| --- | --- | --- | --- |
| Marketing | `apps/marketing` | `padelaso.com` | No Supabase secrets |
| Product | `apps/app` | `app.padelaso.com` | Supabase variables |

The product's `apps/app/vercel.json` keeps its server functions in Frankfurt
(`fra1`). The marketing project redirects legacy product pages to the app
subdomain and proxies `/api/*` so existing Apple Shortcuts remain compatible.

Before moving the domains, add
`https://app.padelaso.com/auth/callback` to Supabase Auth's redirect allowlist.
Deploy and verify both projects as previews before changing production DNS.

The product also serves an MCP server at `/api/mcp` for ChatGPT and other assistants: it
reads groups, matches and stats, and records new matches. See [apps/app/MCP.md](apps/app/MCP.md) for its OAuth setup and environment
variables. Set `MCP_RESOURCE_URL` to the `app.padelaso.com` URL so that requests proxied through
the marketing domain advertise the same resource.

Notifications are sent by the product's `/api/notifications/send`, which the
database calls every minute there is something due. Tell each hosted database
where that is, once (without it, nothing is sent):

```sql
insert into private.notification_sender (url)
values ('https://app.padelaso.com/api/notifications/send');
```

## Product features

- Groups with invite codes and admin/member roles
- Match creation, scoring, editing, and sharing
- Memorable in-match events and MVP voting
- Player, pair, rivalry, streak, and event statistics
- Google OAuth through Supabase Auth
- Token-protected APIs used by Apple Shortcuts
- Mobile-first dark interface in Spanish

All group data is protected by Supabase Row-Level Security policies. Database
changes belong in `supabase/migrations`; local environment files and secrets
must remain untracked.
