import { expect, it } from "vitest";
import { withoutRecorded } from "../src/scheduled-matches";
import type { ScheduledMatch } from "../src/types";

const scheduled = (id: string, startsAt: string, players = ["a", "b", "c", "d"]): ScheduledMatch => ({
  id, startsAt, players, groupId: "g", createdBy: null, place: null, courtNumber: null, spots: 4, waiting: [], spotsLeft: 0,
});
const recorded = (date: string, { finishedAt = date, players = "dbca" }: { finishedAt?: string | null; players?: string } = {}) => ({
  date, finishedAt, team1: [...players.slice(0, 2)], team2: [...players.slice(2)],
});
const monday = scheduled("monday", "2026-12-21T20:00:00Z");
const tuesday = scheduled("tuesday", "2026-12-22T20:00:00Z");

// MAR-803: a wrong pairing asks for a result twice, or never asks for one.
it.each([
  ["recorded right after", [monday], [recorded("2026-12-21T21:30:00Z")], []],
  ["being scored live since before the agreed time", [monday], [recorded("2026-12-21T19:50:00Z", { finishedAt: null })], []],
  ["dated earlier that day, recorded later", [monday], [recorded("2026-12-21T09:00:00Z", { finishedAt: "2026-12-22T09:00:00Z" })], []],
  ["another match that finished before this one", [monday], [recorded("2026-12-21T10:00:00Z")], ["monday"]],
  // MAR-814: played earlier than agreed.
  ["finished shortly before the agreed time", [monday], [recorded("2026-12-21T19:45:00Z")], []],
  ["finished more than two hours before", [monday], [recorded("2026-12-21T17:59:00Z")], ["monday"]],
  ["dated the night before, recorded shortly before the agreed time", [monday], [recorded("2026-12-20T21:00:00Z", { finishedAt: "2026-12-21T19:00:00Z" })], ["monday"]],
  ["scored live and finished shortly before", [monday], [recorded("2026-12-21T17:00:00Z", { finishedAt: "2026-12-21T18:30:00Z" })], []],
  ["one result after another day's match is the early one's", [monday, tuesday], [recorded("2026-12-22T19:45:00Z")], ["monday"]],
  ["one result between two matches is the one that had started", [scheduled("first", "2026-12-21T17:00:00Z"), monday], [recorded("2026-12-21T19:45:00Z")], ["monday"]],
  ["recorded, and so dated, two days later", [monday], [recorded("2026-12-23T21:00:00Z")], []],
  ["dated more than a day before", [monday], [recorded("2026-12-20T19:59:00Z", { finishedAt: "2026-12-21T21:30:00Z" })], ["monday"]],
  ["one different player", [monday], [recorded("2026-12-21T21:30:00Z", { players: "abce" })], ["monday"]],
  ["three sign-ups", [scheduled("three", monday.startsAt, ["a", "b", "c"])], [recorded("2026-12-21T21:30:00Z")], ["three"]],
  ["one result for two days in a row is the closest one's", [monday, tuesday], [recorded("2026-12-22T19:55:00Z", { finishedAt: "2026-12-22T21:30:00Z" })], ["monday"]],
  ["two results for two days in a row", [monday, tuesday], [recorded("2026-12-21T21:30:00Z"), recorded("2026-12-22T21:30:00Z")], []],
])("%s", (_, matches, results, left) => {
  expect(withoutRecorded(matches, results).map(({ id }) => id)).toEqual(left);
});
