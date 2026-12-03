import { describe, expect, it } from "vitest";
import {
  correctedLabel,
  daysLeft,
  formatLocalDay,
  formatSigned,
  graceBanner,
  nextPositionText,
  retroactiveLabel,
  seasonPickerLabel,
} from "../src/season-copy";
import type { GroupSeason } from "../src/season-lifecycle";
import { messageKeyOf } from "../src/message";
import { awardEvidenceText, joinNamesSorted } from "../src/season-recap";
import type { SeasonAward } from "../src/season-awards";

const names: Record<string, string> = { a: "Ana", b: "Luis", c: "Marta" };
const nameOf = (id: string) => names[id];

describe("season copy", () => {
  it("counts the calendar days left in the group's timezone, and none once the season ended", () => {
    const season = { endsOn: "2026-12-31", timezone: "Europe/Madrid" };
    // 00:30 on 31 December in Madrid: the last day.
    expect(daysLeft(season, new Date("2026-12-30T23:30:00Z"))).toBe(1);
    // Across the October clock change: 1 October to 31 December is 92 days.
    expect(daysLeft({ endsOn: "2026-12-31", timezone: "Europe/Madrid" }, new Date("2026-09-30T22:30:00Z"))).toBe(92);
    expect(daysLeft(season, new Date("2026-12-01T10:00:00Z"))).toBe(31);
    expect(daysLeft(season, new Date("2027-01-01T10:00:00Z"))).toBeNull();
  });

  it("signs numbers with a real minus sign", () => {
    expect([formatSigned(12), formatSigned(-8), formatSigned(0)]).toEqual(["+12", "−8", "0"]);
  });

});

describe("messages in the reader's language (MAR-318)", () => {
  it("returns keys and values, never sentences", () => {
    expect(nextPositionText({ kind: "gap", points: 2, rank: 3 }, (id) => id)).toEqual({
      key: "seasons.next.gap",
      values: { points: 2, rank: { key: "seasons.ordinal", values: { rank: 3 } } },
    });
    expect(seasonPickerLabel({ year: 2026, quarter: 4, status: "closing" })).toEqual({
      key: "seasons.pickerLabel",
      values: {
        season: { key: "seasons.name", values: { season: { key: "seasons.shortName", values: { quarter: 4, year: 2026 } } } },
        status: { key: "seasons.status.closing" },
      },
    });
    expect(messageKeyOf("por_4_metros")).toBe("por4Metros");
  });

  it("writes dates in the language it is given", () => {
    expect(formatLocalDay("2026-01-07", "es")).toBe("7 de enero");
    expect(formatLocalDay("2026-01-07", "en")).toBe("January 7");
    const corrected = { correctedAt: "2027-02-02T23:30:00Z", timezone: "Europe/Madrid" };
    expect(correctedLabel(corrected, "es")).toEqual({ key: "seasons.correctedOn", values: { date: "3 de febrero" } });
    expect(correctedLabel(corrected, "en")).toEqual({ key: "seasons.correctedOn", values: { date: "February 3" } });
    const season = { year: 2026, quarter: 4, timezone: "Europe/Madrid", closesAt: "2027-01-07T23:00:00Z" } as GroupSeason;
    expect(graceBanner(season, "en").values?.lastDay).toBe("January 7");
    expect(retroactiveLabel("2026-12-01T23:30:00Z", "Europe/Madrid", "en").values?.date).toBe("December 2");
  });

  it("sorts names and writes decimals in the language it is given", () => {
    const names: Record<string, string> = { a: "Ñandú", b: "Nora", c: "Oscar" };
    const nameOf = (id: string) => names[id];
    // Spanish sorts «ñ» after «n»; English sorts it with «n».
    expect(joinNamesSorted(["a", "c", "b"], nameOf, "es")).toEqual({
      key: "seasons.nameList", values: { names: "Nora, Ñandú", last: "Oscar" },
    });
    expect(joinNamesSorted(["a", "c", "b"], nameOf, "en")).toEqual({
      key: "seasons.nameList", values: { names: "Ñandú, Nora", last: "Oscar" },
    });
    const award = { award: "most_improved", playerId: "a", weekStart: null,
      evidence: { gain: 84.44, ratingBefore: 1500, ratingAfter: 1584, matches: 12 } } as SeasonAward;
    expect(awardEvidenceText(award, nameOf, "es").values?.gain).toBe("84,4");
    expect(awardEvidenceText(award, nameOf, "en").values?.gain).toBe("84.4");
  });
});
