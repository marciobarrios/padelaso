// Season backtest for MAR-232. Read-only: it reads a JSON export and prints a
// Markdown report; it never talks to a database.
//
//   node packages/domain/scripts/season-backtest.ts [export.json ...] > report.md
//
// Export format (player ids may be anonymised aliases):
//   { "label": "Group A", "timezone": "Europe/Madrid",
//     "matches": [["2026-04-07T21:15:39Z", "P04,P02", "P01,P03", "7-5 6-4"], ...] }
// An optional fifth element `false` marks a match known to be unfinished or
// void. Rows must be in recording order for equal dates; the row index breaks
// ties after the date. The synthetic scenarios always run.
//
// Read-only export query (one group; aliases P01.. by first appearance, then
// player id; ordered by date, created_at, id). Today no column records whether
// a match is finished, so every row is exported as finished:
//
//   with m as (select * from matches where group_id = :group_id),
//   ids as (select pid, min(date) d from (select unnest(team1 || team2) pid, date from m) s group by pid),
//   alias as (select pid, n, 'P' || lpad(n::text, greatest(2, length(n::text)), '0') a
//     from (select pid, row_number() over (order by d, pid) n from ids) r)
//   select json_agg(json_build_array(
//     to_char(m.date at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
//     (select string_agg(a.a, ',' order by o) from unnest(m.team1) with ordinality t(pid, o) join alias a using (pid)),
//     (select string_agg(a.a, ',' order by o) from unnest(m.team2) with ordinality t(pid, o) join alias a using (pid)),
//     (select string_agg((s ->> 'team1Score') || '-' || (s ->> 'team2Score'), ' ' order by o)
//        from jsonb_array_elements(m.sets) with ordinality j(s, o))
//   ) order by m.date, m.created_at, m.id) from m;

import { readFileSync } from "node:fs";

import {
  BEST_WEEKS,
  calibration,
  ELO_K,
  ELO_START,
  expectedScore,
  groupBySeason,
  MEAN_MIN_MATCHES,
  matchResult,
  parseScore,
  replayElo,
  round,
  seasonStandings,
  sortChronologically,
  spearman,
  type EloOptions,
  type RankingMethod,
  type ReplayMatch,
  type StandingRow,
} from "../src/season-backtest.ts";

const METHODS: RankingMethod[] = ["uncapped", "bestWeeks", "mean"];
const METHOD_LABEL: Record<RankingMethod, string> = {
  uncapped: "1 · Uncapped points",
  bestWeeks: `2 · Best ${BEST_WEEKS} weeks`,
  mean: `3 · Mean (≥${MEAN_MIN_MATCHES})`,
};

interface Dataset {
  label: string;
  timezone: string;
  matches: ReplayMatch[];
}

function parseExport(path: string): Dataset {
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    label: string;
    timezone: string;
    matches: [string, string, string, string | null, boolean?][];
  };
  return {
    label: raw.label,
    timezone: raw.timezone,
    matches: raw.matches.map(([date, t1, t2, score, finished], index) => ({
      id: `r${String(index).padStart(5, "0")}`,
      date,
      team1: t1.split(",") as [string, string],
      team2: t2.split(",") as [string, string],
      // The export query yields null for a match with no sets; it is void.
      sets: score ? parseScore(score) : [],
      finished,
    })),
  };
}

// ---------- Synthetic scenarios ----------

/** Mulberry32: small, seeded, reproducible. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimPlayer {
  id: string;
  /** Elo-scale strength. */
  skill: number;
  /** Chance of attending a given week. */
  attendance: number;
  regular: boolean;
}

interface Scenario {
  name: string;
  description: string;
  players: SimPlayer[];
  /** Weeks with no session at all (holidays), 0-based. */
  skipWeeks?: number[];
  /** Sessions per week: 1 normally, 2 in "busy" weeks. */
  busyWeeks?: number[];
}

const equalSkill = (count: number, attendance: number, prefix: string, regular: boolean): SimPlayer[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i + 1}`, skill: 1500, attendance, regular }));

const SCENARIOS: Scenario[] = [
  {
    name: "S1 Equal skill, unequal attendance",
    description: "6 regulars (90% of weeks) and 6 occasionals (35%), all equally good.",
    players: [...equalSkill(6, 0.9, "R", true), ...equalSkill(6, 0.35, "O", false)],
  },
  {
    name: "S2 Strong occasional player",
    description: "As S1, but one occasional player is clearly the best (+200 Elo).",
    players: [
      ...equalSkill(6, 0.9, "R", true),
      { id: "O1", skill: 1700, attendance: 0.35, regular: false },
      ...equalSkill(5, 0.35, "O", false).map((p, i) => ({ ...p, id: `O${i + 2}` })),
    ],
  },
  {
    name: "S3 Holidays and busy weeks",
    description: "Skills spread ±150, attendance 40–95%, 4 holiday weeks and 3 double-session weeks.",
    players: Array.from({ length: 12 }, (_, i) => ({
      id: `P${i + 1}`,
      skill: 1350 + (i % 6) * 60,
      attendance: 0.4 + (i % 4) * 0.18,
      regular: 0.4 + (i % 4) * 0.18 >= 0.75,
    })),
    skipWeeks: [6, 7, 8, 9],
    busyWeeks: [1, 3, 11],
  },
];

const WEEKS_PER_SEASON = 13;

/** One simulated quarter: weekly sessions of rotating four-player courts. */
function simulateSeason(scenario: Scenario, random: () => number, seasonIndex: number): ReplayMatch[] {
  const matches: ReplayMatch[] = [];
  const start = Date.UTC(2026, 0, 5) + seasonIndex * WEEKS_PER_SEASON * 7 * 86_400_000;
  let seq = 0;
  for (let week = 0; week < WEEKS_PER_SEASON; week++) {
    if (scenario.skipWeeks?.includes(week)) continue;
    const sessions = scenario.busyWeeks?.includes(week) ? 2 : 1;
    for (let session = 0; session < sessions; session++) {
      const present = scenario.players.filter((p) => random() < p.attendance);
      // Shuffle, then fill courts of four; leftovers sit out.
      for (let i = present.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [present[i], present[j]] = [present[j], present[i]];
      }
      for (let court = 0; court + 4 <= present.length; court += 4) {
        const [a, b, c, d] = present.slice(court, court + 4);
        // The classic three-match rotation: every pair partners once.
        for (const [t1, t2] of [
          [[a, b], [c, d]],
          [[a, c], [b, d]],
          [[a, d], [b, c]],
        ] as [SimPlayer[], SimPlayer[]][]) {
          const p1 = expectedScore((t1[0].skill + t1[1].skill) / 2, (t2[0].skill + t2[1].skill) / 2);
          const roll = random();
          const draw = roll < 0.02;
          const team1Wins = random() < p1;
          const loserGames = Math.floor(random() * 5);
          const sets = draw
            ? [{ team1Score: 5, team2Score: 5 }]
            : team1Wins
              ? [{ team1Score: 6, team2Score: loserGames }]
              : [{ team1Score: loserGames, team2Score: 6 }];
          const date = new Date(start + (week * 7 + session * 2 + 1) * 86_400_000 + 19 * 3_600_000 + seq * 600_000);
          matches.push({
            id: `s${seasonIndex}-${String(seq++).padStart(4, "0")}`,
            date: date.toISOString(),
            team1: [t1[0].id, t1[1].id],
            team2: [t2[0].id, t2[1].id],
            sets,
          });
        }
      }
    }
  }
  return matches;
}

// ---------- Report helpers ----------

const fmt = (value: number, digits = 1) => (Number.isInteger(value) ? String(value) : value.toFixed(digits));
const table = (header: string[], rows: (string | number)[][]) =>
  [
    `| ${header.join(" | ")} |`,
    `| ${header.map((h, i) => (i === 0 ? "---" : "---:")).join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * How often a player's own score went down after they played a match: the
 * "punished for turning up" rate. Uncapped is always 0.
 */
function scoreDropRate(matches: ReplayMatch[], method: RankingMethod, timeZone: string): number {
  let drops = 0;
  let chances = 0;
  const previous = new Map<string, number>();
  for (let i = 0; i < matches.length; i++) {
    const rows = seasonStandings(matches.slice(0, i + 1), method, timeZone, { meanMinMatches: 0 });
    for (const id of [...matches[i].team1, ...matches[i].team2]) {
      const now = rows.find((r) => r.playerId === id)!.score;
      const before = previous.get(id);
      if (before !== undefined) {
        chances++;
        if (now < before - 1e-9) drops++;
      }
      previous.set(id, now);
    }
  }
  return chances ? drops / chances : 0;
}

function champions(rows: StandingRow[]): string[] {
  return rows.filter((r) => r.rank === 1).map((r) => r.playerId);
}

// ---------- Real-history report ----------

function reportDataset(dataset: Dataset): string {
  const out: string[] = [];
  const { timezone } = dataset;
  // Everything below uses only eligible matches, in replay order.
  const matches = sortChronologically(dataset.matches.filter((match) => matchResult(match)));
  const excluded = dataset.matches.length - matches.length;
  const draws = matches.filter((match) => matchResult(match) === "draw").length;
  const players = new Set(matches.flatMap((match) => [...match.team1, ...match.team2]));
  const multiSet = matches.filter((match) => match.sets.length > 1).length;
  out.push(`## ${dataset.label}`, "");
  if (matches.length === 0) {
    out.push(`No eligible matches (${excluded} excluded).`, "");
    return out.join("\n");
  }
  out.push(
    `${matches.length} eligible matches (${excluded} excluded, ${draws} draw, ${multiSet} with more than one set), ${players.size} players, ` +
      `timezone ${timezone}, ${matches[0].date.slice(0, 10)} to ${matches.at(-1)!.date.slice(0, 10)}.`,
    "",
  );

  const elo = replayElo(matches);
  const seasons = groupBySeason(matches, timezone);
  // Elo at the end of each season, replaying the full history up to it.
  const seasonEnd = new Map<string, Map<string, number>>();
  let soFar: ReplayMatch[] = [];
  for (const [key, list] of seasons) {
    soFar = [...soFar, ...list];
    seasonEnd.set(key, replayElo(soFar).ratings);
  }

  const lastSeason = [...seasons.keys()].at(-1);
  const summary: (string | number)[][] = [];
  for (const [key, list] of seasons) {
    const tables = Object.fromEntries(
      METHODS.map((method) => [method, seasonStandings(list, method, timezone)]),
    ) as Record<RankingMethod, StandingRow[]>;
    const base = tables.uncapped;
    const days = new Set(list.map((match) => match.date.slice(0, 10))).size;
    out.push(`### ${key}${key === lastSeason ? " (latest; may be in progress)" : ""}`, "");
    out.push(`${list.length} matches on ${days} days, ${base.length} players.`, "");
    const ratings = seasonEnd.get(key)!;
    const rows = base.map((row) => {
      const best = tables.bestWeeks.find((r) => r.playerId === row.playerId)!;
      const mean = tables.mean.find((r) => r.playerId === row.playerId)!;
      return [
        row.playerId,
        row.matches,
        row.weeks,
        `${row.wins}-${row.draws}-${row.losses}`,
        `${row.points} (#${row.rank})`,
        `${fmt(best.score, 2)} (#${best.rank})`,
        mean.qualified ? `${fmt(mean.score, 2)} (#${mean.rank})` : `${fmt(mean.score, 2)} (–)`,
        fmt(row.gameDifferencePerMatch, 2),
        Math.round(ratings.get(row.playerId)!),
      ];
    });
    out.push(
      table(
        ["Player", "M", "Wks", "W-D-L", METHOD_LABEL.uncapped, METHOD_LABEL.bestWeeks, METHOD_LABEL.mean, "GD/M", "Elo end"],
        rows,
      ),
      "",
    );

    const regularCut = median(base.map((r) => r.matches));
    const matchesById = new Map(base.map((r) => [r.playerId, r.matches]));
    const top3Regular = (rows: StandingRow[]) => {
      const top = rows.filter((r) => r.rank !== null && r.rank <= 3);
      return top.length ? `${top.filter((r) => matchesById.get(r.playerId)! >= regularCut).length}/${top.length}` : "–";
    };
    const activity = (method: RankingMethod) => {
      const rowsFor = tables[method].filter((r) => r.qualified);
      return spearman(
        rowsFor.map((r) => r.matches),
        rowsFor.map((r) => r.score),
      );
    };
    const qualifiedMean = tables.mean.filter((r) => r.qualified).length;
    summary.push([
      key,
      list.length,
      champions(tables.uncapped).join(", "),
      champions(tables.bestWeeks).join(", "),
      champions(tables.mean).join(", ") || `none (0 with ≥${MEAN_MIN_MATCHES})`,
      `${qualifiedMean}/${base.length}`,
      `${activity("uncapped")} / ${activity("bestWeeks")} / ${qualifiedMean > 2 ? activity("mean") : "–"}`,
      `${top3Regular(tables.uncapped)} / ${top3Regular(tables.bestWeeks)} / ${top3Regular(tables.mean)}`,
      spearman(
        base.map((r) => r.rank!),
        base.map((r) => tables.bestWeeks.find((b) => b.playerId === r.playerId)!.rank!),
      ),
    ]);
  }

  out.push("### Season comparison", "");
  out.push(
    table(
      [
        "Season",
        "M",
        "Champion 1",
        "Champion 2",
        "Champion 3",
        "Qualify for 3",
        "ρ(matches, score) 1/2/3",
        "Regulars in top 3 1/2/3",
        "ρ(rank 1, rank 2)",
      ],
      summary,
    ),
    "",
  );
  out.push(
    "ρ is Spearman's rank correlation: ρ(matches, score) near 1 means the ranking mostly rewards attendance. " +
      "Regulars are players at or above the season's median match count.",
    "",
  );

  out.push("### Does playing ever lower your own score?", "");
  out.push(
    table(
      ["Season", ...METHODS.map((m) => METHOD_LABEL[m])],
      [...seasons].map(([key, list]) => [
        key,
        ...METHODS.map((method) => `${round(scoreDropRate(list, method, timezone) * 100, 1)}%`),
      ]),
    ),
    "",
  );
  out.push("Share of a player's matches (after their first) that lowered their own season score.", "");

  out.push("### Elo calibration (K sweep, full history)", "");
  const variants: [string, EloOptions][] = [
    ["K=16", { k: 16 }],
    ["K=24", { k: 24 }],
    ["K=32 (baseline)", { k: 32 }],
    ["K=40", { k: 40 }],
    ["K=48", { k: 48 }],
    ["K=64", { k: 64 }],
    ["K=32, K=48 for first 10", { k: 32, provisionalMatches: 10, provisionalK: 48 }],
    ["K=32, K=64 for first 10", { k: 32, provisionalMatches: 10, provisionalK: 64 }],
  ];
  out.push(
    table(
      ["Variant", "Brier (all)", "Log loss (all)", "Favourite won", "Brier (all 4 ≥10 played)", "n (≥10)", "Elo spread", "Mean swing per match"],
      variants.map(([label, options]) => {
        const replay = replayElo(matches, options);
        const all = calibration(replay.predictions);
        const warm = calibration(replay.predictions.filter((p) => p.minExperience >= 10));
        const values = [...replay.ratings.values()];
        // Average rating change of one player in one match (how jumpy it feels).
        const steps = [...replay.history.values()].flatMap((h) => h.map((r, i) => Math.abs(r - (i ? h[i - 1] : ELO_START))));
        const swing = steps.reduce((a, b) => a + b, 0) / steps.length;
        return [
          label,
          all.brier,
          all.logLoss,
          `${round(all.accuracy * 100, 1)}%`,
          warm.brier,
          warm.n,
          `${Math.round(Math.min(...values))}–${Math.round(Math.max(...values))}`,
          `±${swing.toFixed(1)}`,
        ];
      }),
    ),
    "",
  );
  out.push("A coin flip scores Brier 0.25 and log loss 0.693. Lower is better.", "");

  out.push("### Elo trajectories (K=32)", "");
  const ids = [...elo.ratings.keys()].sort((a, b) => elo.ratings.get(b)! - elo.ratings.get(a)!);
  const winRate = (id: string) => {
    const played = matches.filter((match) => [...match.team1, ...match.team2].includes(id));
    const wins = played.filter((match) => {
      const outcome = matchResult(match);
      return outcome === (match.team1.includes(id) ? "team1" : "team2");
    }).length;
    return played.length ? wins / played.length : 0;
  };
  out.push(
    table(
      ["Player", "Matches", "Win %", ...[...seasons.keys()].map((k) => `End ${k}`), "Low", "High", "Provisional (<10)"],
      ids.map((id) => {
        const history = elo.history.get(id)!;
        return [
          id,
          elo.matchesPlayed.get(id)!,
          `${Math.round(winRate(id) * 100)}%`,
          ...[...seasons.keys()].map((k) => {
            const r = seasonEnd.get(k)!.get(id);
            return r === undefined ? "–" : Math.round(r);
          }),
          Math.round(Math.min(ELO_START, ...history)),
          Math.round(Math.max(ELO_START, ...history)),
          elo.matchesPlayed.get(id)! < 10 ? "yes" : "",
        ];
      }),
    ),
    "",
  );
  out.push(
    `ρ(final Elo, win %) = ${spearman(
      ids.map((id) => elo.ratings.get(id)!),
      ids.map(winRate),
    )}.`,
    "",
  );
  return out.join("\n");
}

// ---------- Synthetic report ----------

function reportScenarios(): string {
  const out: string[] = ["## Synthetic scenarios", ""];
  const SEASONS = 200;
  out.push(
    `Each scenario simulates ${SEASONS} independent 13-week quarters with seeded randomness ` +
      "(courts of four, three-match partner rotation, 2% draws, win chance from the Elo formula).",
    "",
  );
  for (const [index, scenario] of SCENARIOS.entries()) {
    const random = rng(20261130 + index);
    const titles: Record<RankingMethod, { occasional: number; strongest: number; none: number }> = {
      uncapped: { occasional: 0, strongest: 0, none: 0 },
      bestWeeks: { occasional: 0, strongest: 0, none: 0 },
      mean: { occasional: 0, strongest: 0, none: 0 },
    };
    const rho: Record<RankingMethod, number[]> = { uncapped: [], bestWeeks: [], mean: [] };
    const skillRho: Record<RankingMethod, number[]> = { uncapped: [], bestWeeks: [], mean: [] };
    const strongest = [...scenario.players].sort((a, b) => b.skill - a.skill)[0];
    const hasStrongest = scenario.players.filter((p) => p.skill === strongest.skill).length === 1;
    let matchCount = 0;
    for (let s = 0; s < SEASONS; s++) {
      const matches = simulateSeason(scenario, random, s);
      matchCount += matches.length;
      for (const method of METHODS) {
        const rows = seasonStandings(matches, method, "UTC");
        const winners = rows.filter((r) => r.rank === 1);
        if (!winners.length) titles[method].none++;
        for (const w of winners) {
          const share = 1 / winners.length;
          if (!scenario.players.find((p) => p.id === w.playerId)!.regular) titles[method].occasional += share;
          if (hasStrongest && w.playerId === strongest.id) titles[method].strongest += share;
        }
        const qualified = rows.filter((r) => r.qualified);
        if (qualified.length > 2) {
          rho[method].push(spearman(qualified.map((r) => r.matches), qualified.map((r) => r.score)));
          skillRho[method].push(
            spearman(
              qualified.map((r) => scenario.players.find((p) => p.id === r.playerId)!.skill),
              qualified.map((r) => r.score),
            ),
          );
        }
      }
    }
    const avg = (values: number[]) => (values.length ? round(values.reduce((a, b) => a + b, 0) / values.length, 2) : "–");
    out.push(`### ${scenario.name}`, "", `${scenario.description} ~${Math.round(matchCount / SEASONS)} matches per quarter.`, "");
    out.push(
      table(
        ["Method", "Titles to occasionals", hasStrongest ? "Titles to strongest" : "", "No champion", "ρ(matches, score)", "ρ(skill, score)"].filter(Boolean),
        METHODS.map((method) => {
          const t = titles[method];
          const pct = (x: number) => `${round((x / SEASONS) * 100, 1)}%`;
          return [
            METHOD_LABEL[method],
            pct(t.occasional),
            ...(hasStrongest ? [pct(t.strongest)] : []),
            pct(t.none),
            avg(rho[method]),
            skillRho[method].some((v) => v !== 0) ? avg(skillRho[method]) : "– (equal skill)",
          ];
        }),
      ),
      "",
    );
  }
  return out.join("\n");
}

const datasets = process.argv.slice(2).map(parseExport);
const sections = [
  "# Season backtest report",
  "",
  `Generated by \`packages/domain/scripts/season-backtest.ts\`. Methods: ${METHODS.map((m) => METHOD_LABEL[m]).join("; ")}. ` +
    `Points 3/2/1, Elo start 1500, K=${ELO_K} unless stated.`,
  "",
  ...datasets.map(reportDataset),
  reportScenarios(),
];
process.stdout.write(`${sections.join("\n")}\n`);
