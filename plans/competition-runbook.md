# Competition runbook: check, monitor, rebuild, roll back (MAR-331)

For the owner, before and after competition (seasons, Elo, awards) is enabled
for every group ([MAR-333](https://linear.app/marciobarrios/issue/MAR-333)).
How the projections work: [competition-projections.md](competition-projections.md).
Release gate: [competition-release-gate.md](competition-release-gate.md).
How groups play before and after the pilot: [competition-pilot-metrics.md](competition-pilot-metrics.md).

Production runs are done by the owner. Every command below runs from the
repository root. Match data (`matches`, `players`, `groups`) is never
rewritten by any step here, except the opt-out toggle in "Roll back", which
an admin can also flip in the app.

## Connecting

Once: `pnpm exec supabase login` and
`pnpm exec supabase link --project-ref <project ref>`. Then every command
below uses `--linked` (the Management API, one statement per call). With the
database password instead (dashboard, Connect), use
`--db-url "$DB_URL"` in place of `--linked`. Locally, `--local`.

The two checks and the read queries write nothing on any connection: each is
a single `select`, and the checks call only stable or immutable functions,
where Postgres refuses any write. Don't rely on a read-only connection
option: the pooler can drop it. Only the backfill, "Rebuild" and "Roll back" write.

## 1. Before enabling

**Legacy completion check.** The season migration
(`20261130150000_group_season_lifecycle.sql`) marked every older match with a
played set as finished. A match it missed counts nowhere, and the
reconciliation can't see it (it is missing from both sides).

```bash
pnpm exec supabase db query --linked -o table -f supabase/ops/legacy_completion_check.sql
```

Expect `ok = true` and an empty `unfinished_match_ids`. `migration_applied_at`
is when the migration ran (the earliest season row). If it looks wrong (for
example a season row was deleted), edit the `cutoff` line at the top of the
file to the real time. If `ok` is false, the listed matches were never
counted: ask the group whether each was finished. Finishing one from the app
("Finalizar partido") replays the group; if it lands in an ended quarter, that
quarter gets a correction record. Don't update `matches` by hand.

**Reconciliation.**

```bash
pnpm exec supabase db query --linked -o table -f supabase/ops/competition_reconciliation.sql
```

One row per group, problems first. Expect `in_sync = true` everywhere. The
columns are explained at the top of
[competition_reconciliation.sql](../supabase/ops/competition_reconciliation.sql):
Elo, standings and awards against a fresh replay; the stored Elo chain
checked on its own, across quarters (`elo_cross_quarter_breaks`); missing
quarters (`season_gaps`); closed quarters whose latest snapshot disagrees
(`snapshot_drift`); and the `group_projections` bookkeeping
(`state_mismatch`). A group out of sync: see "Rebuild one group".

## Enable for every group (MAR-333)

Competition is on for every group by default: `groups.seasons_enabled`
defaults to `true` for new and existing groups (since
`20261130150000_group_season_lifecycle.sql`), and a group admin can switch it
off in the group settings ("Roll back", step 1). There is no pilot and no
other flag. What's left is the full backfill, after the MAR-333 PR is merged:

1. Run the legacy completion check and the reconciliation (section 1). Save
   both outputs privately. Note any group with `seasons_enabled = false`: an
   admin switched it off, and the backfill leaves that choice alone.
2. Export the closure snapshots, corrections and awards ("Roll back",
   above step 1).
3. Run the backfill: every group's full history, replayed under its lock.

   ```bash
   pnpm exec supabase db query --linked -o table -f supabase/ops/competition_backfill.sql
   ```

   It writes only the projections (rating events, standings, awards, and
   any closure a quarter was due), never `matches`, `players` or `groups`.
   Safe to run again.
4. Run the reconciliation again. Expect `in_sync = true` for every group.
   `eligible_matches` may differ from step 1's only by matches recorded,
   finished or deleted since then, or edited so they start or stop counting
   (a score correction that adds or removes the only played set); a difference the group's activity can't
   explain needs investigating. A group out of sync: rebuild it (section 3),
   then follow "Roll back" if it stays out of sync.
5. Check for new corrections (section 2, item 3). On a group already in sync
   the backfill writes none; any `refresh` record means a stored result
   changed: compare it with step 1's output.

Tested on the local stack by
`apps/app/src/lib/competition-reconciliation.integration.test.ts` "replays
every group again without changing a group already in sync".

## 2. After enabling: what to watch

For the first week, daily, and after any deploy or migration that touches
competition:

1. **The reconciliation** above. Every group `in_sync`.
2. **Database errors from the replay.** Match writes replay the group in the
   same transaction, so a replay error fails the write. In the dashboard,
   Logs, Logs Explorer:

   ```sql
   select timestamp, event_message
   from postgres_logs
   where regexp_contains(event_message, 'deadlock|replay_group_projections|group_projections|group_season')
   order by timestamp desc
   limit 100
   ```

   Any `deadlock detected` (`40P01`) is unexpected: every current writer
   changes one match per transaction (see "Lock order" in
   competition-projections.md).
3. **Corrections to ended seasons.** Each is a visible "corrected on" note,
   so a burst means something rewrote history:

   ```bash
   pnpm exec supabase db query --linked -o table \
     "select group_id, year, quarter, cause, count(*) as records, max(corrected_at) as latest
      from public.group_season_corrections
      where corrected_at > now() - interval '7 days'
      group by 1, 2, 3, 4 order by records desc"
   ```

   `match_insert`, `match_update` and `match_delete` are people editing old
   matches. `refresh` means a rebuild changed a result; `group_timezone`, a
   timezone change.
4. **App errors.** Vercel runtime errors for the `padelaso` project on
   `/temporada` and `/stats`, and the MCP's `get_player_stats` (it reads
   `get_group_competition`).

## 3. Rebuild one group

When the reconciliation shows a group out of sync, first save what it
reports, then rebuild:

```bash
pnpm exec supabase db query --linked \
  "select public.refresh_group_projections('<group id>')"
```

It replays the group's full history under the group's lock and replaces its
rating events, standings and awards. Safe to retry or to run while people
record matches. It never writes to `matches`. Then run the reconciliation
again: the group should be `in_sync`.

What a rebuild can write besides the projection:

- An ended quarter whose standings or award holders change gets a correction
  record (`cause = 'refresh'`), and a closed quarter with a snapshot gets its
  next version. That is the audit trail of the fix; members see "corrected
  on".
- An award that comes back is granted again with the rebuild's time.
- Quarters that closed since the last read are closed and snapshotted first.

Every group (after a fix to the replay, or a projection version bump), the
backfill:

```bash
pnpm exec supabase db query --linked -o table -f supabase/ops/competition_backfill.sql
```

**`snapshot_drift` that survives a rebuild.** A rebuild writes a correction
(and the next snapshot version) only when it changes the stored result. When
the projection was already right and only a closed quarter's latest snapshot
disagrees, the rebuild changes nothing and the drift stays: a correction was
missed. Members see it: closed seasons in Stats and Campeones show the latest
snapshot, so they show the stale table or award holders. Snapshots can't be
edited (a trigger refuses it). Find the quarters, then open an issue with the
output; don't insert a version by hand. In the SQL editor, with the group id
in both places:

```sql
with latest as (
  select distinct on (year, quarter) year, quarter, version, standings, awards
  from public.group_season_snapshots where group_id = '<group id>'
  order by year, quarter, version desc
), compared as (
  select l.year, l.quarter, l.version as latest_version,
    l.standings is distinct from c.standings as table_differs,
    (select jsonb_agg(a - 'evidence' - 'grantedAt' order by a ->> 'award', a ->> 'playerId', a ->> 'weekStart')
       from jsonb_array_elements(l.awards) as a)
      is distinct from
    (select jsonb_agg(a - 'evidence' - 'grantedAt' order by a ->> 'award', a ->> 'playerId', a ->> 'weekStart')
       from jsonb_array_elements(c.awards) as a) as holders_differ
  from latest as l
  cross join lateral private.season_snapshot_content('<group id>', l.year, l.quarter) as c
)
select * from compared where table_differs or holders_differ order by year, quarter
```

`table_differs`: the snapshot's table is not the stored one. `holders_differ`:
someone holds an award the snapshot doesn't show, or the other way round
(evidence alone is ignored: it changes without a correction by design).

## 4. Roll back without losing match data

The projections are derived from `matches`: dropping them loses nothing a
rebuild can't recreate. Three things are not derived and can't be rebuilt:
the closure snapshots (what a group saw at closure), the correction records,
and the awards' `granted_at`. Export them before any step that drops tables:

```bash
for t in group_season_snapshots group_season_corrections group_season_awards; do
  pnpm exec supabase db query --linked -o json "select * from public.$t" > "$t.json"
done
```

They contain player ids; keep the files private and out of the repository.

From least to most drastic:

1. **One group opts out.** A group admin switches seasons off in the group
   settings. Standings and awards are hidden; everything stays stored and
   current, and switching back on shows it again. As the owner:
   `update public.groups set seasons_enabled = false where id = '<group id>'`.
2. **A group's numbers are wrong.** Rebuild it (section 3).
3. **The replay breaks match recording** (writes fail with a replay error and
   a fix isn't quick). Pause it: drop the four triggers, keep their
   functions. Recording works again; the projections stop following changes,
   so the reconciliation shows changed groups out of sync.

   ```bash
   pnpm exec supabase db query --linked -f supabase/ops/competition_pause_replay.sql
   ```

   To resume after the fix, re-create them (as
   `20261201120000_replay_projections_on_match_mutation.sql` defines them; the
   functions are already the current ones). The same transaction replays
   every group, holding `groups` and `matches` locked, so the app waits until
   it commits (seconds for one group). If it fails with `deadlock detected`,
   nothing changed: run it again. Then run the reconciliation:

   ```bash
   pnpm exec supabase db query --linked -f supabase/ops/competition_resume_replay.sql
   pnpm exec supabase db query --linked -o table -f supabase/ops/competition_reconciliation.sql
   ```

   Edits to ended quarters made during the pause are recorded by that
   catch-up, as `cause = 'refresh'` without who made them. Pause, resume and
   backfill are tested on the local stack by
   `apps/app/src/lib/competition-reconciliation.integration.test.ts`
   "pauses the replay without blocking match recording, then resumes and
   catches up with nothing lost".
4. **Remove a whole slice** (snapshots, awards, corrections or everything).
   Export first (above), then the matching section of "Rollback" in
   competition-projections.md, newest slice first. Revert the app first when
   it reads what you drop. Removing everything (MAR-253) drops
   `refresh_group_projections`, which `delete_player_atomic` calls, so
   deleting a player would fail. Before dropping it, re-run the
   `create or replace function public.delete_player_atomic` statement from
   `20261201100000_keep_results_on_player_deletion.sql` without its
   `perform public.refresh_group_projections(target_group_id);` line. Don't
   restore the older version from `20260915224756`: it removes the player
   from their past matches' teams, which loses match data.

No step here deletes or rewrites matches, players or groups.
