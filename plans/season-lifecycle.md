# Group season lifecycle (MAR-233)

How seasons exist in the database. The rules they implement are in
[seasons-elo-awards.md](seasons-elo-awards.md) (approved 30 November 2026).
Standings ([MAR-234](https://linear.app/marciobarrios/issue/MAR-234)), Elo
([MAR-235](https://linear.app/marciobarrios/issue/MAR-235)) and closure
snapshots ([MAR-240](https://linear.app/marciobarrios/issue/MAR-240)) build on
this.

- Migration: `supabase/migrations/20261130150000_group_season_lifecycle.sql`
- Tests: `supabase/tests/group_season_lifecycle_test.sql`,
  `packages/domain/tests/season-lifecycle.test.ts`, `packages/data/tests/season-lifecycle.test.ts`
- Shared contract (web and native): `@padelaso/domain/season-lifecycle` (types,
  `isSeasonEligible`; season keys via `getSeasonKey` in `@padelaso/domain/seasons`), `@padelaso/data/queries`
  (`getGroupSeasons`, `setGroupSeasonsEnabled`, `finishMatch`),
  `@padelaso/data/contracts` (`groupSeasonsSchema`, fixture
  `fixtures/group-seasons.json`).

## Model

| Object | What it holds |
| --- | --- |
| `groups.timezone` | IANA zone for the group's calendar. Existing groups: `Europe/Madrid`. New groups: the creator's device zone (`create_group`'s new `group_timezone` argument); anything invalid falls back to `Europe/Madrid`. Abbreviations (`CET`) and offsets (`+01`) are rejected. |
| `groups.seasons_enabled` | On by default. Only admins can change it (existing groups update policy). |
| `matches.finished_at` | Completion marker. Null while live scoring is in progress. |
| `season_rule_versions` | Versioned rules. v1: 7 grace days, 3/2/1 points. Each season records the version it was created under. |
| `group_seasons` | One row per calendar quarter per group: local first/last day, the zone, UTC instants (`starts_at`, exclusive `ends_at`, `closes_at`), `rule_version`, `status`, `backfilled_at`, `closed_at`. |

Constraints: one row per `(group_id, year, quarter)`; rows must be exact
calendar quarters; no overlapping date ranges (exclusion constraint); at most
one `active` season per group; `closed_at` is set exactly when `closed`.
Members can read their group's seasons; nobody but the database writes them.

## Boundary semantics

- **A match belongs to the quarter it was played in** (`matches.date`) in
  the group's timezone, never when it was recorded (`created_at`). A match at
  23:30 UTC on 30 September is Q4 in Madrid (01:30 local, 1 October) and Q3
  in UTC.
- A quarter runs from local midnight on its first day to local midnight on
  the first day of the next quarter (exclusive). DST is handled by the zone
  database: Madrid's Q1 2026 starts at 23:00 UTC (CET) and ends at 22:00 UTC
  (CEST).
- **Eligible** = finished, two teams of two, four distinct players, at least
  one set that is not 0-0. Only eligible matches start a group's history.
- **Status**: the quarter containing "now" is `active`. The previous quarter
  is `closing` until `closes_at`, local midnight 7 calendar days after it
  ends (so late recordings still count), then `closed`. A new quarter starts
  immediately, so `active` and `closing` coexist for a week. Statuses only
  move forward.
- **History**: the first season is the quarter of the earliest eligible match
  (or the current quarter for a group without one). Every quarter from there
  to now exists, with no gaps; a season created after it ended has
  `backfilled_at` (show it as "retroactive").

## Completion marker

| Path | finished_at |
| --- | --- |
| Record a match in the wizard, `create_match` (MCP), any insert that omits the column | Set by the column default (now) |
| Start live scoring in the wizard | Inserted as null |
| Live scoring (`increment_match_score`, Shortcut `/api/score`, native commands) | Unchanged |
| "Finalizar partido" on the match page, "Finalizar partido en directo" in the scorekeeper | `finish_match()` sets it once (repeats return the first time) and, in the same transaction, unpoints the caller's Shortcut token from the match |
| Corrections (`update_match`, edit dialog) | Unchanged |
| Rows before this migration with a played set | Backfilled to `created_at` (approved: treated as finished) |

Existing statistics do not read `finished_at`; they are unchanged.

## Rollover

`private.sync_group_seasons(group_id, now)` brings one group up to date and
runs:

- in the migration, for every group (the backfill);
- in `create_group`, so a new group starts with its current quarter active;
- in the `close-due-seasons` job, every five minutes, for the groups with a
  quarter to start or close (MAR-822);
- in `get_group_seasons`, before every read, through
  `private.close_group_seasons`, which then snapshots the quarters that
  closed (MAR-240, see [competition-projections.md](competition-projections.md)).

It takes a per-group advisory lock and upserts by `(group_id, year,
quarter)`, so retries and concurrent calls converge on the same rows and a
repeated call writes nothing. A timezone change re-times every season on the
next sync without reopening any.

## Opt-out and re-enable

Disabling sets `seasons_enabled = false`. Clients hide standings and awards,
and closure snapshots pause (MAR-240 reads the flag). Nothing is deleted or
rewritten: seasons, matches and Elo stay, and quarters keep rolling over.
`get_group_seasons` still returns the seasons with `seasonsEnabled: false`.
Re-enabling shows the same seasons again, including quarters that passed
while disabled; the first read snapshots them as retroactive (MAR-240).

## Deploy

1. **Preview** (read-only, production SQL editor):

   ```sql
   -- Matches that will be marked finished, per group.
   select group_id, count(*) filter (where private_has_played) as finished, count(*) as total
   from (
     select m.group_id,
       exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(m.sets) = 'array' then m.sets else '[]' end) s
         where jsonb_typeof(s -> 'team1Score') = 'number' and jsonb_typeof(s -> 'team2Score') = 'number'
           and (s ->> 'team1Score')::numeric + (s ->> 'team2Score')::numeric > 0
       ) as private_has_played
     from public.matches m
   ) x group by group_id;

   -- First quarter each group's seasons will start at (Europe/Madrid).
   select m.group_id,
     min(date_trunc('quarter', m.date at time zone 'Europe/Madrid')::date) as first_quarter,
     count(*) as eligible_matches
   from public.matches m
   where cardinality(m.team1) = 2 and cardinality(m.team2) = 2
     and (select count(distinct p) from unnest(m.team1 || m.team2) p) = 4
     and exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(m.sets) = 'array' then m.sets else '[]' end) s
       where (s ->> 'team1Score')::numeric + (s ->> 'team2Score')::numeric > 0
     )
   group by m.group_id;
   ```

2. **Apply the migration, then merge.** The web app sends `group_timezone`
   and `finished_at`, which need the migration. Until the new web build is
   live, old clients still work: `create_group` falls back to Madrid, and
   their recordings get the default. The one gap: a live match started from
   an old build in that window starts as finished (0-0, so it is void until
   scored). If that matters, after the deploy run
   `update public.matches set finished_at = null where created_at > '<apply time>' and sets = '[{"team1Score":0,"team2Score":0}]'::jsonb;`
   for matches that are still being played.
3. The migration is idempotent: re-running it changes nothing.

## Rollback

Seasons are derived data, so rolling back loses nothing that cannot be
rebuilt, but `finished_at` values set by "Finalizar partido" after the deploy
are lost. Revert the web app first, then:

```sql
begin;
drop function if exists public.finish_match(uuid);
drop function if exists public.get_group_seasons(uuid);
drop function if exists public.create_group(text, text, text, text);
-- Restore create_group(text, text, text) from
-- supabase/migrations/20260911101913_secure_group_membership_creation.sql
-- (function body and its grants).
drop function if exists private.sync_group_seasons(uuid, timestamptz);
drop table if exists public.group_seasons;
drop table if exists public.season_rule_versions;
alter table public.matches drop column if exists finished_at;
drop trigger if exists groups_timezone_iana on public.groups;
drop function if exists private.check_group_timezone();
alter table public.groups drop column if exists seasons_enabled, drop column if exists timezone;
drop function if exists private.later_season_status(text, text);
drop function if exists private.season_quarter_start(timestamptz, text);
drop function if exists private.match_is_season_eligible(timestamptz, uuid[], uuid[], jsonb);
drop function if exists private.has_played_set(jsonb);
drop function if exists private.is_iana_timezone(text);
delete from supabase_migrations.schema_migrations where version = '20261130150000';
commit;
```
