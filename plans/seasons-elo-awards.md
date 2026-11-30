# Quarterly seasons, Elo and seasonal awards: rules and backtest (MAR-232)

Status: **proposal awaiting product-owner sign-off**, 30 November 2026.
Nothing is built yet. MAR-233 to MAR-240 stay blocked until the owner confirms
the items marked **Decide** below.

The full generated tables are in
[seasons-backtest-report.md](seasons-backtest-report.md). This document
records the v1 requirements, the rules proposed for the open questions, and
what the backtest showed.

## How to reproduce

The replay is read-only: it reads a JSON export and prints Markdown. It never
connects to a database.

```bash
pnpm --filter @padelaso/domain test          # rules, edge cases (tests/season-backtest.test.ts)
node packages/domain/scripts/season-backtest.ts <export.json> > report.md
```

- Logic: `packages/domain/src/season-backtest.ts` (not exported; MAR-234 and
  MAR-235 build the production engines).
- The export format and the read-only SQL that produces it are in the script
  header. The real export is not in the repository: player ids are replaced
  with aliases (`P01` = first to appear, then by id) and only dates, aliases
  and set scores are kept, ordered by date, recording time and id. Running
  the script twice on the same export gives byte-identical output.
- Data: the largest real group, 147 matches, 14 players, 7 April to
  25 November 2026 (Q2, Q3 and Q4 to date). That is 2.4 quarters, not the
  earlier 50-match sample. Synthetic scenarios (200 simulated quarters each)
  cover attendance, a strong occasional player, holidays and busy weeks.

## Confirmed v1 requirements (owner, 30 November 2026)

1. Quarterly seasons are on by default for every existing and new group, with
   a group-level opt-out.
2. Season points: **3 for a win, 2 for a draw, 1 for a loss**. Void or
   unfinished matches score nothing.
3. Accumulation: **uncapped** sum of points is the provisional baseline
   (backtest below; **Decide** final method).
4. Every quarter starts at zero season points. Elo persists across quarters.
5. Standings and Elo are backfilled from the full eligible history in
   chronological order. Original matches and existing statistics are never
   changed.
6. Elo starts at **1500**, **K=32** baseline (backtest below), team-average
   expectation, group-scoped. No inactivity penalty, no seasonal or soft reset.
7. Season tie-break: points, then wins, then game difference.
8. Seasonal achievements are granted retrospectively for past seasons from
   their actual results.
9. Disabling seasons preserves all history.
10. Corrections to past matches recalculate standings, awards and downstream
    Elo, closed seasons included, and leave an auditable correction record.
11. Event highlights and MVP votes never add ranking points.
12. Core competition is free.

## Proposed rules for the open questions

Each is a default the backtest code already applies. **Decide** marks the ones
the owner must confirm.

### Eligible matches, draws and formats

- **Eligible**: two teams of two, four distinct players, at least one set
  with a score. A player deletion (`delete_player_atomic`) removes the player
  from past matches, leaving a team of one; those matches drop out of seasons
  and Elo, and the deletion counts as a correction (it recalculates). One such
  match exists in production today.
- **Result**: more sets won wins. **Equal sets won is a draw** (a single tied
  set such as 8-8, or 1-1 in sets). Games never break a set tie. Group A has
  one draw in 147 matches.
- **Unfinished**: today nothing records whether a match is finished. Live
  scoring (score tokens, native scoring commands) edits the `matches` row in
  place, so a match in progress looks like a recorded one. The live-scoring
  tables do not tell us either: score tokens get a far-future expiry, and
  native scoring state exists for every match. **Requirement for MAR-233**:
  add an explicit completion marker (for example `finished_at`), set when a
  match is recorded or live scoring ends; only finished matches count.
  **Decide** for existing rows, which have no signal: treat every match with
  a played set as finished (recommended: the backtest does this, and the
  stats page already counts them), or ask groups to confirm.
- **Formats**: one match is one result whatever its length (one set,
  best of three, timed). 4 of 199 production matches have more than one set,
  so per-format weighting is not worth its complexity in v1.
- **Players**: every player in the group counts, with or without an account.
  There is no separate guest type. Low-attendance players appear in the
  table; award minimums (below) keep one-off visitors from winning awards.

### Calendar and chronology

- **Season** = calendar quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec) in the
  **group's timezone**. Groups have no timezone today: **Decide** add
  `groups.timezone`, default `Europe/Madrid` for existing groups (all current
  play is in Spain; matches cluster at 20:00–23:00 local), and the creator's
  device timezone for new groups. The test suite covers a match at 23:30 UTC
  on 30 September landing in Q4 in Madrid.
- The first season is the quarter of the group's first eligible match. No
  overlapping seasons. Changing a group's timezone recalculates like a
  correction.
- **Order**: match date, then recording time (`created_at`), then id. This is
  deterministic for matches with identical dates.
- **Weeks** (only used by the best-8 method): Monday to Sunday in the group's
  timezone. A week that spans two quarters is a separate round in each.

### Standings

- Rank by the method's score, then wins, then **total game difference**, as
  confirmed. **Decide**: whether to normalise it per match instead. Per
  match stops a long best-of-three outweighing a short set, but it can
  reverse the order of two players level on points and wins who played a
  different number of matches (covered by a test). With 4 multi-set matches
  in 199, total is the simpler choice. The report shows both columns.
- A remaining exact tie **shares the rank** (1, 1, 3). Two players tied for
  first are **co-champions**. No coin flips, no head-to-head (with rotating
  partners, head-to-head is rarely meaningful). This happened in the backtest:
  in Q4 P01 and P02 are level on 64 points and 18 wins, and game difference
  (+37 vs +34) separates them.

### Elo

- Doubles Elo: team rating = mean of the two players; expected
  `1 / (1 + 10^((opponents − team) / 400))`; each player moves by
  `K × (actual − expected)`. Win 1, draw 0.5, loss 0. The margin of victory is
  ignored, matching season points.
- **Provisional**: a player with fewer than 10 eligible matches shows a
  "provisional" badge. **Decide** whether those first 10 matches also use a
  higher K (below).
- Elo includes every eligible match, whatever the season method, and keeps
  running while seasons are disabled (it is not seasonal).

### Disable and re-enable

- Disabling hides season standings and awards in the group and stops new
  award grants. Nothing is deleted; Elo and match statistics are unchanged.
- Re-enabling shows seasons again as if never disabled: standings are
  derived from matches, and quarters that closed while disabled are closed
  and awarded retroactively, with the same "retroactive" label as the
  backfill. **Decide** (alternative: leave those quarters without awards).

### Season closure, corrections and audit

- A quarter **closes 7 days after it ends** (in the group's timezone), so
  matches recorded late still count. On closure, the champion, podium and
  awards are snapshotted (MAR-240).
- A correction (edit, deletion of a match or player, timezone change) to a
  closed quarter recalculates that quarter, every later quarter, and all Elo
  from the corrected match on. Each recalculation writes an audit record: the
  quarter, the triggering change and who made it, when, and the old and new
  champion and podium. Snapshots keep their version history; the group sees
  the current result with a "corrected on <date>" note.
- Backfilled seasons and awards are labelled "awarded retroactively on
  <date>".

### Seasonal awards (input for MAR-239)

Objective only, from season results and Elo. Proposed set and minimums
(**Decide** thresholds):

| Award | Rule | Minimum |
| --- | --- | --- |
| Champion | Rank 1 (co-champions on an exact tie) | 6 matches in the quarter |
| Podium | Rank 1–3 | 6 matches |
| Most matches | Most eligible matches | — |
| Best win rate | Highest win % | 15 matches (the mean method's threshold) |
| Biggest climb | Largest Elo gain over the quarter | 10 matches |
| Unbeaten week | Every match won in one week, at least 3 matches | 3 matches that week |

Ties share an award. A player below a minimum is listed but not awarded.

## Backtest results

### The three season methods

1. **Uncapped**: sum of 3/2/1 points.
2. **Best 8 weeks**: each week's round score is the mean points per match
   that week (1–3), so a five-match week counts the same as a one-match
   week. The season score is the sum of the best 8 rounds; missing weeks add
   nothing. Ties as above.
3. **Mean, at least 15 matches**: mean points per match; players under 15
   matches are listed unranked.

Group A champions and fairness signals (full standings per quarter are in the
report):

| Season | Matches | Champion 1 | Champion 2 | Champion 3 | Ranked under 3 | ρ(matches, score) 1 / 2 / 3 | ρ(rank 1, rank 2) |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: |
| 2026-Q2 | 58 | P02 (49 M, 34-15) | P02 | P05 (18 M, 13-5) | 7 of 12 | 0.94 / 0.93 / 0.07 | 0.98 |
| 2026-Q3 | 52 | P03 (52 M, 25-1-26) | P01 (38 M, 22-1-15) | P12 (16 M, 15-1) | 7 of 9 | 0.85 / 0.80 / −0.21 | 0.95 |
| 2026-Q4 so far | 37 | P01 | P01 | P01 | 5 of 11 | 0.93 / 0.96 / −0.05 | 0.99 |

How often a match lowered the player's own season score: uncapped **0%**,
best 8 weeks **≈25%**, mean **≈47%**.

Synthetic, 200 quarters each:

| Scenario | Titles to occasionals 1 / 2 / 3 | Titles to the strongest player 1 / 2 / 3 |
| --- | ---: | ---: |
| S1 equal skill; 6 regulars (90% of weeks), 6 occasionals (35%) | 0% / 0.5% / 31% | — |
| S2 as S1, one occasional player +200 Elo | 0% / 1% / 37% | 0% / 1% / 19.5% |
| S3 skills ±150, attendance 40–95%, 4 holiday weeks, 3 busy weeks | 3% / 6% / 33% | — |

What it means:

- **Uncapped rewards turning up.** Points track matches played (ρ 0.85–0.96).
  Playing never hurts, which suits a social group, and the table is easy to
  explain. The cost: in Q3 the champion (P03) had a losing record (25-1-26),
  won through 14 more matches than anyone else. An occasional player cannot
  win, however good (S2: 0%).
- **Best 8 weeks barely changes anything here.** Its rankings match uncapped
  almost exactly (ρ 0.95–0.99), because regulars attend more than 8 of 13
  weeks and occasionals far fewer. It changed one champion (Q3, to P01 with a
  winning record), but a quarter of matches lower the player's score, and
  "best 8 weekly averages" is hard to explain in one line.
- **Mean (≥15) rewards skill, not attendance** (ρ ≈ 0), but it is noisy and
  discourages play: half of all matches lowered the player's own score, so a
  qualified leader gains by sitting out. Only 5–7 players qualify each
  quarter. With equal skill, occasionals still took 31% of titles (S1),
  which is luck from small samples.

**Recommendation**: keep **uncapped 3/2/1** as the season table: it is the
friendliest and the simplest, and never punishes playing. Let **Elo** carry the
skill signal next to it, so a strong occasional player still has a visible
rank. The Q3 case (champion with a losing record) is the trade-off the owner
must accept, or answer with a future variant in MAR-247. **Decide**.

### Elo calibration

Each match is predicted from ratings before it (prequential), over the full
history:

| Variant | Brier | Log loss | Favourite won | Brier, all four ≥10 matches (n=79) | Mean swing per match |
| --- | ---: | ---: | ---: | ---: | ---: |
| K=16 | 0.207 | 0.607 | 72.0% | 0.185 | ±7.1 |
| K=24 | 0.197 | 0.584 | 72.0% | 0.171 | ±10.3 |
| **K=32 (baseline)** | **0.189** | **0.566** | **72.7%** | **0.161** | **±13.2** |
| K=48 | 0.179 | 0.538 | 74.1% | 0.148 | ±18.8 |
| K=64 | 0.172 | 0.519 | 73.4% | 0.140 | ±23.9 |
| K=32, K=48 for first 10 matches | 0.182 | 0.547 | 73.4% | 0.155 | ±14.2 |
| K=32, K=64 for first 10 matches | 0.176 | 0.532 | 75.5% | 0.149 | ±15.2 |

A coin flip scores Brier 0.25 and log loss 0.693. Lower is better.

- Every K beats a coin flip clearly. Final Elo agrees with win rate
  (ρ 0.83). Ratings span 1240–1793 after 147 matches at K=32.
- Calibration keeps improving as K rises: this group has a wide skill spread
  and few matches per player, so ratings need to move fast early. A higher K
  everywhere, though, makes every result swing ratings by ±19–24, which feels
  random to regular players.
- **Recommendation**: keep **K=32**, and use **K=64 for each player's first
  10 matches** (the provisional period). It captures most of the K=64 gain
  (Brier 0.176 vs 0.172) while established players keep the ±13 swing. Side
  effect: a match with a provisional player is not exactly zero-sum, so the
  group average drifts a little from 1500; acceptable for a friendly ranking.
  **Decide** (fallback: flat K=32, as confirmed).
- One group is a small sample. Repeat the K sweep when another group passes
  100 matches, before changing K for everyone.

### Repeated opponents, holidays and uneven weeks

- Group A rotates partners within a small core (5 players make 75% of appearances, and 80%
  of matches have at least three of them), so the same players meet
  repeatedly. Team-average Elo
  handles this: beating the same weaker team again earns less each time.
- S3 combines 4 holiday weeks and 3 busy weeks, so it does not separate
  their effects. With both, uncapped and best-8 still favour whoever attends
  most (ρ 0.93 and 0.86), and occasionals took 3% and 6% of titles.
- Busy weeks add matches, so they add uncapped points for those who attend
  them. Best-8's weekly mean is designed to neutralise that. On real data
  rankings barely moved (ρ 0.95–0.99), though it did change the Q3 champion.

## Decisions the owner must confirm

1. Season ranking method: uncapped 3/2/1 (recommended), best 8 weeks, or mean
   with at least 15 matches.
2. Elo: flat K=32, or K=32 with K=64 for each player's first 10 matches
   (recommended).
3. `groups.timezone`, default `Europe/Madrid` for existing groups.
4. Explicit match completion marker before seasons count live-scored matches
   (MAR-233).
5. Re-enabling seasons: close and award quarters retroactively (recommended),
   or leave them without awards.
6. Closure grace period of 7 days after a quarter ends.
7. Award list and minimums in the table above.
8. Game-difference tie-break: total (as confirmed) or per match.
9. Existing matches without a completion signal: count all as finished.
10. UX wording: "Season", "Champion", "co-champions", "provisional",
   "awarded retroactively", "corrected on <date>" (MAR-236 owns the final copy).
