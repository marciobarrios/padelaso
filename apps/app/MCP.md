# Padelaso MCP server (MAR-98, MAR-99, MAR-158, MAR-159, MAR-160, MAR-205, MAR-245)

Padelaso exposes a remote [Model Context Protocol](https://modelcontextprotocol.io) server so
assistants such as ChatGPT and Claude can read a user's groups, players, match history,
stats, quarterly seasons, Elo ratings and seasonal awards, record new matches, add events to recorded ones, remove a mistaken event and correct a match. Users sign in with their Padelaso account through Supabase
Auth's OAuth 2.1 server. Access is open to all signed-in, non-anonymous users through admitted OAuth clients (manual allowlist or opt-in self-service for ChatGPT, Grok Bot and Claude). Phase 1 (MAR-98) added the
read tools; phase 2 (MAR-99) adds `create_match`; MAR-158 adds `add_match_events`; MAR-159 adds
`remove_match_event`; MAR-160 adds `update_match`, which corrects a match's teams, score, date or
court. The only tool that removes data is `remove_match_event`, one event at a time; no tool
deletes matches, players or groups.

| | |
| --- | --- |
| Endpoint | `POST /api/mcp` (Streamable HTTP, stateless; `GET`/`DELETE` answer per the SDK) |
| Protected resource metadata | `/.well-known/oauth-protected-resource/api/mcp` (also served at `/.well-known/oauth-protected-resource`) |
| Authorization server | Supabase Auth, issuer `<SUPABASE_URL>/auth/v1` |
| AS metadata | `<SUPABASE_URL>/.well-known/oauth-authorization-server/auth/v1` |
| Consent page | `/oauth/consent` |
| Code | `src/lib/mcp/` (config, auth, tools, handler), `src/app/oauth/consent/` |
| Read paths beyond the tables | `public.get_match_detail`, `public.get_group_event_stats`, `public.get_group_competition` (`supabase/migrations/20261202120000_get_group_competition.sql`) |
| Write paths | `public.create_match` (`supabase/migrations/20261114234718_create_match.sql`), `public.add_match_events` (`supabase/migrations/20261117180000_add_match_events.sql`), `public.remove_match_event` (`supabase/migrations/20261118100000_remove_match_event.sql`), `public.update_match` (`supabase/migrations/20261118110000_update_match.sql`) |

Built with `mcp-handler` 2.3, `@modelcontextprotocol/server` 2.4 and Zod 4 on the Node.js
runtime. Every request builds a fresh MCP server, so there is no session store or affinity.

## Configuration

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Existing public project settings. The issuer is derived from the URL. |
| `MCP_RESOURCE_URL` | Canonical MCP URL, e.g. `https://app.padelaso.com/api/mcp`. Must be `https`, or `http` on localhost, and end in `/api/mcp`. Required in production (`VERCEL_ENV=production`): without it the endpoint and its metadata answer `500`. Elsewhere, if unset, the deployment's own origin is used, which suits previews and local development. |
| `MCP_ALLOWED_CLIENT_IDS` | Comma-separated manually approved OAuth client IDs. Retain existing IDs during rollout and rollback. |
| `MCP_SELF_SERVICE_ENABLED` | Exact value `true` additionally admits Supabase DCR clients whose registered callbacks all match the ChatGPT, Cursor (Grok Bot) or Claude policy below. Unset/other values keep manual-only admission. |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing server-only key, additionally used to read OAuth client registration metadata when checking self-service admission. Never forwarded to tools or browsers. |
| `MCP_RATE_LIMIT_PER_CLIENT` | Requests per minute for one user through one OAuth client. Default `60`. See [Rate limits](#rate-limits). |
| `MCP_RATE_LIMIT_PER_USER` | Requests per minute for one user across all their clients. Default `120`. |

Tool data access always uses the caller's token and RLS. The admin client is used only for the
self-service registration lookup, after bearer signature verification (and in server-side consent).

## Authorization

`withMcpAuth` reads the bearer token from the `Authorization` header only; tokens in the query
string are ignored. `verifyMcpAccessToken` (`src/lib/mcp/auth.ts`) then:

1. Verifies the signature and expiry with `supabase.auth.getClaims`. With asymmetric signing
   keys (recommended) this checks the JWKS locally with a per-process cache; with the legacy
   HS256 secret it asks Supabase Auth to validate the token.
2. Requires `iss` to equal the project's issuer, `aud` to include `authenticated`,
   `role = authenticated`, a UUID `sub`, and a non-anonymous user.
3. Requires a `client_id` claim. Supabase adds it only to tokens issued by its OAuth server,
   so ordinary web and native sessions are rejected.
4. Requires the client to pass the shared admission policy below. No user allowlist is required.

Steps 2 and 3 also run on the token's unverified payload before step 1. When self-service is
disabled, the manual client allowlist is checked there too.
Anyone can send a token, and for an unknown key or an HS256 token `getClaims` calls Supabase
Auth, so tokens that could never pass are refused without a network call. Only the verified
claims are trusted afterwards.

| Failure | Response |
| --- | --- |
| Missing, malformed, forged or expired token; wrong issuer, audience or role; no `client_id` | `401`, `WWW-Authenticate: Bearer error="invalid_token", resource_metadata="…"` |
| Client not allowlisted | `403`, `WWW-Authenticate: Bearer error="insufficient_scope", resource_metadata="…"` (not `401`: signing in again cannot fix it) |
| Supabase Auth or JWKS unreachable | `500 server_error` (not `401`, so clients keep the token and retry) |

Tools run with a per-request Supabase client built from the verified token and the anon key
(`createUserSupabaseClient`, shared with the native API). **RLS is the data authority**: a
group the user doesn't belong to is invisible, and the tools report it as "Group not found"
whether it exists or not.

**Cross-group requests are tool errors, not HTTP 403.** The token is valid and the request is
well-formed; only one argument points at data the user can't see. MCP clients treat a 403
`insufficient_scope` as a request to re-authorize with more scopes, which can't help here and
would push users into a sign-in loop. A tool error tells the model what went wrong. HTTP 401
and 403 are reserved for token and account problems.

### Audience binding (investigated, not adopted)

Supabase's authorize endpoint accepts and validates an RFC 8707 `resource` parameter, and the
token endpoint checks it matches, but the issued access token's `aud` is always
`authenticated`. Nothing in the token says it was minted for this MCP server.

A [custom access token hook](https://supabase.com/docs/guides/auth/oauth-server/token-security)
could set `aud` to the MCP resource for our client IDs. It isn't adopted because the same token
must keep working against PostgREST with RLS, and we haven't verified that PostgREST, Realtime
and Storage accept a non-`authenticated` audience. Instead, the server requires an allowlisted
`client_id`. Tokens issued to other OAuth clients of the project are rejected, and Supabase
binds refresh tokens to the client that obtained them.

### Direct database access (MAR-144)

An OAuth access token is an ordinary `authenticated` user JWT plus `client_id`, so a client
holding it can call Supabase's APIs directly, not only `/api/mcp`. Supabase scopes
(`openid email profile phone`) only control identity claims. The database therefore limits
these tokens to what the tools need
(`supabase/migrations/20261115150000_lock_down_oauth_client_tokens.sql`):

- **Restrictive RLS policies** on every `public` table: no inserts, updates or deletes, and no
  reads beyond `groups`, `players`, `matches` and the user's own `user_preferences` row (MAR-323). They apply to the Data API, GraphQL and
  Realtime alike. Security definer functions bypass RLS, so `create_match`,
  `add_match_events`, `remove_match_event` and `update_match` keep working.
- **A Data API pre-request guard** (`mcp_private.check_request`, set as
  `pgrst.db_pre_request` on `authenticator`): OAuth tokens may only `GET`/`HEAD` `/groups`,
  `/players`, `/matches` and `/user_preferences`, `POST /rpc/create_match`, `POST /rpc/get_match_detail`,
  `POST /rpc/add_match_events`, `POST /rpc/remove_match_event`, `POST /rpc/update_match`,
  `POST /rpc/get_group_event_stats`, `POST /rpc/get_group_competition` and
  `POST /rpc/hit_mcp_rate_limit` (the rate limit counter). Anything else is a `403` with code
  `OAUTH_CLIENT_FORBIDDEN`. This covers the other RPCs, which RLS can't, and GraphQL.

Tokens without `client_id` (web and native sessions) pass both layers unchanged. A new tool
that reads another table or calls another RPC must be added to both layers, and a new
`public` table needs its own restrictive policies: `supabase/tests/oauth_client_lockdown_test.sql`
fails until it has them.

Gaps to keep in mind:

- Revoking a grant doesn't invalidate access tokens already issued; they expire within
  `jwt_expiry` (1 hour).

The consent page states the single v1 permission, "leer y registrar partidos": it lists what the connection's tools do (read data,
record matches, add events to recorded ones, remove one mistaken event at a time and correct a
recorded match's date, court, teams or score, after confirmation) and what they don't (delete
matches, change or delete players or groups), never claiming the grant itself is
limited. The marketing privacy page and ChatGPT guide say the same. It is also served with `frame-ancestors 'none'` and
`X-Frame-Options: DENY` (`next.config.ts`) so it can't be framed.

## Rate limits

`/api/mcp` limits every authenticated request (MAR-145), with two budgets per one-minute window:

| Budget | Key | Default | Setting |
| --- | --- | --- | --- |
| Per client | user + OAuth `client_id` | 60 requests | `MCP_RATE_LIMIT_PER_CLIENT` |
| Per user | user, all clients together | 120 requests | `MCP_RATE_LIMIT_PER_USER` |

So two users never share a budget, and a user's second client (say Claude next to ChatGPT) has its
own per-client budget but counts toward the same user total. Every MCP request counts:
`initialize`, `tools/list` and each tool call.

How it works (`src/lib/mcp/rate-limit.ts`): after the token is verified and before the request
reaches the MCP server, the route calls `public.hit_mcp_rate_limit()` with the caller's own token
(`supabase/migrations/20261116010000_mcp_rate_limits.sql`). The function adds one to the user's
and the user + client counters for the current minute in `mcp_private.rate_limit_windows`,
deletes the user's older windows, and returns both counts and the seconds left in the minute. The
app compares the counts with the limits. Counters live in Postgres because serverless instances
share no memory; Vercel Firewall rate limits key on IP or headers, not on verified token claims.

Over either limit the response is `429` with `Retry-After: <seconds until the next minute>` and a
JSON-RPC error body; no tool runs:

```json
{ "jsonrpc": "2.0", "id": null, "error": { "code": -32029, "message": "Rate limit exceeded. Try again in 42 seconds.", "data": { "retryAfter": 42 } } }
```

- Windows are fixed minutes, so a burst across a minute boundary can reach twice a limit.
- Unauthenticated and refused requests (401/403) never reach the counter.
- If the counter can't be reached the request runs (fails open, reported to Sentry): the tools
  need the same database and report its outage themselves.
- A caller who calls the RPC directly with their token (the Data API guard allows it) only spends
  their own budget. Counters are deleted with the user.

**Changing the limits.** Set `MCP_RATE_LIMIT_PER_CLIENT` and/or `MCP_RATE_LIMIT_PER_USER` (positive
integers, requests per minute) in the Vercel project and redeploy. A missing or invalid value uses
the default. The window length is fixed in the SQL function; changing it needs a migration.

## Tools

Read tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`,
`openWorldHint: false`. `create_match` is `readOnlyHint: false`, `destructiveHint: false`,
`idempotentHint: false`, `openWorldHint: false`. `add_match_events` is `readOnlyHint: false`,
`destructiveHint: false`, `idempotentHint: true` (its key is required), `openWorldHint: false`.
`remove_match_event` is `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`
(a retry reports `already_removed`), `openWorldHint: false`. `update_match` is
`readOnlyHint: false`, `destructiveHint: true` (it overwrites recorded values),
`idempotentHint: true` (its key is required), `openWorldHint: false`.
Every tool declares an `outputSchema`.
Results return `structuredContent` and the same JSON as text. Outputs contain display data
only: no invite codes, account IDs, creators or internal fields.

| Tool | Input | Output |
| --- | --- | --- |
| `list_groups` | — | `groups: [{ id, name, emoji }]` |
| `list_players` | `group_id`, optional `name` (case- and accent-insensitive substring) | `group`, `players: [{ id, name, emoji, isYou }]` |
| `list_matches` | `group_id`, optional `player_id`, `limit` 1–50 (default 10), `offset` 0–10000 | `group`, `matches: [{ id, date, court, team1, team2, sets, winner }]`, `nextOffset` |
| `get_match` | `group_id`, `match_id` | `group`, `match` (as in `list_matches`), `events: [{ id, player, type, label }]`, `version`, `url` |
| `get_player_stats` | `group_id`, `player_id`, optional `elo_limit` (default 5), `elo_offset` | `group`, `player`, `matches`, `wins`, `losses`, `undecided`, `winRate`, `currentStreak`, `bestStreak`, `recentForm`, `partners`, `elo` (rating, calibration, rating changes newest first, 5 by default, paged with `elo_offset`; `null` before a rated match), `season` (current season place; `null` when seasons are off or the player has no match in it) |
| `get_group_stats` | `group_id`, optional `period` (`all` default, a year such as `2026`, or a season such as `2026-Q4`, in the group's time zone), `pairs_by` (`matches` default, `winRate`) | `group`, `period`, `matches`, `results` (top 10 players by matches played, unranked), `pairs` (top 5), `rivalries` (top 5 pair-against-pair) |
| `compare_players` | `group_id`, `player_ids` (two), optional `period` | `group`, `period`, `players` (each one's record), `together` (as partners), `against` (on opposite teams) |
| `get_pair_stats` | `group_id`, `player_ids` (two), optional `period` | `group`, `period`, `players`, the pair's record and `currentStreak`, `rivalries` (top 5 opposing pairs) |
| `get_season_standings` | `group_id`, optional `season` (`YYYY-Qn`, default the current season), `limit` 1–50 (default 10), `offset` | `group`, `season` (id, Spanish name and status, dates, `retroactive`, `correctedAt`), `seasons` (newest first), `standings` (`players` by rank with season points and a separate `elo`, `nextOffset`), `awards` |
| `get_elo_ratings` | `group_id`, `limit` 1–50 (default 10), `offset` | `group`, `initialRating`, `calibrationMatches`, `ratedPlayers`, `players` (as the stats page's «Nivel Elo» table: ranked players highest first, then players in calibration with `position: null`; `rating`, `provisional`, `matches`, `lastChange`), `nextOffset` |
| `create_match` | `group_id`, `team1` and `team2` (two player IDs each), `sets` (1–5 of `{ team1, team2 }` games), optional `played_at`, `court`, `events`, `idempotency_key` | `status`, `message`, `group`, `match` (as in `list_matches`), `events`, `url` |
| `add_match_events` | `group_id`, `match_id`, `events` (1–50 of `{ player_id, type }`), `idempotency_key` (UUID) | `status`, `message`, `group`, `match` (as in `list_matches`), `added` and `events` (as in `get_match`), `version`, `url` |
| `remove_match_event` | `group_id`, `match_id`, `event_id`, `expected_version` (from `get_match`) | `status`, `message`, `group`, `match` (as in `list_matches`), `removed` and `events` (as in `get_match`), `version`, `url` |
| `update_match` | `group_id`, `match_id`, `expected_version` (from `get_match`), `patch` (any of `team1` and `team2` together, `sets`, `played_at`, `court` or `null`), `idempotency_key` (UUID) | `status`, `message`, `changed`, `group`, `match` (as in `list_matches`), `events` (as in `get_match`), `version`, `url` |

- `isYou` marks the player linked to the signed-in user, so "my stats" works without exposing
  user IDs.
- Teams list `{ id, name }` per player; `name` is `null` for deleted players. `winner` is `null`
  for ties and unfinished matches.
- Stats reuse `@padelaso/domain/stats` (`calculatePlayerStats`, `getRecentForm`,
  `getPartnerStats`) over the group's full history, so they match the app's player page.
- Group, pair and rivalry stats (MAR-205) use the stats page's own pieces from
  `@padelaso/domain/stats`: the `range` is the page's period filter (`getTimeRangeCutoff`,
  `filterMatchesFrom`), `results` is `getGroupResults` (the page's «Resultados»), pairs are `getPairStats` ordered by
  `sortPairStats` (`winRate` lists only pairs with `MIN_MATCHES_FOR_RATE` matches together),
  rivalries are `getHeadToHeadStats`, and `compare_players`'s `against` is
  `getPlayerVersusStats`: every decided match the two played on opposite teams, whoever their
  partners were. Pair and rivalry counts leave ties out, as the page does. Lists are capped and
  rates rounded to three decimals. Event and MVP stats are not included: OAuth tokens can't read
  those tables (MAR-206).
- Seasons, Elo and awards (MAR-245) are read with `getGroupCompetition`
  (`@padelaso/data/queries`) through `public.get_group_competition`, a security definer function
  that checks membership itself, like `get_group_event_stats`: OAuth tokens still can't read
  `group_rating_events`, `group_season_standings`, `group_season_awards` or call
  `get_group_seasons` directly. It returns the `get_group_seasons` payload (closing any quarter
  that is due first, as the apps' read does) and the projection rows in the apps' order, and the
  data package maps them with the same functions as `getGroupElo`, `getGroupSeasonStandings` and
  `getGroupSeasonAwards`, so the numbers equal what web and native show. A missing group and
  another group's both answer "Group not found".
  - `get_season_standings` defaults to the season the stats page opens on (`defaultSeasonId`),
    lists seasons as its picker does (`buildSeasonOptions`), and refuses a malformed `season` in
    the schema, and a season its picker can't open (unknown, or past without matches) with the group's season IDs. When the group turned seasons off,
    it answers with a tool error that says so; `get_player_stats` then returns `season: null`.
    Elo keeps working either way.
  - Season points and the Elo rating are separate fields with separate descriptions. There is no
    win-rate ranking: the stats page dropped its «Índice» ranking, so the Elo rating is the one
    ranking of playing level, and `results` and `winRate` are records, not positions.
    Display strings (`name`, `statusLabel`, award `name`; Spanish unless the client asks for another language, see Language) follow the
    glossary in `plans/seasons-elo-ux.md`: the domain's `seasonName`, `seasonStatusLabel` and
    `awardName` messages, written with the shared catalog (`seasons`, `awards`); field names stay technical. Ratings
    are whole numbers (`shownElo`) and a change is the difference of the shown ratings, as on the
    match page. No adjustment-factor (K) values are returned.
  - Deleted players (MAR-257) keep their place in past season tables with `name: null` and the
    `elo` they had, as on the web; they are left out of `get_elo_ratings`. The Elo table and rating changes use the domain helpers the
    web uses (`eloLeaderboard`, `shownEloChange`).
  - Awards carry `state` (`live` while the season can still change them, `final` once settled,
    `getSeasonAwardState`) and the stored `evidence`.
  - Ranking cards (MAR-207) are not built yet: every client gets the same structured content
    and JSON text.
- `get_match` (MAR-157) lets a model target one exact match and event for a correction. Events
  keep their recorded order, and unknown (retired) types and deleted players still show, so they
  can be corrected. `version` is the match's revision (`native_private.match_state.revision`):
  triggers bump it on every change to its teams, sets, date, court or events, whoever makes it.
  Tools that change or remove data take it back as `expected_version` to refuse changes based on
  a stale read: `remove_match_event` (MAR-159) and `update_match` (MAR-160). `add_match_events`
  doesn't: appending can't overwrite anything.
  It reads through `public.get_match_detail` (`supabase/migrations/20261117090000_get_match_detail.sql`),
  a security definer function that checks membership itself: OAuth tokens still can't read
  `match_events` directly. A missing match, another group's match and a group the caller isn't in
  all answer "Match not found".
- Match reads live in `@padelaso/data/queries`. Paging and the player filter run in the
  database. Full-history reads page until PostgREST's exact count is reached, so the API's
  `max_rows` cap can't truncate stats.

## Language (MAR-323)

- The labels the tools write from the shared catalog (event `label`, season `name` and
  `statusLabel`, award `name`) follow the user's saved language (MAR-317), then the assistant
  client's `Accept-Language` when Padelaso supports it, otherwise Spanish (`toolLocale` in
  `src/lib/mcp/locale.ts`). Without either, the output is byte-for-byte what it was (the
  `Spanish output (MAR-318)` snapshots).
- Every tool call reads the setting with the caller's own token (`getMyLocalePreference`): RLS
  returns only their row, and OAuth tokens can read it but never change it
  (`20261203060000_mcp_reads_own_locale.sql`). A failed read counts as Automático.
- Nothing else changes with the language: field names, codes, IDs and dates stay as they are.
  Text written for the model stays in English (`message`, tool errors, tool descriptions and the
  server instructions); the model answers the user in their own language anyway. Tool
  descriptions keep the Spanish event names, the words users say.

## Recording matches

`create_match` takes IDs, never names. The model resolves names with `list_players`. The tool
descriptions and server instructions tell it to show candidates and ask the user when a name
matches several players or none, and to restate the group, teams, set scores and date before
calling. Confirmation itself is the client's: ChatGPT and Claude ask the user before running a
tool that isn't read-only. There is no custom two-step flow.

The tool checks the request with `validateMatchDraft` (`@padelaso/domain/matches`) and the
group's players first, so errors are specific ("Set 2 has no score", "These IDs are not players
of …"). It then calls `public.create_match` through the caller's client, which checks
everything again and saves the match and its events in one transaction:

- **Authorization.** Security definer, like `native_apply_command`: it requires `auth.uid()`,
  membership of the group, and four distinct players of that group, and sets `created_by` to
  the caller. Only `authenticated` may execute it. A missing group and someone else's group
  both return `GROUP_NOT_FOUND`.
- **Rules.** Two teams of two different players; 1–5 sets; whole scores 0–99; no 0–0 sets;
  a date with a UTC offset, not in the future (5 minutes of skew) and at most a year ago,
  defaulting to now; court 1–99; up to 50 events, each for a match player. Event types must
  be current ones (`EVENT_CONFIGS`); the tool's schema enforces the vocabulary and the
  database only its format, as for native commands.
- **Duplicates.** Two layers, because a model may regenerate its own key between retries:
  1. `idempotency_key`, a UUID kept per user for 48 hours. The same key and request replays the
     saved match (`status: "replayed"`); the same key with a different request is refused. The
     tool accepts only UUIDs: ChatGPT once built a key from the player names, and its safety
     check then warned about "opaque or disguised user context" before running the call. (The
     database accepts any key of 8–128 `[A-Za-z0-9._:-]` characters.)
  2. Without a matching key, an identical match (same group, same teams in either order, same
     set scores) created in the last 15 minutes and played within 12 hours of the requested
     date is returned instead (`status: "duplicate"`). Calls for one group are serialized with
     an advisory lock, so concurrent retries can't both pass this check.
- **Atomicity.** The match, its events and the receipt are written in one transaction; any
  failure leaves nothing. Refused requests save no receipt, so a fixed request can reuse the
  key.

The rules above are explained to users on [padelaso.com/assistants](https://padelaso.com/assistants)
(`apps/marketing/src/app/assistants/page.tsx`, MAR-136), together with what assistants can do and
how they confirm before saving. Update that page in the same PR when the rules or tools change.

Created matches are ordinary rows: the web, mobile, native scoring state and stats see them
immediately. `url` is `<app origin>/matches/<id>`, derived from `MCP_RESOURCE_URL`.

| Error code | Meaning |
| --- | --- |
| `GROUP_NOT_FOUND` | Not a member, or no such group |
| `INVALID_TEAMS`, `PLAYER_NOT_IN_GROUP` | Wrong team shape, repeated player, or players outside the group (`playerIds` names them) |
| `INVALID_SETS`, `INVALID_DATE`, `INVALID_EVENTS`, `INVALID_REQUEST` | The request breaks a rule above |
| `IDEMPOTENCY_KEY_REUSED` | The key already saved a different match |
| `BUSY` | Another match for the group held the lock for 3 seconds; nothing was saved |

All of them reach the model as tool errors ending in "Nothing was saved."

## Adding events to a match (MAR-158)

`add_match_events` appends events ("two aces for Ana") to a recorded match. The tool
description and server instructions tell the model to find the match with `list_matches` and
`get_match`, ask when several matches or players fit, and restate the match and every event
before calling; the client asks the user to confirm, as for `create_match`. The tool calls
`public.add_match_events` through the caller's client, which checks everything and saves in
one transaction:

- **Authorization.** Security definer, like `create_match`: it requires `auth.uid()` and
  membership of the match's group, and sets `created_by` to the caller. A missing match,
  another group's match and a group the caller isn't in all return `MATCH_NOT_FOUND`, as
  `get_match` does. Membership is checked before a replay, so a former member can't read
  through a retry.
- **Rules.** 1–50 events per call, each for one of the match's four players (others are named
  in `playerIds`) and of a current type. Unlike `create_match`, the database checks the
  vocabulary itself: `match_private.recordable_event_types()` mirrors `EVENT_CONFIGS`, and the
  integration test records every type, so the two can't drift silently. A match holds at most
  50 events (`MAX_RECORDED_EVENTS`), counting those already recorded.
- **Retries.** Two events of the same type for the same player are legitimate, so there is no
  duplicate window: `idempotency_key` is required. It is kept per user for 48 hours in
  `match_private.event_receipts`. The same key and request replays (`status: "replayed"`,
  with the events the first call added); the same key with a different request is refused.
- **Concurrency.** An advisory lock per match serializes calls, so a concurrent retry waits and
  then finds the receipt. The match row is share-locked, so its teams can't change and it can't
  be deleted until the events are saved.
- **Atomicity.** Events and receipt are written in one transaction; any failure leaves
  nothing, and refused requests save no receipt.

Added events are ordinary rows: they bump the match's `version`, and the web, mobile and stats
see them immediately. The result is the updated match as `get_match` returns it, plus `added`.

| Error code | Meaning |
| --- | --- |
| `MATCH_NOT_FOUND` | Not a member, no such match, or a match of another group |
| `INVALID_EVENTS`, `INVALID_REQUEST` | Wrong event shape or type, a player outside the match, or a missing or malformed key |
| `TOO_MANY_EVENTS` | The match would pass 50 events |
| `IDEMPOTENCY_KEY_REUSED` | The key already added different events |
| `BUSY` | Another call held the match for 3 seconds; nothing was saved |

All of them reach the model as tool errors ending in "Nothing was saved."

## Removing a mistaken event (MAR-159)

`remove_match_event` removes exactly one event from a recorded match. It is the only tool that
removes data, so it is annotated `destructiveHint: true`. The tool description and server
instructions tell the model to read the match with `get_match`, pick the event by its ID,
restate the match and the event (player and type) and call only after the user confirms. The
tool calls `public.remove_match_event` through the caller's client:

- **Authorization.** Security definer, like `add_match_events`: it requires `auth.uid()` and
  membership of the match's group. A missing match, another group's match and a group the
  caller isn't in all return `MATCH_NOT_FOUND`. An event of another match, or one that never
  existed, returns `EVENT_NOT_FOUND`, so the answer never reveals that it exists elsewhere.
  Membership is checked before a replay, so a former member can't read through a retry.
- **Stale reads.** `expected_version` is the `version` from `get_match`. If anything changed the
  match since (any writer: web, mobile, MCP), the call returns `STALE_VERSION` and removes
  nothing; the model must read the match again and re-confirm.
- **Retries.** No idempotency key: the event ID names the effect. Each removal is recorded in
  `match_private.removed_events` for 48 hours. A retry finds the event gone and that record and
  returns `status: "already_removed"` with the same event, changing nothing. The replay is
  checked before the version, since the removal itself bumped it. If a native client records an
  event with the same ID again later, the live event wins and can be removed again.
- **Concurrency.** The match row is share-locked and its `native_private.match_state` row
  locked for update (match first, then state, the order every writer uses), so the version
  can't change between the check and the delete, and a concurrent identical retry waits and
  then reports `already_removed`.

Stats, the ranking and achievements derive from events, so they reflect the removal
immediately, as when an event is removed in the app. The removal bumps the match's `version`.

| Error code | Meaning |
| --- | --- |
| `MATCH_NOT_FOUND` | Not a member, no such match, or a match of another group |
| `EVENT_NOT_FOUND` | No such event in this match |
| `STALE_VERSION` | The match changed since `get_match`; read it again |
| `INVALID_REQUEST` | Malformed IDs or version |
| `BUSY` | Another call held the match for 3 seconds; nothing was removed |

All of them reach the model as tool errors ending in "Nothing was removed."

## Correcting a match (MAR-160)

`update_match` corrects a recorded match's teams, set scores, date or court. The tool
description and server instructions tell the model to read the match with `get_match` (for its
version), resolve new players with `list_players`, and restate the old and new values before
calling; the tool is annotated destructive, so clients ask the user to confirm it. The tool
checks teams and sets with the same domain rules as `create_match` (`validateMatchTeams`,
`validateMatchSets`, which `validateMatchDraft` is built from), then calls
`public.update_match` through the caller's client, which checks everything again and saves in
one transaction:

- **Partial patch.** Only the fields in `patch` change; the rest of the match and all its
  events stay as they are. `team1` and `team2` come together, so a correction always states the
  whole line-up; the same pair in another order is not a change. `sets` replaces the whole
  score. `court: null` clears the court. An empty patch is refused, and a patch with the
  current values answers `unchanged` without bumping the version. `changed` lists what moved.
- **Authorization.** Security definer, like the other write paths: it requires `auth.uid()`
  and membership of the match's group. A missing match, another group's match and a group the
  caller isn't in all return `MATCH_NOT_FOUND`, checked before a replay too.
- **Rules.** As for `create_match`: four different players of the group (others are named in
  `playerIds`), 1–5 played sets of 0–99 games, and a date within the last year and not in the
  future. A team change that would drop a player who has events is refused with
  `PLAYER_HAS_EVENTS`, naming them: the events are removed explicitly first (MAR-159), never
  implicitly.
- **Concurrency.** `expected_version` must equal the match's current version, or the call is
  refused with `STALE_VERSION` and the current version; the model reads the match again and
  reconfirms. The match row is locked `FOR UPDATE` (which also blocks event inserts
  through the foreign key) and so is its `match_state` row (which event deletes bump) before
  the check, so no writer (web, native, `add_match_events`) can slip in between the check and
  the write. One `UPDATE` moves the version by exactly one.
- **Retries.** `idempotency_key` is required, kept per user for 48 hours in
  `match_private.update_receipts`. The first call moves the version, so a plain retry would look
  stale; the receipt makes the same key and request replay (`status: "replayed"`, with the
  fields the first call changed). The same key with a different request is refused.

Corrections are ordinary updates of `public.matches`: the web, mobile, stats and ranking read
them immediately.

| Error code | Meaning |
| --- | --- |
| `MATCH_NOT_FOUND` | Not a member, no such match, or a match of another group |
| `STALE_VERSION` | The match or its events changed since `get_match`; read it again |
| `INVALID_TEAMS`, `PLAYER_NOT_IN_GROUP` | Only one team, repeated players, or players outside the group |
| `PLAYER_HAS_EVENTS` | A player leaving the match still has events |
| `INVALID_SETS`, `INVALID_DATE`, `INVALID_REQUEST` | Wrong score, date, court, patch shape, version or key |
| `IDEMPOTENCY_KEY_REUSED` | The key already made a different correction |
| `BUSY` | Another call held the match for 3 seconds; nothing was saved |

All of them reach the model as tool errors ending in "Nothing was saved."

## Registration decision and trust policy (MAR-154)

**Use native Supabase dynamic client registration (DCR, RFC 7591).** ChatGPT supports DCR when
CIMD is unavailable; Supabase's documented OAuth server exposes DCR but does not currently
advertise CIMD. We do not add an OAuth proxy or implement CIMD ourselves. The decision and
trust policy were recorded on MAR-154 before implementation. Sources checked 16 November 2026:
[Supabase setup](https://supabase.com/docs/guides/auth/oauth-server/getting-started),
[OpenAI authentication](https://developers.openai.com/plugins/build/auth).

`src/lib/mcp/client-admission.ts` is shared by the consent page, consent action and MCP verifier:

- Existing `MCP_ALLOWED_CLIENT_IDS` entries keep working without a registry lookup.
- With `MCP_SELF_SERVICE_ENABLED=true`, other UUID client IDs are looked up using the project's
  server-only `auth.admin.oauth.getClient`. At the MCP boundary this happens **after** JWT
  signature/issuer/audience/role/expiry checks.
- Consent always asks the registry. The MCP boundary remembers a client the registry admitted for one
  minute per server process, so a deleted client, or one whose callbacks changed, may still be admitted
  for up to a minute. Refusals, outages and manual clients are never remembered, and both env variables
  are checked on every request.
- The record must match the ID, have `registration_type=dynamic`, and have at least one callback.
  **Every** registered URI must exactly match one of these serialized forms:
  `https://chatgpt.com/connector_platform_oauth_redirect` or
  `https://chatgpt.com/connector/oauth/{callback_id}` (nonempty ASCII letters, digits, `_` or `-`).
  Or, for Grok Bot (MAR-156), exactly `https://www.cursor.com/agents/mcp/oauth/callback`, optionally
  together with exactly `http://localhost:8787/callback`. The loopback callback is accepted only
  next to the Cursor callback; a client registering only loopback callbacks is refused.
  Or, for Claude (MAR-200), exactly `https://claude.ai/api/mcp/auth_callback`.
  No alternate host, port, credentials, query, fragment, encoding or extra path segment is accepted.
  Supabase still matches each authorization request's redirect URI exactly against registration.
- Manual clients outside the explicit allowlist, deleted clients, and untrusted callbacks fail
  closed. Registry outages return a generic server error at the MCP boundary; no tool runs. They emit
  a fixed Sentry exception tagged `operation=mcp-client-registry`, stripping request context,
  raw upstream errors and metadata. Monitor this operation during rollout.
- This trusts the **callback destination**, not a client-supplied name or verified publisher.
  An arbitrary registrant may copy ChatGPT's name and callbacks, but cannot receive a code at
  their own destination through this policy. User authentication/consent and PKCE remain required.
  DCR itself is public and may store rejected registrations; monitor Supabase Auth's registration
  abuse/rate limits. MCP limits still apply per user/client and across all a user's clients.
- Other MCP clients remain supported through the explicit manual allowlist. Extending automatic
  admission to another provider requires a separately reviewed callback policy.

### Cursor callback policy (Grok Bot, MAR-156)

Grok Bot supports DCR. Tested by the owner on 27 November 2026 with the URL only: each attempt
registered a dynamic **public** client named "Cursor" (grants `authorization_code`,
`refresh_token`) with two callbacks, `https://www.cursor.com/agents/mcp/oauth/callback` and
`http://localhost:8787/callback`. Every attempt registers a new client.

Decision (owner, 27 November 2026): trust both callbacks, together, with the Cursor one required.

- The Cursor callback belongs to Cursor's connector backend, not only Grok Bot, so any product on
  it (Cursor's own agents included) can connect. This is the same model as ChatGPT: Padelaso trusts
  the callback destination, not the client name. Each user still signs in, approves consent and
  reaches only their own groups.
- The loopback callback sends the code to whatever process listens on port 8787 of the consenting
  user's own machine, never to a remote third party. Public clients must use PKCE, so redeeming a
  code also needs the verifier held by the client that started the flow. It is trusted only next to the Cursor callback, so a
  localhost-only registrant (any local tool) still needs a manual client.

### Claude callback policy (MAR-200)

Claude supports DCR. Tested by the owner on 27 November 2026 from Claude Desktop with the URL
only: one connect registered **two** dynamic **confidential** clients named "Claude", seconds
apart (grants `authorization_code`, `refresh_token`, token endpoint auth method
`client_secret_post`), each with the single callback `https://claude.ai/api/mcp/auth_callback`.
The web and mobile apps weren't checked separately; Claude's connectors run from claude.ai's
backend, so they are expected to share it.

Decision (owner, 27 November 2026): trust exactly `https://claude.ai/api/mcp/auth_callback`.

- `https://claude.com/api/mcp/auth_callback` was not observed and is **not** trusted. If Claude
  starts registering it, review it as a new callback.
- Same model as ChatGPT and Cursor: Padelaso trusts the callback destination, not the client
  name. Each user still signs in, approves consent and reaches only their own groups.
- The client secret is issued by Supabase to Claude's backend at registration, one per client. It
  is never shown to users, so it doesn't conflict with the no-shared-secret rule for manual clients.

Supabase retains authorization-code/PKCE validation, refresh rotation/replay rejection, consent
and grant revocation. Existing group RLS, Data API restrictions, tool authorization, audit and
request limits are unchanged. Resource-bound audience tokens are still not claimed: this uses
Supabase's `aud=authenticated` contract described above.

## Supabase OAuth server setup

**Local.** `supabase/config.toml` enables `[auth.oauth_server]` with
`authorization_url_path = "/oauth/consent"` and `allow_dynamic_registration = true` for integration
tests. Restart only your own stack after configuration changes. Local DCR alone does not open
admission: set `MCP_SELF_SERVICE_ENABLED=true` on your local app too. The local gateway serves
discovery at `<LOCAL_SUPABASE_URL>/auth/v1/.well-known/oauth-authorization-server`; unlike the
hosted gateway, it does not route the root `/.well-known/oauth-authorization-server/auth/v1` alias.

**Production rollout (owner, after code review and merge):**

1. Keep the existing OAuth clients and `MCP_ALLOWED_CLIENT_IDS` unchanged. Confirm the existing
   connection works before rollout. Do not distribute its confidential client secret; it is retired in step 7.
2. Confirm **Authentication → OAuth Server** is enabled, authorization path `/oauth/consent`,
   and **Authentication → URL Configuration → Site URL** is `https://app.padelaso.com`.
   Prefer asymmetric JWT signing keys. Keep the existing one-hour access-token expiry.
3. Deploy this code with self-service disabled first; verify the existing connection still works.
   Ensure the product's server-only `SUPABASE_SERVICE_ROLE_KEY` is available for registry reads.
4. Enable dynamic registration in **Authentication → OAuth Server**. This is a hosted setting;
   editing `supabase/config.toml` alone does not change it. Fetch
   `<SUPABASE_URL>/.well-known/oauth-authorization-server/auth/v1` and confirm it now advertises
   `registration_endpoint`, authorization-code/refresh support and `S256`. Do not fabricate metadata.
5. Set `MCP_SELF_SERVICE_ENABLED=true` in the production Vercel app project and redeploy once.
   Keep `MCP_RESOURCE_URL=https://app.padelaso.com/api/mcp` and the existing manual IDs.
   New users/connections then need no admin client registration, secret handoff or redeploy.
6. Complete the authorized ChatGPT acceptance checklist below. Metadata and integration tests
   alone do not establish production success. Keep MAR-154 open until this passes; MAR-108's
   user-facing guide is blocked on the verified result.
7. Retire the confidential ChatGPT client ("ChatGPT (old)"). It is registered for a single
   connector's callback, so it can't serve other users, and its secret must never be shared. After
   the acceptance checklist passes and your own connection runs through DCR, remove its ID from
   `MCP_ALLOWED_CLIENT_IDS`, redeploy, and delete the client in **Authentication → OAuth Apps**.

**Rollback:** set `MCP_SELF_SERVICE_ENABLED=false` and redeploy. Existing manual IDs continue to
work; self-service-only clients are refused at consent and MCP admission, including already issued
bearers. Disable Supabase DCR to stop new registrations too (this alone does not revoke existing
clients/grants). Do not delete legacy clients or alter RLS. To end an individual connection, revoke
its grant in Padelaso Settings → Integraciones. Revocation blocks refresh; an issued access token
may remain usable until expiry, at most **one hour** with the documented production configuration.
Do not claim instant bearer revocation. Re-enable the flag to restore still-valid dynamic clients;
a revoked grant requires reconnecting. Automated tests cover manual admission during rollback.

## Connecting ChatGPT

The public, user-facing guide is [padelaso.com/assistants/chatgpt](https://padelaso.com/assistants/chatgpt)
(`apps/marketing/src/app/assistants/chatgpt/page.tsx`, MAR-108). Keep it in sync with this section
when the ChatGPT flow, plan requirements or consent copy change.

As of 16 November 2026, OpenAI's
[connection requirements](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
describe custom MCP support on ChatGPT web for Business and Enterprise/Edu, with account and
workspace policy restrictions. Business creation/publishing requires an admin/owner;
Enterprise/Edu can delegate creation via RBAC, while publishing remains admin/owner-only.
Verified by the owner on ChatGPT **Plus**, set up from the **macOS app** (17 November 2026, MAR-108), so the public guide lists Plus and the Mac app too.
Confirm the actual account's available controls; do not promise access for every plan.

After production rollout, use **Add custom MCP server** in Plugins (or the legacy Apps → Create
surface when shown). Enter `https://app.padelaso.com/api/mcp`, choose OAuth/DCR, and leave manual
client ID/secret fields empty. ChatGPT discovers Supabase, registers its callback, and opens the
Padelaso sign-in and consent flow. Sign in with your own Padelaso account, review the destination
and permissions, then approve. Supabase may skip repeat consent for an already approved grant.
If DCR isn't offered or the callback differs, stop and investigate rather than sharing a secret.
Without RFC 9207 `iss`, ChatGPT uses its callback-ID-specific `/connector/oauth/{callback_id}`
path; the policy also supports the documented stable callback for eligible/older connections.

### Live acceptance checklist (required; outstanding)

Use an explicitly authorized account, **Test group only**. The routine saved browser state is
read-only; obtain separate authorization for connecting, refreshing and disconnecting.
Never expose credentials, bearer/refresh tokens, authorization codes, or user email in evidence.

1. On a supported ChatGPT account/workspace, add a previously unconfigured connection using only
   the MCP URL and OAuth/DCR. Confirm no admin provisioning, client secret or per-user deploy.
2. Sign in, review consent and approve. Query groups, confirm Test membership before any further
   calls, then query only Test players/matches. Do not query another group's data or record matches.
3. Reconnect and verify repeat consent behavior. Exercise renewal after access-token expiry,
   checking that reads still work without another sign-in; never capture the token exchange.
4. Disconnect/revoke the grant in Settings → Integraciones, confirm refresh/reconnect requires
   authorization again, and distinguish blocked refresh from residual bearer lifetime (≤1 hour).
5. Re-check an existing manually approved connection and record the actual plan/workspace,
   outcome, deployment SHA and residual lifetime. No secrets in the issue, PR or captures.

## Connecting Grok Bot

The public, user-facing guide is [padelaso.com/assistants/grok](https://padelaso.com/assistants/grok)
(`apps/marketing/src/app/assistants/grok/page.tsx`, MAR-136). Keep it in sync with this section.
Connected URL-only by the owner on 27 November 2026.

With the Cursor policy deployed (MAR-156): in Grok Bot, add a custom connector → **Remote HTTPS**,
URL `https://app.padelaso.com/api/mcp`, Client ID and Client Secret **empty**, no HTTP headers.
Grok Bot registers itself, then the user signs in and approves consent (it may be named Cursor).
If consent refuses it, see Troubleshooting; the manual client below is the fallback until it is
retired.

## Connecting Claude

The public, user-facing guide is [padelaso.com/assistants/claude](https://padelaso.com/assistants/claude)
(`apps/marketing/src/app/assistants/claude/page.tsx`, MAR-136). Keep it in sync with this section.
Connected URL-only by the owner on 27 November 2026.

With the Claude policy deployed (MAR-200): in Claude, **Customize → Connectors → + Add → Add custom
connector**, URL `https://app.padelaso.com/api/mcp`, **Continue** twice, then under **OAuth client**
choose **Register automatically** (DCR). The default "Use Claude's published identity" isn't DCR
and Padelaso doesn't admit it. No request headers. Claude registers itself, then the user signs in
and approves consent. Team/Enterprise owners add it in **Organization settings → Connectors → Add →
Custom → Web** with the same choices; members then **Connect** it from Customize → Connectors.
A connect may register more than one client; unused ones can be deleted.

## Connecting other clients (manual public clients)

Any Padelaso user can connect (MAR-149), so **no user is ever given a client secret**: a secret
handed to every user protects nothing. Clients outside the ChatGPT, Cursor and Claude DCR policies use **one manually
registered public client per app**, shared by all its users:

1. **Authentication → OAuth Apps → Add client**: the app's exact callback as redirect URI and
   **Public Client** on (PKCE, token endpoint auth method `none`). The client type can't be changed
   after creation.
2. Add the client ID to `MCP_ALLOWED_CLIENT_IDS` and redeploy, once per app.
3. Users enter the MCP URL and that client ID and leave any secret field empty. The client ID isn't
   secret, so user-facing guides (MAR-136) may show it.

If a client shows its callback, register exactly that. Otherwise read the `redirect_uri` that the
rejected `/oauth/authorize` request sent, in Supabase **Logs → Auth**. A callback that differs per
user or per connection can't be served by one shared client; that client needs its own reviewed
DCR callback policy (see above).

| Client | Redirect URI | Connector form | Status |
| --- | --- | --- | --- |
| Grok Bot | `https://www.cursor.com/agents/mcp/oauth/callback` (Grok Bot uses Cursor's connector backend, so consent may name it Cursor) | Custom connector → **Remote HTTPS**, URL `https://app.padelaso.com/api/mcp`, Client ID, Client Secret **empty**, no HTTP headers | Works, 16 November 2026 (one account; not yet checked whether the callback is the same for every user). Superseded by [URL-only setup](#connecting-grok-bot) (MAR-156). The manual client stays in `MCP_ALLOWED_CLIENT_IDS` until a URL-only connection is verified in production, then it is removed and deleted. |

Desktop MCP settings that offer only a URL and a bearer token, with no client ID field (for
example Codex in the ChatGPT desktop app), are unverified. They likely register themselves with
localhost callbacks, which no DCR policy admits.

### Troubleshooting

Problems seen during the first production connection (November 2026):

| Symptom | Cause | Fix |
| --- | --- | --- |
| ChatGPT: "Couldn't discover OAuth settings" | The protected resource metadata answers `500`. Runtime logs show `MCP_RESOURCE_URL must be set in production`. | Set `MCP_RESOURCE_URL` and redeploy. A variable added after the last deployment isn't applied yet. |
| Consent page: "Esta aplicación todavía no puede conectarse a Padelaso" | The client failed admission. | Check the rollout flag, DCR registration type and every registered callback; for manual clients compare `MCP_ALLOWED_CLIENT_IDS`. Redeploy after env edits. |
| Grok Bot: consent page refuses a "Cursor" client | Its registered callbacks differ from the Cursor policy (new host, port or path), or this deployment predates MAR-156. | Read the client's redirect URIs in **Authentication → OAuth Apps**. If Cursor changed its callbacks, review the new ones before widening the policy; meanwhile, a manual public client (above) still works. Delete the refused clients. |
| Claude: consent page refuses a "Claude" client | Its registered callbacks differ from `https://claude.ai/api/mcp/auth_callback` (for example `claude.com`), or this deployment predates MAR-200. | Read the client's redirect URIs in **Authentication → OAuth Apps**. Review any new callback before widening the policy; meanwhile, a manual public client still works. Delete the refused clients. |
| ChatGPT shows an error right after approving | The token exchange fails. Supabase Auth logs show `invalid authentication method: client is registered for 'client_secret_basic' but 'client_secret_post' was used`. | Make the token endpoint auth method match in ChatGPT and on the Supabase client. Applies only to the legacy confidential client; public clients use `none`. |
| Error before the consent page | The redirect URI isn't registered on the client. | Copy the `redirect_uri` from Supabase **Logs → Auth** into the client's redirect URIs. |
| ChatGPT requests manual credentials / DCR is unavailable | Hosted DCR isn't enabled or discovery is stale. | Verify the real `registration_endpoint`, then recreate the connection so ChatGPT re-discovers it. |
| Consent/MCP fails with client verification unavailable | The server-only admin key or OAuth registry is unavailable. | Restore the key/service; never bypass admission. |

After any fix, start the connection again from the client. An authorization request that was
already shown on the consent page may have expired.

## Verification

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- `src/lib/mcp/handler.test.ts`: the HTTP boundary with real ES256 signatures against a stubbed
  JWKS and PostgREST. It covers every 401/403 case, query-string tokens, JWKS outages,
  initialize, the tool list and annotations, the caller-scoped client, tool outputs, stats parity
  with the domain package, cross-group requests, error redaction and metadata. For
  `create_match`: the request sent as the caller, the saved summary and link, invalid input that
  never reaches the database, and how refusals, replays and duplicates are reported. The same for
  `add_match_events`, plus its idempotent annotation and required key. For
  `remove_match_event`: its destructive annotation, the request sent as the caller, the output,
  `already_removed` retries, and every refusal. For `update_match`: its destructive annotation,
  the patch sent in the database's vocabulary, invalid patches that never reach the database,
  and stale, replayed and unsafe refusals.
- `supabase/tests/create_match_test.sql` (`pnpm test:db`): privileges, authorization, every
  validation rule, replays, key reuse, the duplicate window, per-user keys, atomicity of match
  plus events, and two concurrent identical requests creating one match.
- `src/lib/mcp/handler.test.ts` (rate limiting): requests under the limit, `429` with
  `Retry-After` over it without running the tool, separate budgets for two users and for two
  clients of one user under the shared user total, the counter failing open, and invalid limits.
- `supabase/tests/get_match_detail_test.sql` (`pnpm test:db`): privileges, events with IDs in
  order, a version that changes with every event and match change, and the same "not found" for
  missing matches, other groups' matches and non-members, including with an OAuth token.
- `supabase/tests/add_match_events_test.sql` (`pnpm test:db`): privileges, authorization (non-members,
  other groups' matches, a former member's replay), every validation rule, the per-match limit,
  replays, key reuse, per-user keys, OAuth tokens, atomicity, and two concurrent identical calls
  adding the events once.
- `supabase/tests/remove_match_event_test.sql` (`pnpm test:db`): privileges, authorization
  (non-members, other groups' matches, a former member's replay), another match's event,
  validation, stale versions, removing exactly one event, replays, a re-recorded event ID, OAuth
  tokens, and two concurrent identical calls removing the event once.
- `supabase/tests/update_match_test.sql` (`pnpm test:db`): privileges, authorization (non-members,
  other groups' matches, a former member's replay), every validation rule, players with events,
  partial patches that leave other fields and events alone, a version that moves by one, stale
  versions, replays, key reuse, per-user keys, OAuth tokens, and two concurrent races: different
  corrections from one version (one is stale) and identical calls (one replays).
- `supabase/tests/mcp_rate_limits_test.sql` (`pnpm test:db`): privileges, ordinary sessions
  refused, counts per user + client and per user, cleanup of old windows and of deleted users.
- `supabase/tests/oauth_client_lockdown_test.sql` (`pnpm test:db`): OAuth tokens read only
  their own groups, players and matches, can't write any table or read the others, still
  record through `create_match`, and pass the pre-request guard only for the tools' requests.
  Ordinary sessions are unchanged, and every `public` table must be covered.
- `src/app/oauth/consent/consent.test.ts`: authorization ID parsing (Supabase IDs are
  32-character alphanumerics, not UUIDs), the login round trip, and shared server-side client admission
  enforcement in the consent action.
- `packages/data/tests/reads.test.ts`: full-history paging under a `max_rows` cap and filter
  injection.
- `src/lib/mcp/oauth.integration.test.ts` (`pnpm test:integration`, needs `supabase start`;
  runs in CI): native DCR discovery/registration, rollback admission, and a real authorization-code + PKCE flow through the local OAuth server, then MCP
  calls with the issued token against real RLS, including recording a match, its retries, and
  refused requests sent straight to `create_match`, adding every current event type to a match
  with concurrent and later retries (MAR-158), removing one of two identical events with a stale,
  a fresh and a repeated call (MAR-159), correcting a match's score (stats follow), teams, date
  and court with replayed, stale and unsafe attempts (MAR-160), and the same token refused (`403`) by the
  Data API for other tables, writes and RPCs.
- Manual, outstanding: the second-client check above, and recording a match from ChatGPT
  (step 6 above). The `create_match` migration is applied in production.

Connection management and hardening are tracked in MAR-100. MAR-149 opens user access; MAR-154 adds opt-in self-service client admission. The final installation guide belongs to MAR-108.


## Tool-call telemetry

After authentication, each `tools/call` dispatch emits one JSON console entry:
`event` (`mcp-tool-call`), verified `userId`, verified `clientId`, `tool`,
`outcome` (`ok`, `denied`, `error`), and `durationMs`. Unknown tool names are
recorded as `unknown`, since arbitrary names can contain user data. Expected
input/permission denials are not sent to Sentry. Unexpected executor or output
validation failures send a fixed exception tagged with tool and client; raw
errors, arguments, results, tokens and inherited request context are excluded.
Wire-schema denials are included. Authentication failures are handled before
this boundary and do not represent an executed tool call.
