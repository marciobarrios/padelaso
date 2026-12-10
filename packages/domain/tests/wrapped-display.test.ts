import { describe, expect, it } from "vitest";

import { latestWrappedYear, wrappedBannerYear } from "../src/wrapped-display";

describe("Wrapped window, in the group's timezone", () => {
  const TZ = "Europe/Madrid";
  it.each([
    // [instant, latest Wrapped, banner year]
    ["2026-11-30T22:59:00Z", null, null], // 23:59 on 30 November in Madrid: not open yet
    ["2026-11-30T23:00:00Z", 2026, 2026], // 00:00 on 1 December in Madrid: opens
    ["2026-12-31T23:30:00Z", 2026, 2026], // 00:30 on 1 January in Madrid: last year's, banner still on
    ["2027-01-31T22:59:00Z", 2026, 2026], // 23:59 on 31 January in Madrid: last day of the banner
    ["2027-01-31T23:00:00Z", 2026, null], // 00:00 on 1 February in Madrid: banner gone, still in Settings
    ["2027-07-01T10:00:00Z", 2026, null],
    ["2027-12-01T10:00:00Z", 2027, 2027],
  ])("at %s the latest is %s and the banner shows %s", (instant, latest, banner) => {
    expect(latestWrappedYear(new Date(instant), TZ)).toBe(latest);
    expect(wrappedBannerYear(new Date(instant), TZ)).toBe(banner);
  });
});
