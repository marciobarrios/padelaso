# Persisted competition projections (MAR-253 to MAR-256)

Slices 1 to 4 of [MAR-237](https://linear.app/marciobarrios/issue/MAR-237).
The database replays each group's full match history into stored Elo rating
events and quarterly standings, and keeps them current on every match change. The rules are in
[seasons-elo-awards.md](seasons-elo-awards.md), and the seasons in
[season-lifecycle.md](season-lifecycle.md).

- Migrations: `supabase/migrations/20261130200000_group_competition_projections.sql`
  (tables, replay, refresh, reconcile) and
  `supabase/migrations/20261201120000_replay_projections_on_match_mutation.sql`
  (triggers) and
  `supabase/migrations/20261201140000_audit_closed_season_corrections.sql`
  (correction audit) and
  `supabase/migrations/20261201160000_group_season_awards.sql` (awards,
  MAR-239).
- Tests: `supabase/tests/group_competition_projections_test.sql` (rules, RLS,
  retries, reconcile), `supabase/tests/group_projection_replay_test.sql`
  (every kind of match mutation, timezone, rollback, self-healing),
  `supabase/tests/group_season_corrections_test.sql` (correction audit),
  `supabase/tests/group_season_awards_test.sql` (awards) and
  `apps/app/src/lib/competition-projections.integration.test.ts`. The
  integration test checks parity with `computeGroupElo`, `computeSeasons` and
  `computeSeasonAwards` on 1,100 matches across six quarters.

## What is stored

| Table | One row per | Notes |
| --- | --- | --- |
| `group_rating_events` | player per eligible match | Ratings, expectations and team means at full precision. Round them like `roundRating` (1 decimal, 4 for `expected`). `delta` = `rating_after - rating_before`. |
| `group_season_standings` | player per quarter with an eligible match | Rank (shared on exact ties), points by the quarter's `rule_version`, W/D/L, games. |
| `group_season_awards` | holder per award per quarter (per week for `unbeaten_week`) | The evidence, and `granted_at`: when the holder first got it. A unique key on (group, quarter, award, player, week) rules out a second grant. |
| `group_season_corrections` | change to an ended quarter's standings or awards | See "Corrections to ended seasons" below. |
| `group_projections` | group | `projection_version`, timezone, the row counts (`awards` null until the group's awards were first computed) and `refreshed_at` of the last replay. |

Members of the group can read all these tables. Only the replay functions
write to them. `player_id` has no foreign key, so results never depend on a
player row (see "Player deletion" below). `match_id` has none either since
MAR-254: its check locked the match against a concurrent delete (a deadlock),
and the replay removes a deleted match's rows.

## Replay

`private.group_replay_matches` reads the group's eligible matches in one
statement, so the replay sees a single snapshot. The order is `date`, then
`created_at` (microseconds), then `id`, the same order as `computeGroupElo`.
Eligibility is `private.match_is_season_eligible` from MAR-233. Elo and
standings both come from that one read.

`private.competition_projection_version()` returns 1. When a replay's rules or
output change, bump it in a new migration, then refresh every group.

## Keeping it current (MAR-254)

Every client (web, native, Watch, MCP) writes to `public.matches`, so three
statement triggers there cover them all. Per statement they compare the
eligible rows before and after on group, date, `created_at`, teams and sets.
Rows that did not change cancel out, so live scoring, court numbers and a
second `finished_at` write nothing. For each touched group,
`private.replay_group_projections`:

1. takes the group's lock (the same one as `refresh_group_projections`), so
   concurrent mutations wait and then build on each other;
2. replays Elo from the earliest affected match (the earlier of each changed
   match's old and new position), seeded by the stored rows before it, which
   it keeps;
3. recomputes only the quarters the changed matches left or entered.

It replays the whole group instead when there is no stored projection, it is
from another projection version or timezone, or the kept rows do not line up
with the matches. A group timezone change replays the whole group too. The
replay runs in the writing transaction, so a rollback undoes it. It does not
sync seasons: they still roll over on read, and a quarter without a season row
uses the latest rules, as its season will.

Lock order: a transaction that writes several matches of one group in
separate statements holds the group lock from its first write. Another
transaction holding a row lock on a later match can then deadlock with it, and
Postgres aborts one of them (`40P01`). Every current writer changes one match
per statement and transaction, or the same match again. A future writer that
edits several matches should do it in one statement, or take the group lock
first (`pg_advisory_xact_lock(hashtextextended('group_projections:' || group_id, 0))`).

Cost on a 1,100-match group (local): about 60 ms to edit the latest match,
110 ms the earliest, under 1 ms for an edit that changes nothing replayed.

## Corrections to ended seasons (MAR-255)

When a replay changes the stored standings of a quarter that has ended
(`closing` during its grace days, or `closed`), it writes one row to
`group_season_corrections` per changed quarter, in the same transaction and
under the same group lock:

| Column | Holds |
| --- | --- |
| `year`, `quarter`, `version` | The quarter, and 1, 2, 3… per quarter in the order of its corrections |
| `season_status` | `closing` or `closed` at the time (from `group_seasons.closes_at`, or 7 days after the quarter if its row is not synced yet) |
| `cause`, `match_ids` | `match_insert`, `match_update`, `match_delete` (with the statement's changed matches), `group_timezone` or `refresh` |
| `changed_by`, `corrected_at` | `auth.uid()` of whoever wrote (null for the service role, an operator or the database), and when |
| `old_champions`, `new_champions` | Rank 1 before and after (several on an exact tie, empty for no standings) |
| `old_podium`, `new_podium` | Ranks 1 to 3: `[{playerId, rank, points}]` |
| `rule_version`, `projection_version` | The rules the new standings use |

What counts: any difference in the quarter's standings (rank, matches, W/D/L,
points, games), not only a new champion, so the "corrected on" note never
hides a change. A replay that leaves them as they were (an edit that moves a
match within its quarter, the same score in another set order, a retry, a
refresh with nothing to change) writes nothing, and so does a change to the
current quarter. A group's first replay is not a correction. A late recording
during the grace days counts: the quarter has ended and people may have seen
its table.

Members read their group's records; only the replay writes them.
`get_group_seasons` returns `correctedAt` per season (the latest record's time,
or null) for the "corrected on <date>" note; older payloads without it parse as
null.

## Awards (MAR-239)

The rules are in [seasons-elo-awards.md](seasons-elo-awards.md) ("Seasonal
awards"). `private.compute_group_season_awards` mirrors `computeSeasonAwards`
from the stored standings and rating events and the replayed matches.

- The replay recomputes the awards of the quarters a change left or entered,
  and of every quarter from the first replayed match on: a correction moves
  the later Elo, so Most Improved and Giant Killer can change in later
  quarters even when their standings don't.
- Rows that stay keep `granted_at`; a changed evidence is updated in place; a
  lost award is deleted; a new one is inserted with the replay's time.
- A replay that changes an ended quarter's standings **or award holders**
  (who holds which award, and for which week) writes a correction record, now
  with `old_awards` and `new_awards` (`[{award, playerId, weekStart,
  evidence}]`; null on records written before MAR-239). A quarter whose
  holders alone changed is a correction too. A change to the evidence alone
  (an edit to an earlier quarter moves Elo and nudges a Most Improved gain or
  a Giant Killer expectation) updates the award without a record, so it does
  not mark the season "corrected" (owner decision, 1 December 2026).
- A group's first awards (`group_projections.awards` null) are not a
  correction: the migration's backfill grants every past quarter's awards
  retrospectively, at deploy time.
- `reconcile_group_projections` compares the stored awards with awards
  computed from the stored standings and rating events.
- Clients read them with `getGroupSeasonAwards` (`@padelaso/data`). Seasons
  disabled (`seasons_enabled = false`) still keep their awards current;
  hiding them, and pausing grants for closure snapshots, belongs to MAR-240
  and the clients.

Closure snapshots (MAR-240) stay as they were taken; the correction records
are the trail from them to the current result.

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

Each migration's backfill refreshes every group.

## Reading (MAR-256)

Clients read the projection through `@padelaso/data`, which web, native and
MCP share:

- `getGroupElo` pages `group_rating_events` (order `sequence`, `team`,
  `player_id`) and rounds like `computeGroupElo`. Within a match it lists
  players by id rather than roster order; every number is the same.
- `getGroupSeasonStandings` pages `group_season_standings` into one table per
  quarter (standings and leaders, as `computeSeasons`). The per-match timeline
  is not stored; replay the quarter's matches with `computeSeasonStandings`
  when a screen needs it.

Both read past the API's 1,000-row cap and return nothing for a non-member.
Builds released before this change still replay the matches themselves; the
matches stay readable, so they keep working and show the same numbers.

## Deploy

MAR-239: apply `20261201160000`. It adds `group_season_awards`, the
`group_projections.awards` and `group_season_corrections.old_awards` /
`new_awards` columns, and replaces `replay_group_projections`,
`refresh_group_projections` and `reconcile_group_projections`. Its backfill
refreshes every group: standings and Elo are unchanged, so it writes no
correction, and it grants every quarter's awards. Then run the "out of sync"
check. Clients don't read awards yet (MAR-242), so the apply and merge order
does not matter.

MAR-255: apply `20261201140000`. It adds the table and the policy, and
replaces `replay_group_projections` (new `p_cause` and `p_match_ids`
arguments), the two trigger functions and `get_group_seasons` (adds
`correctedAt`). It writes no data and no records. Then merge: the clients'
contract accepts payloads with or without `correctedAt`, so the order does not
matter.

MAR-254: apply `20261201120000`, then run the "out of sync" check. Its
backfill refreshes every group to catch up on matches changed since slice 1.
Clients do not depend on it, so the apply and merge order does not matter.

MAR-253:

1. Apply the migration. It only adds objects and fills the new tables. It never
   writes to `matches`, `players` or `groups`. It runs `sync_group_seasons` for
   each group, which is already part of every `get_group_seasons` read.
2. Check it: the "every group out of sync" query above returns no rows.
3. Merge. No client depends on it yet, so the order does not matter.

The migration is idempotent. Running it again rebuilds the same rows.

## Rollback

The projections are derived data: dropping them loses nothing that a refresh
cannot rebuild.

MAR-239 only (awards stop; their `granted_at` times are lost). Re-run the
`create or replace` statements for `replay_group_projections` from
`20261201140000_audit_closed_season_corrections.sql`, and for
`refresh_group_projections` (`20261201120000`) and
`reconcile_group_projections` (`20261130200000`), after:

```sql
begin;
drop function if exists private.compute_group_season_awards(uuid, private.replay_match[], date[]);
drop function if exists private.ended_season_awards(uuid, text, timestamptz, date[]);
drop table if exists public.group_season_awards;
alter table public.group_projections drop column if exists awards;
-- Keep group_season_corrections.old_awards/new_awards: they hold history.
delete from supabase_migrations.schema_migrations where version = '20261201160000';
commit;
```

MAR-255 only (keeps slices 1 and 2; corrections stop being recorded and the
records are lost). Restore `replay_group_projections`, both trigger functions
and `get_group_seasons` from
`20261201120000_replay_projections_on_match_mutation.sql` and
`20261130150000_group_season_lifecycle.sql`, after:

```sql
begin;
drop function if exists private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[], text, uuid[]);
drop function if exists private.ended_season_standings(uuid, text, timestamptz, date[]);
drop function if exists private.season_podium(jsonb);
drop function if exists private.season_champions(jsonb);
drop table if exists public.group_season_corrections;
-- Then the create or replace statements named above.
delete from supabase_migrations.schema_migrations where version = '20261201140000';
commit;
```

MAR-254 only (keeps slice 1; projections stop following match changes):

```sql
begin;
drop trigger if exists matches_replay_projections_insert on public.matches;
drop trigger if exists matches_replay_projections_update on public.matches;
drop trigger if exists matches_replay_projections_delete on public.matches;
drop trigger if exists groups_replay_projections_timezone on public.groups;
drop function if exists private.replay_projections_after_match_change();
drop function if exists private.replay_projections_after_timezone_change();
delete from supabase_migrations.schema_migrations where version = '20261201120000';
commit;
```

`private.replay_group_projections` stays: `refresh_group_projections` now
calls it. So do the resumable `compute_group_rating_events`, the `created_at`
field of `private.replay_match` and the dropped `match_id` foreign key.

Everything (MAR-253 and MAR-254), after the MAR-254 rollback above (add
`drop function if exists private.replay_group_projections(uuid, timestamptz, timestamptz, uuid, timestamptz[]);`
after dropping `refresh_group_projections`):

```sql
begin;
drop function if exists public.reconcile_group_projections(uuid);
drop function if exists public.refresh_group_projections(uuid);
drop table if exists public.group_projections;
drop table if exists public.group_season_standings;
drop table if exists public.group_rating_events;
drop function if exists private.competition_projection_version();
drop function if exists private.compute_group_season_standings(uuid, private.replay_match[]);
drop function if exists private.compute_group_rating_events(private.replay_match[], integer, uuid[], double precision[], integer[]);
drop function if exists private.group_replay_matches(uuid);
drop type if exists private.replay_match;
delete from supabase_migrations.schema_migrations where version = '20261130200000';
commit;
```

## Player deletion (MAR-257)

Owner decision, 30 November 2026: a deleted player's past results keep
counting. Migration
`supabase/migrations/20261201100000_keep_results_on_player_deletion.sql`,
tests in `supabase/tests/player_deletion_test.sql` and the last case of the
integration test.

| | Before | Now |
| --- | --- | --- |
| Matches | Player removed from `team1`/`team2`: a team of one, ineligible | Untouched, still 2v2 |
| Player row | Deleted | Anonymous placeholder: name `Jugador eliminado`, emoji `👤`, no `user_id` or `created_by`, `deleted_at` set. Hidden from every client by the restrictive policy "Deleted players are hidden" |
| Linked profile | `player_id` set null by the foreign key | Set null by the function |
| Events and votes | Removed by cascade | Removed by the function (same result) |
| Elo | Matches dropped out, ratings moved | Unchanged for everyone; the placeholder keeps its rows |
| Season standings | Matches dropped out | Unchanged before the quarter of deletion. From that quarter on (group timezone) the placeholder has no row and the others are re-ranked; their results are the same |
| Projections | Stale until the next refresh | Refreshed in the same transaction |

Projection version 2 carries the standings rule; `computeSeasons` mirrors it
with the `deletedPlayers` option. The apps already show an id they can't
resolve as "Jugador eliminado", so no client change was needed. The
service-role Shortcut and Watch routes (`/api/shortcut/options`,
`/api/events`) filter `deleted_at is null` themselves, since they bypass RLS.
`delete_player_atomic` still returns `player_id` and a numeric
`updated_matches` (now always 0) for older web clients, plus `kept_matches`.

The one match that lost a player under the old rule stays ineligible: the
removed id can't be recovered.

Rollback: restore `delete_player_atomic` from
`20260915224756_authorize_atomic_player_deletion.sql`, and
`compute_group_season_standings` and `competition_projection_version` (1) from
`20261130200000_group_competition_projections.sql`, then refresh every group.
Keep `deleted_at` and the policy so existing placeholders stay hidden; they
then count in standings like any player.
