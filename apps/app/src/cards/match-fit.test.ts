import { inflateSync } from "node:zlib";
import { createElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import type { MatchEvent, MatchVote } from "@padelaso/domain/types";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { drawImage } from "./emoji";
import { keepTextCovered } from "./glyphs";
import { MatchCardView, type MatchCardData } from "./match";
import { CARD_COLORS, cardFonts, cardLayout } from "./theme";

const ids = ["a", "b", "c", "d"];

/** A finished match with an MVP tie, combos and three highlights, everyone with a long name. */
const crowded: MatchCardData = {
  match: {
    id: "m",
    groupId: "g",
    date: "2026-12-09T19:00:00Z",
    createdAt: "2026-12-09T19:00:00Z",
    courtNumber: 4,
    team1: ["a", "b"],
    team2: ["c", "d"],
    sets: [
      { team1Score: 6, team2Score: 4 },
      { team1Score: 5, team2Score: 7 },
      { team1Score: 7, team2Score: 5 },
    ],
    finishedAt: "2026-12-09T20:30:00Z",
  },
  events: ids.flatMap((playerId) =>
    (["doble_falta", "vibora", "cinta"] as const).flatMap((type) =>
      [1, 2, 3, 4].map(
        (n): MatchEvent => ({ id: `${playerId}-${type}-${n}`, matchId: "m", playerId, type, createdAt: `2026-12-09T19:0${n}:00Z` }),
      ),
    ),
  ),
  votes: ids.map(
    (id): MatchVote => ({ id, matchId: "m", voterPlayerId: id, votedForPlayerId: id, voteType: "mvp", createdAt: "2026-12-09T20:00:00Z" }),
  ),
  players: ids.map((id) => ({ id, name: `${id.toUpperCase()}lessandrina-Montserrat de los Santos`, emoji: "🦅" })),
  rating: {
    changes: ids.map((playerId, i) => ({
      playerId,
      team: i < 2 ? 1 : 2,
      result: i < 2 ? "win" : "loss",
      points: 1,
      before: 1500,
      after: 1512,
      change: 12,
      provisional: true,
    })),
    teams: [],
    anyProvisional: true,
  },
  seasonsEnabled: true,
  rivalry: null,
};

/** The colours down one column of a PNG with 8 bits per channel, as «#rrggbb». */
function column(png: Buffer, x: number): string[] {
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const bytes = png[25] === 6 ? 4 : 3;
  const stride = png.readUInt32BE(16) * bytes;
  const raw = inflateSync(Buffer.concat(data));
  let above = Buffer.alloc(stride);
  return Array.from({ length: png.readUInt32BE(20) }, (_, y) => {
    const start = y * (stride + 1);
    const filter = raw[start];
    const row = Buffer.from(raw.subarray(start + 1, start + 1 + stride));
    // Undo the row's PNG filter: none, left, up, average or Paeth.
    for (let i = 0; i < stride; i++) {
      const left = i < bytes ? 0 : row[i - bytes];
      const up = above[i];
      const corner = i < bytes ? 0 : above[i - bytes];
      if (filter === 1) row[i] += left;
      else if (filter === 2) row[i] += up;
      else if (filter === 3) row[i] += (left + up) >> 1;
      else if (filter === 4) {
        const toLeft = Math.abs(up - corner);
        const toUp = Math.abs(left - corner);
        const toCorner = Math.abs(left + up - 2 * corner);
        row[i] += toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      }
    }
    above = row;
    return `#${row.toString("hex", x * bytes, x * bytes + 3)}`;
  });
}

describe("match card with everything to show (MAR-791)", () => {
  it.each(["square", "story"] as const)("draws it whole in %s", async (format) => {
    const [t, write] = await Promise.all([getTranslator("es"), getMessageWriter("es")]);
    const layout = cardLayout(format);
    const group = { id: "g", name: "Jueves", emoji: "🎾" };
    const card = MatchCardView({ data: crowded, context: { group, layout, locale: "es", t, write } });
    const { fonts, covered } = await cardFonts();
    // The card at its full size, but only its top drawn: drawing all the pixels takes seconds on CI.
    const page = createElement("div", { style: { display: "flex", flexShrink: 0, width: layout.width, height: layout.height } }, card);
    const height = layout.padding + layout.icon * 3;
    const image = drawImage(keepTextCovered(page, covered) as ReactElement, { width: layout.width, height, fonts });
    const png = Buffer.from(await image.arrayBuffer());
    // Down the panels' left padding, past their round corners: under the header comes the background,
    // then the first panel's top line. The card cuts both ends alike, so when it doesn't fit that
    // line is missing and the panel's inside comes first.
    const colors = column(png, layout.padding + layout.gap * 1.35);
    const body = colors.slice(colors.indexOf(CARD_COLORS.background, layout.padding + layout.icon * 1.6));
    expect(body.find((color) => color === CARD_COLORS.border || color === CARD_COLORS.surface)).toBe(CARD_COLORS.border);
  });
});
