# Competition pilot: how groups play before and after (MAR-334)

For the owner, during and after the competition pilot (seasons, Elo, awards;
[MAR-246](https://linear.app/marciobarrios/issue/MAR-246)). The question is
"did the pilot change how groups play?" This page shows how to get the
numbers, how to read them, and what they can't tell you.

Everything comes from data the app already stores: matches, Elo rating
events, match votes and highlights. Nothing new is collected about anyone,
and the report shows only group-level numbers, never a player's id, name or
email.

## Run it

1. **Check the Elo first.** The Elo columns read the stored rating events.
   Run the reconciliation from the [runbook](competition-runbook.md) and make
   sure the groups you report on are `in_sync`.
2. **Set the window.** Edit the `params` lines at the top of
   [competition_pilot_metrics.sql](../supabase/ops/competition_pilot_metrics.sql):
   - `pilot_start`: the first day competition was on for the group (local day).
   - `weeks`: weeks to compare on each side. 8 is a sensible default; use
     4 at least.
   - `group_ids`: the pilot groups, or `null` for every group with matches.
     A named group always shows, even with no matches (zeros are a result).
     Pilot groups that started on different days need separate runs.
3. **Run it** (read-only: one `select` that calls only immutable functions):

   ```bash
   pnpm exec supabase db query --linked -o table -f supabase/ops/competition_pilot_metrics.sql
   ```

Don't commit the edited params or the output: the output has group names.

## The windows

Each group gets two rows, in whole weeks of local days in the group's
timezone:

- **before**: the `weeks` weeks that end the day before `pilot_start`.
- **after**: from `pilot_start`, only the weeks that have fully ended, up to
  `weeks`. Early in the pilot it is shorter than "before"; the `weeks` column
  says how long each side is. Compare per-week numbers, not totals.

Only matches that count for competition are included: finished, four
different players, at least one played set. A match belongs to the day it
was played, not the day it was recorded.

## The numbers

| Column | What it is | What a change might mean |
| --- | --- | --- |
| `matches_per_week` | Matches played per week | More or less play overall |
| `weekly_active_players` | Players with a match, per week, averaged over every week (an empty week counts as 0) | How many people show up in a typical week |
| `active_players` | Players with at least one match in the window | The size of the group that actually plays |
| `repeat_players_pct` | Active players who played in 2+ different weeks | Whether people come back, or play once |
| `elo_sd`, `elo_range` | Spread of the active players' Elo at the end of the window (standard deviation; highest minus lowest) | How far apart the levels are |
| `partnerships`, `partnership_coverage_pct` | Different teammate pairs, and the share of all pairs the active players could form | Whether people mix or stick to fixed pairs |
| `new_partnerships` | Pairs that had never played together before the window | New pairings tried |
| `votes_per_match`, `highlights_per_match` | Match votes and highlights recorded per match | Engagement with the match itself |
| `seasons_enabled` | Whether the group has competition switched on now | `false` after the pilot started: the group opted out, the clearest feedback there is |

## Reading it honestly

The pilot groups are a handful of friends. Any difference between the two
rows is an observation about those weeks, not evidence that competition
caused it. Write results as observations:

- Yes: "In the 6 weeks after the pilot started, the group played 2.3 matches
  a week, against 1.8 in the 6 weeks before."
- No: "Competition made the group play more."

Before reading anything into a difference, check what else changed:

- **Season and calendar.** Holidays (Christmas, Easter, August), weather,
  daylight and court availability move padel more than any feature.
- **Small numbers.** With 6 to 10 active players, one person joining,
  leaving or getting injured moves every column. A percentage of 4 players
  jumps in steps of 25.
- **Novelty.** The first weeks of anything new look better than later ones.
- **Elo spread grows on its own.** Everyone starts at 1500, so the spread
  widens as players accumulate matches, pilot or not. A wider spread after is
  expected; a much faster widening is the observation.
- **Group age.** A group created during the "before" window has empty weeks
  that pull its averages down.
- **Recording habits.** Votes and highlights depend on who records the
  match and on which app; a change can be a habit, not engagement.

When several columns move the same way, across more than one group, and the
calendar doesn't explain it, that is worth noting, still as an observation.

## Feedback

The app stores no written feedback, and this pilot doesn't add any. Three
signals are already there:

1. **Opt-out**: `seasons_enabled = false` after the pilot started. Ask the
   group's admin why, if they want to say.
2. **Engagement**: `votes_per_match` and `highlights_per_match`.
3. **What people say.** Ask in the group's own chat what they think of
   seasons, Elo and awards. Write down group-level notes only ("two people
   find the Elo confusing", "they want weekly awards"), without names, and
   keep them out of this repository and the database.

## Reporting template

Copy into the pilot's Linear issue, one block per group, without the group's
name (use "Group A", "Group B"):

```text
Group A: pilot from <first day>, <N> weeks after vs <N> weeks before
- Matches per week: <before> → <after>
- Weekly active players: <before> → <after> (active players: <before> → <after>)
- Played in 2+ weeks: <before>% → <after>%
- Elo spread (sd): <before> → <after>
- Teammate pairs: <before> → <after> (new: <before> → <after>)
- Votes / highlights per match: <before> → <after>
- Opted out: yes / no
- Feedback (group-level): <notes>
- Other things that changed in this period: <holidays, injuries, new members>
Observations only: a few weeks of one small group can't show cause.
```
