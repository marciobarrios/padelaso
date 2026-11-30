# Persisted competition projections (MAR-253)

Slice 1 of [MAR-237](https://linear.app/marciobarrios/issue/MAR-237). The
database replays each group's full match history into stored Elo rating events
and quarterly standings. The rules are in
[seasons-elo-awards.md](seasons-elo-awards.md), and the seasons in
[season-lifecycle.md](season-lifecycle.md).

- Migration: `supabase/migrations/20261130200000_group_competition_projections.sql`
- Tests: `supabase/tests/group_competition_projections_test.sql` (rules, RLS,
  retries, reconcile) and
  `apps/app/src/lib/competition-projections.integration.test.ts`. The
  integration test checks parity with `computeGroupElo` and `computeSeasons` on
  1,100 matches across six quarters.

## What is stored

| Table | One row per | Notes |
| --- | --- | --- |
| `group_rating_events` | player per eligible match | Ratings, expectations and team means at full precision. Round them like `roundRating` (1 decimal, 4 for `expected`). `delta` = `rating_after - rating_before`. |
| `group_season_standings` | player per quarter with an eligible match | Rank (shared on exact ties), points by the quarter's `rule_version`, W/D/L, games. |
| `group_projections` | group | `projection_version`, timezone, the row counts and `refreshed_at` of the last replay. |

Members of the group can read all three tables. Only
`refresh_group_projections` writes to them. `player_id` has no foreign key, so
results stay when a player row is removed (see
[MAR-257](https://linear.app/marciobarrios/issue/MAR-257)).

## Replay

`private.group_replay_matches` reads the group's eligible matches in one
statement, so the replay sees a single snapshot. The order is `date`, then
`created_at` (microseconds), then `id`, the same order as `computeGroupElo`.
Eligibility is `private.match_is_season_eligible` from MAR-233. Elo and
standings both come from that one read.

`private.competition_projection_version()` returns 1. When a replay's rules or
output change, bump it in a new migration, then refresh every group.

## Operations (SQL editor or the service role)

```sql
-- Preview or check one group: what a refresh would change. Writes nothing.
select public.reconcile_group_projections('<group id>');

-- Every group that is out of sync.
select g.id, r
from public.groups g, lateral public.reconcile_group_projections(g.id) r
where not (r ->> 'inSync')::boolean;

-- Rebuild one group. Safe to retry or run concurrently: the result depends
-- only on the group's matches, under a per-group lock.
select public.refresh_group_projections('<group id>');
```

The migration's backfill refreshes every group. Nothing reads these tables
yet, and until [MAR-254](https://linear.app/marciobarrios/issue/MAR-254) lands
they are not refreshed when a match changes. Treat them as a snapshot until
then. The clients keep calculating Elo on read.

## Deploy

1. Apply the migration. It only adds objects and fills the new tables. It never
   writes to `matches`, `players` or `groups`. It runs `sync_group_seasons` for
   each group, which is already part of every `get_group_seasons` read.
2. Check it: the "every group out of sync" query above returns no rows.
3. Merge. No client depends on it yet, so the order does not matter.

The migration is idempotent. Running it again rebuilds the same rows.

## Rollback

The projections are derived data: dropping them loses nothing that a refresh
cannot rebuild.

```sql
begin;
drop function if exists public.reconcile_group_projections(uuid);
drop function if exists public.refresh_group_projections(uuid);
drop table if exists public.group_projections;
drop table if exists public.group_season_standings;
drop table if exists public.group_rating_events;
drop function if exists private.competition_projection_version();
drop function if exists private.compute_group_season_standings(uuid, private.replay_match[]);
drop function if exists private.compute_group_rating_events(private.replay_match[]);
drop function if exists private.group_replay_matches(uuid);
drop type if exists private.replay_match;
delete from supabase_migrations.schema_migrations where version = '20261130200000';
commit;
```
