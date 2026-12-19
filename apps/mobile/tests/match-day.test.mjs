import assert from "node:assert/strict";
import test from "node:test";
import { MAX_DAYS_AGO, daysSince, monthWeeks, monthsSince } from "../src/matches/match-day.ts";

// Clocks change in March and October here, so some days last 23 or 25 hours.
process.env.TZ = "Europe/Madrid";

const MONDAY = 1;
const SUNDAY = 0;
/** 19 December 2026, a Saturday, just after midnight. */
const today = new Date(2026, 11, 19, 0, 30);
const shape = (weeks) => weeks.map((week) => week.map((day) => day?.date.getUTCDate() ?? null));

test("a month is laid out in whole weeks from the phone's first weekday", () => {
  // November 2026 starts on a Sunday.
  const monday = shape(monthWeeks(1, MONDAY, today));
  assert.deepEqual(monday[0], [null, null, null, null, null, null, 1]);
  assert.deepEqual(monday.at(-1), [30, null, null, null, null, null, null]);
  const sunday = shape(monthWeeks(1, SUNDAY, today));
  assert.deepEqual(sunday[0], [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(sunday.at(-1), [29, 30, null, null, null, null, null]);
});

test("every day in the calendar counts back to itself across clock changes and the year's end", () => {
  for (let monthsAgo = 0; monthsAgo <= monthsSince(MAX_DAYS_AGO, today); monthsAgo++)
    for (const day of monthWeeks(monthsAgo, MONDAY, today).flat()) {
      if (!day || day.daysAgo < 0) continue;
      const { date, daysAgo } = day;
      const late = new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 30);
      assert.equal(daysSince(late, today), daysAgo);
      assert.equal(monthsSince(daysAgo, today), monthsAgo);
    }
  // A year back less a day: 20 December 2025, the last month the calendar shows.
  assert.equal(monthsSince(MAX_DAYS_AGO, today), 12);
});
