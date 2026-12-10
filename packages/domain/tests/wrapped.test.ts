import { describe, expect, it } from "vitest";

import { computeGroupElo } from "../src/elo";
import { highestElo, shownElo } from "../src/elo-display";
import { calculatePlayerStats, getPartnerStats, getPlayerVersusStats } from "../src/stats";
import type { Match, MatchEvent, MatchEventType } from "../src/types";
import {
  computeGroupWrapped,
  computePlayerWrapped,
  fromWrappedSnapshot,
  takeWrappedSnapshot,
  type GroupWrapped,
  type GroupWrappedData,
  type PlayerWrapped,
  type PlayerWrappedData,
  type WrappedInput,
} from "../src/wrapped";

const GROUP = "g";
const TZ = "Europe/Madrid";
const PLAYERS = ["ana", "bea", "carla", "dani", "eva", "fer"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) }));
let seq = 0;

/** A set on 2026-01-01 + `day` at 18:00 UTC; "ana,bea" vs "carla,dani"; score "6-2". */
function s(day: number, team1: string, team2: string, score = "6-2", extra: Partial<Match> = {}): Match {
  seq++;
  const date = new Date(Date.UTC(2026, 0, 1 + day, 18)).toISOString();
  const [team1Score, team2Score] = score.split("-").map(Number);
  return {
    id: `m${String(seq).padStart(4, "0")}`,
    groupId: GROUP,
    date,
    createdAt: date,
    team1: team1.split(","),
    team2: team2.split(","),
    sets: [{ team1Score, team2Score }],
    ...extra,
  };
}

const at = (iso: string, team1: string, team2: string, score = "6-2") => s(0, team1, team2, score, { date: iso, createdAt: iso });

function ev(match: Match, playerId: string, type: MatchEventType, createdAt: string | Date = match.createdAt): MatchEvent {
  seq++;
  return { id: `e${seq}`, matchId: match.id, playerId, type, createdAt };
}

const input = (matches: Match[], extra: Partial<WrappedInput> = {}): WrappedInput => ({
  year: 2026,
  timeZone: TZ,
  matches,
  events: [],
  votes: [],
  players: PLAYERS,
  now: new Date("2026-12-15T12:00:00Z"),
  ...extra,
});

function slide<K extends keyof PlayerWrappedData>(wrapped: PlayerWrapped, id: K): PlayerWrappedData[K] | null;
function slide<K extends keyof GroupWrappedData>(wrapped: GroupWrapped, id: K): GroupWrappedData[K] | null;
function slide(wrapped: PlayerWrapped | GroupWrapped, id: string) {
  return (wrapped.slides as { id: string; data: unknown }[]).find((entry) => entry.id === id)!.data;
}

const shown = (wrapped: PlayerWrapped | GroupWrapped) => wrapped.slides.filter((entry) => entry.shown).map((entry) => entry.id);

/** a,b beat c,d ×3; a,c lose to d,e ×4: Ana dominates Carla 3-0, Eva is her nemesis 0-4, Dani her most played rival (3-4). */
function rivalsFixture() {
  return [
    ...[0, 1, 2].map((d) => s(d, "ana,bea", "carla,dani")),
    ...[3, 4, 5, 6].map((d) => s(d, "ana,carla", "dani,eva", "2-6")),
  ];
}

describe("the year", () => {
  it("is the calendar year in the group's timezone", () => {
    const matches = [
      at("2025-12-31T23:30:00Z", "ana,bea", "carla,dani"), // 00:30 on 1 January 2026 in Madrid
      at("2026-12-31T22:30:00Z", "ana,bea", "carla,dani"), // 23:30 on 31 December 2026
      at("2026-12-31T23:30:00Z", "ana,bea", "carla,dani"), // already 2027
      at("2026-06-01T10:00:00Z", "ana,bea", "carla,dani"),
    ];
    const group = computeGroupWrapped(input(matches));
    expect(slide(group, "totals")).toEqual({ sets: 3, players: 4, moments: 0 });
    // 1 January and 31 December 2026 are Thursdays.
    expect(slide(group, "calendar")?.weekday).toEqual({ weekday: 4, sets: 2 });
  });

  it("leaves out unfinished, void and incomplete sets, as seasons do", () => {
    const matches = [
      s(0, "ana,bea", "carla,dani"),
      s(1, "ana,bea", "carla,dani", "0-0"),
      s(2, "ana,bea", "carla,dani", "6-2", { finishedAt: null }),
      s(3, "ana", "carla,dani"),
    ];
    expect(slide(computeGroupWrapped(input(matches)), "totals")?.sets).toBe(1);
  });

  it("shows nothing for a year without sets", () => {
    const empty = input([s(-10, "ana,bea", "carla,dani")]);
    const group = computeGroupWrapped(empty);
    const player = computePlayerWrapped({ ...empty, playerId: "ana" });
    for (const wrapped of [group, player]) {
      expect(wrapped.available).toBe(false);
      expect(wrapped.slides.every((entry) => !entry.shown && entry.data === null)).toBe(true);
    }
  });
});

describe("minimums", () => {
  it("needs 5 sets for a player and 10 for the group", () => {
    const four = [0, 1, 2, 3].map((d) => s(d, "ana,bea", "carla,dani"));
    expect(computePlayerWrapped({ ...input(four), playerId: "ana" }).available).toBe(false);
    expect(shown(computePlayerWrapped({ ...input(four), playerId: "ana" }))).toEqual([]);

    const five = [...four, s(4, "ana,bea", "carla,dani")];
    expect(computePlayerWrapped({ ...input(five), playerId: "ana" }).available).toBe(true);

    const nine = [...five, ...[5, 6, 7, 8].map((d) => s(d, "ana,eva", "carla,fer"))];
    expect(computeGroupWrapped(input(nine)).available).toBe(false);
    expect(computeGroupWrapped(input([...nine, s(9, "ana,bea", "carla,dani")])).available).toBe(true);
  });

  it("skips a slide without enough data instead of filling it", () => {
    // One set with each partner and at most 2 against each rival: no partner of the year, no named rivals.
    const matches = [
      s(0, "ana,bea", "carla,dani"),
      s(1, "ana,carla", "eva,fer"),
      s(2, "ana,dani", "bea,eva"),
      s(3, "ana,eva", "bea,fer"),
      s(4, "ana,fer", "carla,dani"),
    ];
    const player = computePlayerWrapped({ ...input(matches), playerId: "ana" });
    expect(player.available).toBe(true);
    expect(slide(player, "partner")).toBeNull();
    expect(slide(player, "rivals")).toBeNull();
    expect(shown(player)).toEqual(["cover", "sets", "calendar", "elo", "hours"]);
  });
});

describe("hours on court", () => {
  it("counts each day with a set once, at 1.5 hours a day", () => {
    const sameDay = (hour: number, team1: string, team2: string) =>
      at(new Date(Date.UTC(2026, 2, 3, hour)).toISOString(), team1, team2);
    const matches = [
      sameDay(17, "ana,bea", "carla,dani"),
      sameDay(18, "ana,carla", "bea,dani"),
      sameDay(19, "ana,dani", "bea,carla"),
      s(80, "ana,bea", "carla,dani"),
      s(90, "eva,bea", "carla,dani"),
    ];
    expect(slide(computePlayerWrapped({ ...input(matches), playerId: "ana" }), "hours")).toMatchObject({ days: 2, minutes: 180, hours: 3 });
    expect(slide(computeGroupWrapped(input(matches)), "hours")).toMatchObject({ days: 3, minutes: 270, hours: 4.5 });
  });
});

describe("player Wrapped", () => {
  it("uses the same numbers as the stats screens for the year", () => {
    const old = s(-30, "ana,bea", "carla,dani");
    const matches = [old, ...rivalsFixture(), s(7, "ana,bea", "eva,fer", "4-4"), s(8, "ana,bea", "eva,fer", "2-6")];
    const year = matches.filter((match) => match !== old);
    const player = computePlayerWrapped({ ...input(matches), playerId: "ana" });

    const stats = calculatePlayerStats("ana", year);
    expect(slide(player, "sets")).toEqual({ played: 9, wins: stats.wins, losses: stats.losses, draws: 1, winRate: stats.winRate });

    const partner = getPartnerStats("ana", year).find((p) => p.partnerId === "bea")!;
    expect(slide(player, "partner")).toEqual({ playerId: "bea", sets: partner.matches, wins: partner.wins, winRate: partner.winRate });
  });

  it("puts who you dominate, your nemesis and your most played rival in one slide, as getPlayerVersusStats counts them", () => {
    const matches = rivalsFixture();
    const rivals = slide(computePlayerWrapped({ ...input(matches), playerId: "ana" }), "rivals");
    const versus = (rival: string) => getPlayerVersusStats("ana", rival, matches);
    expect(rivals).toEqual({
      dominated: { playerId: "carla", sets: versus("carla").matches, wins: versus("carla").player1Wins, losses: versus("carla").player2Wins },
      nemesis: { playerId: "eva", sets: 4, wins: 0, losses: 4 },
      mostPlayed: { playerId: "dani", sets: 7, wins: 3, losses: 4 },
    });
  });

  it("never names a deleted player as a rival or partner", () => {
    const players = PLAYERS.filter((p) => p.id !== "eva");
    const rivals = slide(computePlayerWrapped({ ...input(rivalsFixture(), { players }), playerId: "ana" }), "rivals");
    expect(rivals?.nemesis?.playerId).toBe("dani");
    expect(JSON.stringify(rivals)).not.toContain('"eva"');
  });

  it("finds the year's Elo peak, low point and comeback", () => {
    const matches = [
      ...[0, 1, 2, 3, 4].map((d) => s(d, "ana,bea", "carla,dani", "2-6")),
      ...[5, 6, 7, 8, 9, 10].map((d) => s(d, "ana,bea", "carla,dani")),
    ];
    const history = computeGroupElo(GROUP, matches).events.filter((e) => e.playerId === "ana");
    const elo = slide(computePlayerWrapped({ ...input(matches), playerId: "ana" }), "elo")!;
    expect(elo.peak).toBe(shownElo(highestElo(history)!));
    expect(elo.low).toBe(shownElo(history[4].ratingAfter));
    expect(elo.comeback).toEqual({ from: elo.low, to: elo.end, gain: elo.end - elo.low, sets: 6 });

    const short = matches.slice(0, 9); // only 4 sets after the low point
    expect(slide(computePlayerWrapped({ ...input(short), playerId: "ana" }), "elo")?.comeback).toBeNull();
  });

  it("picks the signature move, the one-set record and an archetype that doesn't mock mistakes", () => {
    const matches = [0, 1, 2, 3, 4].map((d) => s(d, "ana,bea", "carla,dani"));
    const events = [
      ev(matches[0], "ana", "ace"),
      ev(matches[0], "ana", "dejada_imposible"),
      ev(matches[1], "ana", "ace"),
      ev(matches[1], "ana", "ace"),
      ev(matches[2], "ana", "doble_falta"),
      ev(matches[2], "ana", "doble_falta"),
      ev(matches[3], "ana", "doble_falta"),
      ev(matches[3], "ana", "doble_falta"),
      ev(matches[4], "bea", "ace"),
    ];
    const player = computePlayerWrapped({ ...input(matches, { events }), playerId: "ana" });
    expect(slide(player, "signature")).toEqual({ type: "doble_falta", count: 4 });
    expect(slide(player, "moments")).toEqual({
      top: [
        { type: "doble_falta", count: 4 },
        { type: "ace", count: 3 },
        { type: "dejada_imposible", count: 1 },
      ],
      record: { type: "doble_falta", count: 2, matchId: matches[3].id },
    });
    // «Faltón» (two double faults) leads on count but mocks mistakes. «Sniper» and «Francotirador» tie at 1: catalog order.
    expect(slide(player, "archetype")).toMatchObject({ awardId: "sniper", count: 1 });
    const withMistakes = computePlayerWrapped({ ...input(matches, { events, rules: { archetypeExcludesMistakes: false } }), playerId: "ana" });
    expect(slide(withMistakes, "archetype")).toMatchObject({ awardId: "falton", count: 2 });
  });
});

describe("group Wrapped", () => {
  it("lists top and horror pairs with the same 3-set minimum, never the same pair twice", () => {
    const matches = [
      ...[0, 1, 2].map((d) => s(d, "ana,bea", "carla,dani")),
      ...[3, 4].map((d) => s(d, "carla,eva", "dani,fer")),
      ...[5, 6, 7].map((d) => s(d, "eva,fer", "ana,dani", d === 5 ? "6-2" : "2-6")),
    ];
    // Carla and Eva are 2-0 together: below the minimum.
    const group = computeGroupWrapped(input(matches));
    expect(slide(group, "topPairs")?.map((p) => p.players)).toEqual([["ana", "bea"], ["ana", "dani"]]);
    expect(slide(group, "horrorPairs")?.map((p) => p.players)).toEqual([["carla", "dani"], ["eva", "fer"]]);
  });

  it("shows rivalries and the most repeated duel as getPlayerVersusStats counts them", () => {
    const matches = rivalsFixture();
    const rivalries = slide(computeGroupWrapped(input(matches)), "rivalries")!;
    const versus = getPlayerVersusStats("ana", "dani", matches);
    expect(rivalries.mostRepeated).toEqual({ players: ["ana", "dani"], sets: versus.matches, wins: [versus.player1Wins, versus.player2Wins] });
  });

  it("picks the set with the most moments, then the closest one, and the showman by fun moments", () => {
    const matches = [s(0, "ana,bea", "carla,dani", "6-0"), s(1, "ana,bea", "carla,dani", "7-5"), s(2, "ana,bea", "carla,dani")];
    const events = [ev(matches[0], "ana", "ace"), ev(matches[0], "bea", "ace"), ev(matches[1], "ana", "ace"), ev(matches[1], "carla", "cinta"), ev(matches[2], "ana", "ace")];
    const group = computeGroupWrapped(input(matches, { events }));
    expect(slide(group, "epicSet")).toMatchObject({
      matchId: matches[1].id,
      moments: 2,
      highlights: [
        { type: "cinta", playerId: "carla", count: 1 },
        { type: "ace", playerId: "ana", count: 1 },
      ],
    });
    // Ana has the most moments, but Carla the only fun one.
    expect(slide(group, "awards")?.showman).toEqual({ playerId: "carla", moments: 1 });
  });

  it("never names an excluded or deleted player, but keeps their sets in the totals", () => {
    const q1 = Array.from({ length: 6 }, (_, d) => s(d, "ana,bea", "carla,dani"));
    const matches = [...q1, ...rivalsFixture().map((m) => ({ ...m, id: `${m.id}x` }))];
    const events = matches.flatMap((m) => [ev(m, "ana", "ace"), ev(m, "eva", "grito_guerra")]);
    const votes = matches.map((m) => ({ matchId: m.id, voteType: "mvp" as const, votedForPlayerId: "ana" }));
    const group = computeGroupWrapped(
      input(matches, { events, votes, excludedPlayers: new Set(["ana"]), players: PLAYERS.filter((p) => p.id !== "eva") }),
    );
    expect(slide(group, "totals")).toEqual({ sets: matches.length, players: 5, moments: events.length });
    for (const entry of group.slides.filter((e) => e.id !== "totals")) {
      expect(JSON.stringify(entry.data), entry.id).not.toMatch(/"(ana|eva)"/);
    }
    // Ana is the Q1 champion: nobody else is named in her place.
    expect(slide(computeGroupWrapped(input(matches)), "champions")).toEqual([{ season: "2026-Q1", quarter: 1, playerIds: ["ana"], points: 31 }]);
    expect(slide(group, "champions")).toBeNull();
    // A quarter still in play has no champion yet.
    expect(slide(computeGroupWrapped(input(matches, { now: new Date("2026-03-20T12:00:00Z") })), "champions")).toBeNull();
    expect(slide(group, "awards")).toMatchObject({ faithful: { playerId: "carla", sets: 13 }, showman: null, mvp: null });
  });

  it("gives the same Wrapped whatever order the data comes in", () => {
    const matches = [...rivalsFixture(), s(40, "eva,fer", "bea,dani"), s(70, "eva,fer", "bea,dani")];
    const events = matches.map((m, i) => ev(m, ["ana", "bea", "eva"][i % 3], i % 2 ? "ace" : "remate"));
    const forward = input(matches, { events });
    const backward = input([...matches].reverse(), { events: [...events].reverse() });
    expect(computeGroupWrapped(backward)).toEqual(computeGroupWrapped(forward));
    expect(computePlayerWrapped({ ...backward, playerId: "ana" })).toEqual(computePlayerWrapped({ ...forward, playerId: "ana" }));
  });
});

describe("edition", () => {
  const dec31 = at("2026-12-31T20:00:00Z", "ana,bea", "carla,dani");
  const late = { ...at("2026-12-30T20:00:00Z", "ana,bea", "carla,dani"), createdAt: "2027-01-01T10:00:00Z" };
  const events = [ev(dec31, "ana", "ace"), ev(dec31, "ana", "remate", "2027-01-02T10:00:00Z")];

  it("is live during the year", () => {
    const group = computeGroupWrapped(input([dec31, late], { events, now: new Date("2026-12-31T22:00:00Z") }));
    expect(group.edition).toBe("live");
    expect(slide(group, "totals")).toEqual({ sets: 2, players: 4, moments: 2 });
  });

  it("freezes on 1 January in the group's timezone, leaving out what was recorded later", () => {
    const group = computeGroupWrapped(input([dec31, late], { events, now: new Date("2026-12-31T23:30:00Z") }));
    expect(group.edition).toBe("final");
    expect(slide(group, "totals")).toEqual({ sets: 1, players: 4, moments: 1 });
    // Ana's Elo is replayed without the late set, which was played before 31 December.
    const elo = slide(computePlayerWrapped({ ...input([dec31, late], { now: new Date("2026-12-31T23:30:00Z") }), playerId: "ana" }), "elo");
    expect(elo?.end).toBe(shownElo(computeGroupElo(GROUP, [dec31]).events[0].ratingAfter));
  });
});

describe("snapshot", () => {
  const jan = new Date("2027-01-02T12:00:00Z");
  const year = () => {
    const matches = [...rivalsFixture(), ...[7, 8, 9].map((d) => s(d, "ana,eva", "bea,fer"))];
    const late = { ...at("2026-12-30T20:00:00Z", "ana,bea", "carla,dani"), createdAt: "2027-01-01T10:00:00Z" };
    return input([...matches, late], {
      events: matches.flatMap((m, i) => [ev(m, "ana", i % 2 ? "ace" : "remate"), ev(m, "eva", "pelotazo")]),
      votes: matches.slice(0, 4).map((m) => ({ matchId: m.id, voteType: "mvp", votedForPlayerId: "bea", createdAt: m.createdAt })),
      deletedPlayers: new Map([["gone", "2026-04-01T12:00:00Z"]]),
      now: jan,
    });
  };

  it("gives the same final Wrapped after a trip through JSON, whatever happens to the sets later", () => {
    const live = year();
    const stored = JSON.parse(JSON.stringify(takeWrappedSnapshot(live)));
    // In January a set is corrected and another deleted; the snapshot was taken before.
    const fromStored = fromWrappedSnapshot(stored, { players: PLAYERS, now: new Date("2027-01-20T12:00:00Z") });
    expect(computeGroupWrapped(fromStored)).toEqual(computeGroupWrapped(live));
    for (const playerId of ["ana", "bea", "eva"]) {
      expect(computePlayerWrapped({ ...fromStored, playerId })).toEqual(computePlayerWrapped({ ...live, playerId }));
    }
  });

  it("names players as they are today: an opt-out after 1 January still hides them", () => {
    const stored = takeWrappedSnapshot(year());
    const shownSlides = (excludedPlayers?: Set<string>) =>
      JSON.stringify(computeGroupWrapped(fromWrappedSnapshot(stored, { players: PLAYERS, excludedPlayers, now: jan })).slides.filter((entry) => entry.shown));
    expect(shownSlides()).toContain('"ana"');
    expect(shownSlides(new Set(["ana"]))).not.toContain('"ana"');
  });

  it("is never taken during the year", () => {
    expect(() => takeWrappedSnapshot(input(rivalsFixture()))).toThrow();
  });
});
