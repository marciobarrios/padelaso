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
  MAR-239) and
  `supabase/migrations/20261202100000_close_season_snapshots.sql` (closure
  snapshots, MAR-240).
- Tests: `supabase/tests/group_competition_projections_test.sql` (rules, RLS,
  retries, reconcile), `supabase/tests/group_projection_replay_test.sql`
  (every kind of match mutation, timezone, rollback, self-healing),
  `supabase/tests/group_season_corrections_test.sql` (correction audit),
  `supabase/tests/group_season_awards_test.sql` (awards),
  `supabase/tests/group_season_closure_test.sql` (closure snapshots) and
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
| `group_season_snapshots` | version of a closed quarter | Version 1 at closure, one more per correction. See "Closure snapshots" below. |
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
sync seasons: they still roll over on read or on schedule, and a quarter
without a season row uses the latest rules, as its season will.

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
- `challenge_met` (MAR-779) also reads the season's stored goal
  (`group_season_challenges`). Storing a goal recomputes that season's awards
  (trigger `group_season_challenges_award`), since enough matches may have been
  played before the season was first read.
- Clients read them with `getGroupSeasonAwards` (`@padelaso/data`). Seasons
  disabled (`seasons_enabled = false`) still keep their awards current;
  clients hide them, and closure snapshots pause (MAR-240, below).

## Closure snapshots (MAR-240)

A quarter closes 7 local days after it ends (`group_seasons.closes_at`). At
closure, `group_season_snapshots` keeps its final result: the full table,
every award with its evidence and `granted_at` (the champion and podium are
their award holders, so a place below the match minimum stays vacant), and
the rule and projection versions.

| Version | Kind | When |
| --- | --- | --- |
| 1 | `closure` | The season existed before it ended and closes in this call |
| 1 | `retroactive` | The season was backfilled (`backfilled_at`), or it was already `closed` with no snapshot: it closed while the group had seasons disabled |
| 2, 3… | `correction` | A correction record of the closed quarter (`correction_id` links it: who, when, why, old and new champions, podium and awards) |

- **On a schedule, and on read.** Every five minutes the `close-due-seasons`
  job runs `private.close_group_seasons` for the groups with something due
  (MAR-822). It also runs on every `get_group_seasons` read and every
  `refresh_group_projections` (before its replay), in place of the bare season sync, and before seasons are switched
  on or off. It takes the group's projection lock, syncs the seasons, then
  snapshots every `closed` season without one. So a quarter closes on the
  first job, read or refresh after `closes_at`; until then nobody sees it
  closed, as during its grace days, and a change to it is in version 1 and in its
  correction record (owner-visible trail: who, when, old and new podium and
  awards). A read with nothing due (no season past its
  `closes_at` without a snapshot, and a season covering now) only syncs, as
  before, without the lock. Quarters a sync adds further back (an old match
  recorded) close on the next read. A closure computed weeks late takes the
  result as it stands then, still as a `closure`.
- **Once.** The primary key (group, year, quarter, version) and the lock make
  a second version 1 impossible: retries, concurrent reads and rebuilds
  converge on one snapshot. A rolled-back closure leaves nothing, and the
  next read takes it.
- **Grace days.** Nothing is snapshotted while the quarter is `closing`; late
  recordings and corrections in those days are in the closure.
- **Never rewritten.** No role may update a row (a trigger refuses it, even
  for the owner). A correction to a closed quarter with a snapshot appends
  the next version from a trigger on `group_season_corrections`, in the
  replay's transaction, so it always follows the record. The latest version
  is the current result; version 1 stays as the group saw it at closure.
  A change to the evidence alone writes no correction, so no version either.
- **Seasons disabled.** Quarters keep closing but get no snapshot. Switching
  seasons off first takes any closure that was due while on; switching them
  on first syncs the seasons while still off (trigger
  `groups_close_seasons_before_toggle`), so the first read after
  re-enabling snapshots the quarters that closed in between as
  `retroactive`, dated then.
  Corrections to an already snapshotted quarter keep adding versions while
  disabled, so re-enabling shows the history as if never disabled.
- **Empty quarters** (no eligible match) close with empty standings, no
  champion and no awards; a quarter below the match minimum has a table and
  no champion.
- **Lock order** is the projection lock, then the season lock, everywhere
  (`refresh_group_projections` already did it). Match triggers take only the
  projection lock. A read that closes a quarter waits for a concurrent match
  write in the group to commit, and the other way round; other reads don't.
- **Audit surface.** Members can read the snapshots and the correction
  records, including `changed_by` (a user id, as `matches.created_by`).
  Clients show who made a correction to group admins only (seasons UX spec
  §4.5); everyone sees the "corrected on <date>" note (`correctedAt`) and
  the versions.

Clients read them with `getGroupSeasonSnapshots` (`@padelaso/data`): every
version, oldest season first, with the same standings shape as
`getGroupSeasonStandings`, and the champions and podium taken from the
awards. A snapshot's champions are the champion award holders (6 matches);
a correction record's `new_champions` is rank 1 whatever the matches.

## Operations (SQL editor or the service role)

Before and after enabling competition, use the read-only checks and the
runbook in [competition-runbook.md](competition-runbook.md) (MAR-331): every
group against a fresh replay, the Elo chain across quarters, closure
snapshots, and the legacy completion check. The one-group queries:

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

MAR-245: apply `20261202120000` **before** merging. It adds
`get_group_competition` (the MCP's read of seasons, Elo and awards) and
replaces `mcp_private.check_request` to allow it for OAuth tokens. It writes
no data. The new MCP code calls it from `get_player_stats` too, so without it
that tool fails; web and native don't use it.

MAR-240: apply `20261202100000`. It adds `group_season_snapshots`, the
closure and correction-version functions and triggers, and replaces
`get_group_seasons` (same payload) and `refresh_group_projections` (same
result). It writes no data and runs no backfill, so it holds no group lock
while live writes run. Each group's quarters that closed before it are
snapshotted, as `retroactive`, on the group's next read or refresh. To take
them all at once afterwards (optional, safe to retry):

```sql
select g.id, private.close_group_seasons(g.id) from public.groups g order by g.id;
```

No client reads snapshots yet (MAR-242), so the apply and merge order does
not matter.

MAR-779: apply `20261224120000`, then merge right away. Clients from before it
reject an award type they don't know, so a group that meets its challenge in
between can't load its seasons until its client is updated. It replaces
`compute_group_season_awards`, adds the trigger on `group_season_challenges`
and replays the groups that already have a challenge. Then run the "out of
sync" check.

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
cannot rebuild. Snapshots are not: they keep what the group saw at closure,
so export them before dropping.

MAR-779 only (the award disappears from live seasons; snapshots keep it, so
keep the clients that know it). Restore `compute_group_season_awards` from
`20261209090000_share_season_entries_and_quarter_end.sql`, after:

```sql
begin;
drop trigger if exists group_season_challenges_award on public.group_season_challenges;
drop function if exists private.award_season_challenge();
delete from public.group_season_awards where award = 'challenge_met';
-- Then the create or replace statement named above. The check constraint can stay.
delete from supabase_migrations.schema_migrations where version = '20261224120000';
commit;
```

MAR-240 only (closures stop; snapshots are lost). Restore `get_group_seasons`
from `20261201140000_audit_closed_season_corrections.sql` and
`refresh_group_projections` from `20261201160000_group_season_awards.sql`,
after:

```sql
begin;
drop trigger if exists group_season_corrections_snapshot on public.group_season_corrections;
drop function if exists private.snapshot_corrected_season();
drop trigger if exists groups_close_seasons_before_toggle on public.groups;
drop function if exists private.close_seasons_before_toggle();
drop function if exists private.close_group_seasons(uuid, timestamptz);
drop function if exists private.season_snapshot_content(uuid, smallint, smallint);
drop table if exists public.group_season_snapshots;
drop function if exists private.reject_snapshot_update();
-- Then the create or replace statements named above.
delete from supabase_migrations.schema_migrations where version = '20261202100000';
commit;
```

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
