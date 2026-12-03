# Competition release gate (MAR-330)

Slice 1 of [MAR-246](https://linear.app/marciobarrios/issue/MAR-246). Every
automated item of the competition release gate, with the test that fails if
the behaviour breaks. The rules are in
[seasons-elo-awards.md](seasons-elo-awards.md), the seasons in
[season-lifecycle.md](season-lifecycle.md) and the stored projections in
[competition-projections.md](competition-projections.md).

`pnpm check` runs all of them (Vitest, `pnpm test:db`, `pnpm test:integration`).
Test names are quoted so they can be found with a search.

Paths used below:

- `domain/`: `packages/domain/tests/`
- `data/`: `packages/data/tests/`
- `db/`: `supabase/tests/`
- `int/`: `apps/app/src/lib/` (integration tests on the local stack)

## Checklist

| Gate item | Covered by |
| --- | --- |
| **Shared fixtures, web/native/MCP parity** | Web (`apps/app/src/lib/supabase-hooks.ts`) and native (`apps/mobile/src/competition/use-group-season.ts`) call the same `@padelaso/data` reads. `int/competition-projections.integration.test.ts` "serves every client the engines' numbers from the projection, past 1,000 matches" compares those reads with `computeGroupElo`, `computeSeasons` and `computeSeasonAwards`. MCP reads `get_group_competition`: `data/reads.test.ts` "maps the one RPC exactly as the separate table reads", and `int/mcp/oauth.integration.test.ts` "reads seasons, Elo and awards through the membership-checked RPC, as the apps read them" compares `get_season_standings` and `get_elo_ratings` with the apps' reads. This proves the data each client reads is the same; that each app's loader and screens show all of it is checked by hand in [MAR-332](https://linear.app/marciobarrios/issue/MAR-332) (the native loader `use-group-season.ts` has no automated test). |
| **Group isolation (pgTAP)** | `db/group_competition_projections_test.sql` "a non-member cannot read the group's rating events", "… standings or projection state", "a member cannot insert standings / update rating events / run a refresh". `db/group_season_awards_test.sql` "a non-member cannot read another group's awards". `db/get_group_competition_test.sql` "a group the caller is not in is not found". `db/group_season_lifecycle_test.sql` "an outsider sees no seasons of another group". Writes to another group: `db/create_match_test.sql` "a non-member cannot record a match in the group", `db/update_match_test.sql` "a non-member cannot change the group's match". |
| **More than 1,000 matches** | `int/competition-projections.integration.test.ts` "replays the full history beyond 1,000 matches exactly like the TS engines" (1,100 matches, six quarters). `domain/seasons.test.ts` "uses the full history, beyond 1,000 matches". `int/match-list.integration.test.ts` (1,001 matches past the API's row cap). |
| **DST and group timezone** | `db/group_season_lifecycle_test.sql` "summer time: 23:59:59 local on 30 June is still Q2", "DST: Q1 starts at CET midnight and ends at CEST midnight; grace is 7 local days", "DST: Q4 starts at CEST midnight and ends at CET midnight", "a timezone change re-times seasons in the new zone". `db/group_projection_replay_test.sql` "a timezone change replays the whole group". `domain/seasons.test.ts` "uses calendar quarters in the group's timezone". |
| **Concurrent writes** | `int/competition-projections.integration.test.ts` "stays equal to a fresh replay through concurrent edits from several clients" and "converges on the same rows after retries and concurrent refreshes". `db/group_season_lifecycle_test.sql` "concurrent syncs create each quarter once". `db/update_match_test.sql` and `db/add_match_events_test.sql` races. |
| **Match correction, delete, retry** | `db/group_projection_replay_test.sql` "a score edit / a team change / moving a match to another quarter / deleting a match keeps the projection in sync". Retries: **`db/competition_release_gate_test.sql`** "a retried create_match replays the saved match", "the retry leaves Elo, standings and awards as they were", "the retried correction leaves Elo, standings and awards as they were" (new). `db/group_competition_projections_test.sql` "refreshing again writes identical rating events (nothing counted twice)". |
| **Closed-season recalculation, auditable** | `db/group_season_corrections_test.sql` "a correction that changes a closed quarter writes one record", "the record names the edited match / who made the change", "the old champion is p1", "the new champion is p2", "retrying the same correction writes no second record", "other groups get no records". `db/group_season_closure_test.sql` "a correction to a closed quarter adds one version". |
| **Retrospective award parity** | `int/competition-projections.integration.test.ts` (`expectReadsMatchEngines`: stored awards equal `computeSeasonAwards`, all 9 award kinds reached). `db/group_season_awards_test.sql` "reconcile finds the stored awards equal to a fresh computation", "the awards still equal a fresh computation". |
| **No inactivity decay** | `domain/elo.test.ts` "carries ratings across quarters and years: no seasonal reset or inactivity decay". |
| **History retained after opt-out; re-enable** | `db/group_season_lifecycle_test.sql` "disabling deletes or rewrites no season", "disabling leaves every match untouched", "re-enabling restores the same seasons, plus the quarter that started meanwhile". **`db/competition_release_gate_test.sql`** "switching seasons off deletes or rewrites no rating event, standing or award", "a match recorded while seasons are off still moves Elo", "and counts in its quarter's standings", "switching seasons back on grants nothing twice and rewrites nothing" (new). `db/group_season_closure_test.sql` "re-enabling takes the missed closure" (a retroactive snapshot), and `int/competition-projections.integration.test.ts` "snapshots each closed quarter once, as members' clients read it, through concurrent reads" checks that retroactive snapshots hold the stored standings and awards. |
| **History retained after a player is deleted** | `db/group_projection_replay_test.sql` "the deleted player keeps Elo rows …". `int/competition-projections.integration.test.ts` "keeps a deleted player's results: Elo unchanged, standings as the TS engine computes them". |
| **Tie-break order, shared ranks** | `domain/seasons.test.ts` "ranks by points, then wins …", "ranks by points and wins, then total game difference (not per match)", "uses total, not per-match, game difference when match counts differ", "shares the rank on an exact tie (1, 1, 3) and reports co-champions". `db/group_competition_projections_test.sql` "Q1: 3/2/1 points, ranked by points, wins, game difference; exact ties share the rank". |
| **Quarter rollover** | `db/group_season_lifecycle_test.sql` "year rollover fills every quarter missed since the last sync, without gaps", "statuses never move backwards", "exactly one active season". |
| **7-day closing grace alongside the new quarter** | `db/group_season_lifecycle_test.sql` "the previous quarter is still provisional on its seventh grace day", "the previous quarter closes at local midnight after 7 calendar days", "the new quarter starts immediately while the previous one is closing". `db/group_season_closure_test.sql` "nothing is snapshotted during the grace days". |
| **Uncapped 3/2/1** | `domain/seasons.test.ts` "gives every player 3 for a win, 2 for a draw and 1 for a loss …", "adds up every match of a full quarter: 39 matches over 13 weeks, no cap on points" (new), "scores the fourth and later matches in a week normally: no weekly or season cap", "repeats the same pairing without diminishing points". |
| **K=64 for the first 10, then K=32** | `domain/elo.test.ts` "calibration ends after 10 matches: K=64 on match 10, K=32 on match 11". `db/group_competition_projections_test.sql` "K is 64 for the first ten matches and 32 from the eleventh". |
| **Mixed K and drift** | `domain/elo.test.ts` "cold start: a newcomer calibrates at K=64 against established K=32 players", **"mixed K drifts the group's total rating by the newcomer's extra K, and only while someone calibrates"** (new). `domain/elo-display.test.ts` "lets partners move by different amounts while one of them is calibrating". |
| **Explicit completion** | `db/group_season_lifecycle_test.sql` "a recording that does not mention finished_at is finished", "a live match starts unfinished", "finishing again is a no-op …". `db/group_projection_replay_test.sql` "scoring a live match writes nothing to the projection", "the finished match now counts". |
| **Replay order and determinism** | `domain/elo.test.ts` "orders by played date, then recording time, then id …", "orders by the microseconds Postgres stores …". `db/group_competition_projections_test.sql` "replay order is played date, then recording time, then id", "a fresh replay matches the stored projection". |

## Not automated here

| Gate item | Why | Where |
| --- | --- | --- |
| Legacy completion migration (old rows with a played set marked finished) | A one-off step in `20261130150000_group_season_lifecycle.sql`, already applied; can't be re-run in a test. Reconciling projections can't catch it either: a legacy match left unfinished is missing from both sides. | A separate read-only production query in [MAR-331](https://linear.app/marciobarrios/issue/MAR-331): no match recorded before that migration has a played set and an empty `finished_at`. |
| Full retrospective backfill on production, cross-quarter continuity, rollback and runbook | Needs production data and the owner. The logic is covered above on 1,100 matches. | [MAR-331](https://linear.app/marciobarrios/issue/MAR-331) |
| Physical iOS and Android, Watch and MCP write paths on devices | Needs real devices. Every write path goes through the same match triggers, covered above. | [MAR-332](https://linear.app/marciobarrios/issue/MAR-332) |
| Pilot rollout and default-on with opt-out | Product decision and rollout. | [MAR-333](https://linear.app/marciobarrios/issue/MAR-333) |
| Pilot measurement | Needs pilot data. | [MAR-334](https://linear.app/marciobarrios/issue/MAR-334) |
| Product review, K sweep on a second group | Owner review. | [MAR-335](https://linear.app/marciobarrios/issue/MAR-335) |
