// The yearly Wrapped's share images (MAR-497): one per slide of the player's
// and the group's Wrapped (MAR-495), plus a final summary card for each. Same
// pipeline and base as the other cards (`CardFrame`), but each slide draws on
// its own bright colour from the Wrapped palette, the one its slide in the
// story uses (`@padelaso/domain/wrapped-palette`). The numbers come from
// `computePlayerWrapped` / `computeGroupWrapped` over the same data the story
// reads (`loadWrappedInput`), so the image and the slide agree.
//
// A slide the Wrapped doesn't show (below the minimums, or without data) has
// no image: the route answers 404.

import type { CSSProperties, ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Locale } from "@padelaso/i18n";
import {
  getGroupSeasonStandings,
  getMemberGroupSettings,
  listAllGroupMatches,
  listGroupMatchEvents,
  listGroupMatchVotes,
  listGroupPlayers,
  listWrappedOptOuts,
} from "@padelaso/data/queries";
import { getEventConfig } from "@padelaso/domain/events";
import { joinNames } from "@padelaso/domain/season-copy";
import { namesWhoDidIt } from "@padelaso/domain/wrapped-display";
import { computeSeasons, getSeasonDates } from "@padelaso/domain/seasons";
import type { PlayerId } from "@padelaso/domain/types";
import {
  computeGroupWrapped,
  computePlayerWrapped,
  type GroupWrapped,
  type GroupWrappedData,
  type PlayerWrapped,
  type PlayerWrappedData,
  type WrappedInput,
} from "@padelaso/domain/wrapped";
import {
  GROUP_SLIDE_COLORS,
  PLAYER_SLIDE_COLORS,
  groupSlideColor,
  playerSlideColor,
  type GroupWrappedSlideId,
  type PlayerWrappedSlideId,
  type WrappedColor,
} from "@padelaso/domain/wrapped-palette";
import { frozenWrappedInput } from "@/lib/wrapped-snapshot";
import type { CardContext, CardDefinition } from "./card-route";
import { ditherBackground } from "./dither";
import { CardFrame, oneLine } from "./components";
import { CARD_FONT, type CardLayout } from "./theme";

export const PLAYER_WRAPPED_SLIDES = Object.keys(PLAYER_SLIDE_COLORS) as PlayerWrappedSlideId[];
export const GROUP_WRAPPED_SLIDES = Object.keys(GROUP_SLIDE_COLORS) as GroupWrappedSlideId[];

const year = z.string().regex(/^20\d\d$/).transform(Number);

/**
 * Everything the Wrapped is computed from, for one group and year, read as
 * the caller (RLS). Null for a group that isn't theirs. The story (MAR-496)
 * reads the same input, so its slides and these images show the same numbers.
 * Opting out of the group slides isn't stored yet (MAR-496 adds it): read the
 * opt-outs here into `excludedPlayers` then, so the images leave them out too.
 */
export async function loadWrappedInput(
  client: SupabaseClient,
  groupId: string,
  year: number,
  now = new Date(),
): Promise<WrappedInput | null> {
  const group = await getMemberGroupSettings(client, groupId);
  if (!group) return null;
  const [matches, events, votes, players, standings, optedOut] = await Promise.all([
    listAllGroupMatches(client, groupId),
    listGroupMatchEvents(client, groupId),
    listGroupMatchVotes(client, groupId),
    listGroupPlayers(client, groupId),
    getGroupSeasonStandings(client, groupId),
    // Who asked not to be named in the group's slides (MAR-496); a failed read fails the image.
    listWrappedOptOuts(client, groupId),
  ]);
  // From 1 January, the group's stored final edition (MAR-498).
  return frozenWrappedInput(client, groupId, {
    year,
    timeZone: group.timezone,
    matches,
    events,
    votes,
    players: players.map(({ id, name }) => ({ id, name })),
    deletedPlayers: deletedPlayersOf(matches, new Set(players.map(({ id }) => id)), standings, group.timezone),
    excludedPlayers: new Set(optedOut),
    now,
  });
}

/**
 * When each deleted player left the season tables (MAR-257), so the quarters'
 * champions match the stored standings. Clients can't read `deleted_at`: a
 * player missing from the group who played in a quarter but has no stored
 * standing there was deleted by its start.
 */
export function deletedPlayersOf(
  matches: WrappedInput["matches"],
  current: ReadonlySet<PlayerId>,
  stored: readonly { season: string; standings: readonly { playerId: PlayerId }[] }[],
  timeZone: string,
): Map<PlayerId, string> {
  const listed = new Map(stored.map((table) => [table.season, new Set(table.standings.map((s) => s.playerId))]));
  const deleted = new Map<PlayerId, string>();
  for (const table of computeSeasons(matches, { timeZone })) {
    for (const { playerId } of table.standings) {
      if (current.has(playerId) || deleted.has(playerId) || listed.get(table.season)?.has(playerId)) continue;
      // Midday UTC on the quarter's first day falls on that day in any of the groups' timezones.
      deleted.set(playerId, `${getSeasonDates(table.season).start}T12:00:00Z`);
    }
  }
  return deleted;
}

/** `/api/cards/wrapped-player?group=…&player=…&year=2026&slide=rivals|summary|…` */
export const wrappedPlayerCard: CardDefinition<{ player: string; year: number; slide: PlayerWrappedSlideId }> = {
  name: "wrapped-player",
  params: z.object({ player: z.uuid(), year, slide: z.enum(PLAYER_WRAPPED_SLIDES) }),
  async render(context, { player, year, slide }) {
    const input = await loadWrappedInput(context.client, context.group.id, year);
    if (!input?.players.some(({ id }) => id === player)) return null;
    const wrapped = computePlayerWrapped({ ...input, playerId: player });
    return playerWrappedImage({ context, wrapped, names: namesOf(input), slide });
  },
};

/** `/api/cards/wrapped-group?group=…&year=2026&slide=topPairs|summary|…` */
export const wrappedGroupCard: CardDefinition<{ year: number; slide: GroupWrappedSlideId }> = {
  name: "wrapped-group",
  params: z.object({ year, slide: z.enum(GROUP_WRAPPED_SLIDES) }),
  async render(context, { year, slide }) {
    const input = await loadWrappedInput(context.client, context.group.id, year);
    if (!input) return null;
    const wrapped = computeGroupWrapped(input);
    return groupWrappedImage({ context, wrapped, names: namesOf(input), slide, timeZone: input.timeZone });
  },
};

const namesOf = (input: WrappedInput) => new Map(input.players.map(({ id, name }) => [id, name]));

type Context = Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;

/** One item in a list: an emoji, what it is, the value, and an optional detail under it. */
interface Row {
  icon?: string;
  label?: string;
  value: string;
  detail?: string;
  /** The value holds several names (a pair, «A vs B»): it wraps instead of cutting, so none is lost. */
  names?: boolean;
  /** Kept on the 1:1 summary card, a reduced version of the story's. */
  reduced?: boolean;
}

/** What a slide's image says: one idea, a huge number, a headline with a hook. */
interface Poster {
  hero?: string;
  headline?: string;
  lines?: string[];
  rows?: Row[];
  /** A line the 1:1 card leaves out. */
  tagline?: string;
  /** A summary: the 1:1 card keeps only its `reduced` rows. */
  summary?: boolean;
}

// ---------- Player ----------

/** A player slide's image, or null when the Wrapped doesn't show that slide. A function, not a component: the route needs the null. */
export function playerWrappedImage({
  context,
  wrapped,
  names,
  slide,
}: {
  context: Context;
  wrapped: PlayerWrapped;
  names: ReadonlyMap<PlayerId, string>;
  slide: PlayerWrappedSlideId;
}) {
  const { t, write } = context;
  if (!wrapped.available) return null;
  const f = formats(context.locale);
  const name = (id: PlayerId) => names.get(id) ?? t("common.deletedPlayer");
  const data = shownData<PlayerWrappedData>(wrapped.slides);
  const kicker = t("wrapped.card.playerKicker", { year: wrapped.year, edition: wrapped.edition });
  const frame = (title: string, poster: Poster | null) =>
    poster && <WrappedFrame context={context} color={playerSlideColor(slide)} seed={PLAYER_WRAPPED_SLIDES.indexOf(slide)} kicker={kicker} title={title} poster={poster} />;

  if (slide === "summary") return frame(name(wrapped.playerId), playerSummary(context, data, name, f));
  const shown = wrapped.slides.find((candidate) => candidate.id === slide);
  if (!shown?.shown || !shown.data) return null;
  const title = write(shown.title);

  switch (shown.id) {
    case "cover":
      return frame(title, {
        hero: String(shown.data.year),
        headline: t("wrapped.card.player.cover.headline", { name: name(wrapped.playerId) }),
        tagline: t("wrapped.card.player.cover.tagline"),
      });
    case "sets": {
      const { played, wins, losses, draws, winRate } = shown.data;
      return frame(title, {
        hero: f.number(played),
        headline: t("wrapped.card.setsPlayed", { sets: played }),
        lines: [t("wrapped.card.player.sets.record", { wins, losses, draws }), t("wrapped.card.winRate", { rate: f.percent(winRate) })],
      });
    }
    case "calendar":
      return frame(title, calendarPoster(context, shown.data, "player", f));
    case "hours":
      return frame(title, hoursPoster(context, shown.data, f));
    case "elo": {
      const { start, end, peak, low, comeback } = shown.data;
      return frame(title, {
        hero: f.number(end),
        headline: t("wrapped.card.player.elo.headline", { start }),
        rows: [
          { icon: "📈", label: t("wrapped.card.player.elo.peak"), value: f.number(peak) },
          { icon: "📉", label: t("wrapped.card.player.elo.low"), value: f.number(low) },
          ...(comeback
            ? [{ icon: "🔥", label: t("wrapped.card.player.elo.comeback"), value: `+${f.number(comeback.gain)}`, detail: t("wrapped.card.sets", { sets: comeback.sets }) }]
            : []),
        ],
      });
    }
    case "partner": {
      const { playerId, sets, wins, winRate } = shown.data;
      return frame(title, {
        hero: name(playerId),
        headline: t("wrapped.card.player.partner.headline"),
        lines: [t("wrapped.card.player.partner.record", { wins, sets }), t("wrapped.card.winRate", { rate: f.percent(winRate) })],
      });
    }
    case "rivals": {
      const { dominated, nemesis, mostPlayed } = shown.data;
      const rival = (icon: string, label: string, r: typeof dominated): Row[] =>
        r ? [{ icon, label, value: name(r.playerId), detail: t("wrapped.card.record", { wins: r.wins, losses: r.losses, sets: r.sets }) }] : [];
      return frame(title, {
        headline: t("wrapped.card.player.rivals.headline"),
        rows: [
          ...rival("😈", t("wrapped.card.player.rivals.dominated"), dominated),
          ...rival("🖤", t("wrapped.card.player.rivals.nemesis"), nemesis),
          ...rival("⚔️", t("wrapped.card.player.rivals.mostPlayed"), mostPlayed),
        ],
      });
    }
    case "signature": {
      const event = getEventConfig(shown.data.type);
      return frame(title, {
        hero: event.emoji,
        headline: write(event.label),
        lines: [t("wrapped.card.timesThisYear", { count: shown.data.count })],
        tagline: t("wrapped.card.player.signature.tagline"),
      });
    }
    case "archetype":
      return frame(title, {
        hero: shown.data.emoji,
        headline: write(shown.data.title),
        lines: [t("wrapped.card.player.archetype.count", { count: shown.data.count })],
      });
    case "moments": {
      const { top, record } = shown.data;
      const recordEvent = getEventConfig(record.type);
      return frame(title, {
        headline: t("wrapped.card.player.moments.headline"),
        rows: top.map(({ type, count }) => {
          const event = getEventConfig(type);
          return { icon: event.emoji, value: write(event.label), detail: t("wrapped.card.timesThisYear", { count }) };
        }),
        lines: [t("wrapped.card.player.moments.record", { count: record.count, moment: write(recordEvent.label) })],
      });
    }
  }
}

function playerSummary(
  { t, write }: Context,
  data: Partial<PlayerWrappedData>,
  name: (id: PlayerId) => string,
  f: Formats,
): Poster | null {
  const rows: Row[] = [];
  const label = (key: "sets" | "winRate" | "partner" | "nemesis" | "signature" | "archetype" | "hours") => t(`wrapped.card.player.summary.${key}`);
  if (data.sets) {
    rows.push({ icon: "🎾", label: label("sets"), value: f.number(data.sets.played), reduced: true });
    rows.push({ icon: "📊", label: label("winRate"), value: f.percent(data.sets.winRate), reduced: true });
  }
  if (data.partner) rows.push({ icon: "🤝", label: label("partner"), value: name(data.partner.playerId), reduced: true });
  if (data.rivals?.nemesis) rows.push({ icon: "🖤", label: label("nemesis"), value: name(data.rivals.nemesis.playerId) });
  if (data.signature) {
    const event = getEventConfig(data.signature.type);
    rows.push({ icon: event.emoji, label: label("signature"), value: write(event.label) });
  }
  if (data.archetype) rows.push({ icon: data.archetype.emoji, label: label("archetype"), value: write(data.archetype.title), reduced: true });
  if (data.hours) rows.push({ icon: "⏱️", label: label("hours"), value: write(data.hours.label) });
  return rows.length ? { rows, summary: true } : null;
}

// ---------- Group ----------

/** A group slide's image, or null when the Wrapped doesn't show that slide. */
export function groupWrappedImage({
  context,
  wrapped,
  names,
  slide,
  timeZone,
}: {
  context: Context;
  wrapped: GroupWrapped;
  names: ReadonlyMap<PlayerId, string>;
  slide: GroupWrappedSlideId;
  timeZone: string;
}) {
  const { t, write } = context;
  if (!wrapped.available) return null;
  const f = formats(context.locale);
  // Group slides never name a deleted player or one who opted out: the domain hands them over as null.
  const name = (id: PlayerId | null) => (id === null ? t("wrapped.card.someone") : (names.get(id) ?? t("wrapped.card.someone")));
  // Two names share a line: each is cut on its own, so a long first name can't hide the second.
  const pair = (ids: readonly (PlayerId | null)[]) => write(joinNames(ids.map((id) => clip(name(id)))));
  const data = shownData<GroupWrappedData>(wrapped.slides);
  const kicker = t("wrapped.card.groupKicker", { year: wrapped.year, edition: wrapped.edition });
  const frame = (title: string, poster: Poster | null) =>
    poster && <WrappedFrame context={context} color={groupSlideColor(slide)} seed={GROUP_WRAPPED_SLIDES.indexOf(slide)} kicker={kicker} title={title} poster={poster} />;

  if (slide === "summary") return frame(t("wrapped.card.group.summary.title"), groupSummary(context, data, name, pair, f));
  const shown = wrapped.slides.find((candidate) => candidate.id === slide);
  if (!shown?.shown || !shown.data) return null;
  const title = write(shown.title);

  switch (shown.id) {
    case "totals": {
      const { sets, players, moments } = shown.data;
      return frame(title, {
        hero: f.number(sets),
        headline: t("wrapped.card.setsPlayed", { sets }),
        rows: [
          { icon: "👥", value: t("wrapped.card.group.totals.players", { players }) },
          { icon: "✨", value: t("wrapped.card.group.totals.moments", { moments }) },
        ],
      });
    }
    case "calendar":
      return frame(title, calendarPoster(context, shown.data, "group", f));
    case "hours":
      return frame(title, hoursPoster(context, shown.data, f));
    case "epicSet": {
      const { moments, team1, team2, sets, date, highlights } = shown.data;
      return frame(title, {
        hero: f.number(moments),
        headline: t("wrapped.card.group.epicSet.headline", { moments }),
        lines: [
          t("wrapped.card.versus", { first: pair(team1), second: pair(team2) }),
          `${sets.map((set) => `${set.team1Score}-${set.team2Score}`).join(" · ")} · ${f.day(date, timeZone)}`,
        ],
        // Nobody named for a mistake (MAR-496).
        rows: highlights.filter(({ type }) => namesWhoDidIt(type)).slice(0, 3).map(({ type, playerId, count }) => {
          const event = getEventConfig(type);
          return { icon: event.emoji, label: write(event.label), value: name(playerId), detail: count > 1 ? `×${count}` : undefined };
        }),
      });
    }
    case "awards": {
      const { faithful, showman, mvp, goldenPair } = shown.data;
      const award = (key: "faithful" | "showman" | "mvp" | "goldenPair") => t(`wrapped.card.group.awards.${key}`);
      return frame(title, {
        headline: t("wrapped.card.group.awards.headline"),
        rows: [
          ...(faithful ? [{ icon: "🫶", label: award("faithful"), value: name(faithful.playerId), detail: t("wrapped.card.sets", { sets: faithful.sets }) }] : []),
          ...(showman ? [{ icon: "🤹", label: award("showman"), value: name(showman.playerId), detail: t("wrapped.card.momentsCount", { moments: showman.moments }) }] : []),
          ...(mvp ? [{ icon: "🏆", label: award("mvp"), value: name(mvp.playerId), detail: t("wrapped.card.group.awards.votes", { votes: mvp.votes }) }] : []),
          ...(goldenPair
            ? [{ icon: "💛", label: award("goldenPair"), value: pair(goldenPair.players), names: true, detail: t("wrapped.card.record", { wins: goldenPair.wins, losses: goldenPair.losses, sets: goldenPair.sets }) }]
            : []),
        ],
      });
    }
    case "champions":
      return frame(title, {
        headline: t("wrapped.card.group.champions.headline"),
        rows: shown.data.map(({ quarter, playerIds, points }) => ({
          icon: "🏆",
          label: t("wrapped.card.group.champions.quarter", { quarter }),
          value: pair(playerIds),
          names: true,
          detail: t("wrapped.card.group.champions.points", { points }),
        })),
      });
    case "moments": {
      const [first, ...rest] = shown.data;
      const event = getEventConfig(first.type);
      // The group's totals for every moment, but only a good one names who did it most (MAR-496).
      const recordOf = (moment: (typeof shown.data)[number]) =>
        namesWhoDidIt(moment.type) ? t("wrapped.card.group.moments.record", { name: name(moment.record.playerId), count: moment.record.count }) : undefined;
      return frame(title, {
        hero: event.emoji,
        headline: write(event.label),
        lines: [t("wrapped.card.timesThisYear", { count: first.total }), recordOf(first)].filter((line) => line !== undefined),
        rows: rest.slice(0, 3).map((moment) => {
          const other = getEventConfig(moment.type);
          return { icon: other.emoji, value: `${write(other.label)} ×${moment.total}`, detail: recordOf(moment) };
        }),
      });
    }
    case "rivalries": {
      const [first, ...rest] = shown.data.top;
      return frame(title, {
        hero: f.number(first.sets),
        headline: t("wrapped.card.versus", { first: clip(name(first.players[0])), second: clip(name(first.players[1])) }),
        lines: [t("wrapped.card.group.rivalries.score", { sets: first.sets, firstWins: first.wins[0], secondWins: first.wins[1] })],
        rows: rest.map((rivalry) => ({
          icon: "⚔️",
          names: true,
          value: t("wrapped.card.versus", { first: clip(name(rivalry.players[0])), second: clip(name(rivalry.players[1])) }),
          detail: t("wrapped.card.record", { wins: rivalry.wins[0], losses: rivalry.wins[1], sets: rivalry.sets }),
        })),
      });
    }
    case "topPairs":
    case "horrorPairs": {
      const [first, ...rest] = shown.data;
      const key = shown.id;
      return frame(title, {
        hero: f.percent(first.winRate),
        headline: pair(first.players),
        lines: [t("wrapped.card.record", { wins: first.wins, losses: first.losses, sets: first.sets })],
        tagline: t(`wrapped.card.group.${key}.tagline`),
        rows: rest.map((p) => ({
          icon: key === "topPairs" ? "💪" : "🙈",
          value: pair(p.players),
          names: true,
          detail: `${t("wrapped.card.record", { wins: p.wins, losses: p.losses, sets: p.sets })} · ${f.percent(p.winRate)}`,
        })),
      });
    }
  }
}

function groupSummary(
  { t, write }: Context,
  data: Partial<GroupWrappedData>,
  name: (id: PlayerId | null) => string,
  pair: (ids: readonly (PlayerId | null)[]) => string,
  f: Formats,
): Poster | null {
  const rows: Row[] = [];
  // Six rows at most, so two that wrap onto a second line (long names) still fit the 9:16 card.
  const label = (key: "sets" | "hours" | "topMoment" | "goldenPair" | "rivalry" | "mvp") => t(`wrapped.card.group.summary.${key}`);
  if (data.totals) {
    rows.push({ icon: "🎾", label: label("sets"), value: f.number(data.totals.sets), reduced: true });
  }
  if (data.hours) rows.push({ icon: "⏱️", label: label("hours"), value: write(data.hours.label), reduced: true });
  const topMoment = data.moments?.[0];
  if (topMoment) {
    const event = getEventConfig(topMoment.type);
    rows.push({ icon: event.emoji, label: label("topMoment"), value: `${write(event.label)} ×${topMoment.total}`, reduced: true });
  }
  if (data.awards?.goldenPair) rows.push({ icon: "💛", label: label("goldenPair"), value: pair(data.awards.goldenPair.players), names: true, reduced: true });
  const rivalry = data.rivalries?.mostRepeated;
  if (rivalry) rows.push({ icon: "⚔️", label: label("rivalry"), names: true, value: t("wrapped.card.versus", { first: clip(name(rivalry.players[0])), second: clip(name(rivalry.players[1])) }) });
  if (data.awards?.mvp) rows.push({ icon: "🏆", label: label("mvp"), value: name(data.awards.mvp.playerId) });
  return rows.length ? { rows, summary: true } : null;
}

// ---------- Shared ----------

/** A name cut to `max` characters with «…», for lines that hold two names. */
const clip = (text: string, max = 18) => {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : text;
};

/** The data of every slide the Wrapped shows, by slide id. */
function shownData<D>(slides: readonly { id: string; shown: boolean; data: unknown }[]): Partial<D> {
  return Object.fromEntries(slides.filter((s) => s.shown && s.data !== null).map((s) => [s.id, s.data])) as Partial<D>;
}

function calendarPoster({ t }: Context, data: PlayerWrappedData["calendar"], scope: "player" | "group", f: Formats): Poster {
  const month = f.month(data.month.month);
  return {
    hero: month.charAt(0).toLocaleUpperCase() + month.slice(1),
    headline: t(`wrapped.card.${scope}.calendar.headline`),
    lines: [
      t("wrapped.card.calendar.month", { sets: data.month.sets, month }),
      t("wrapped.card.calendar.weekday", { sets: data.weekday.sets, weekday: f.weekday(data.weekday.weekday) }),
    ],
  };
}

function hoursPoster({ t }: Context, data: PlayerWrappedData["hours"], f: Formats): Poster {
  return {
    hero: `≈${f.number(data.hours)}`,
    headline: t("wrapped.card.hours.headline", { hours: data.hours }),
    lines: [t("wrapped.card.hours.days", { days: data.days })],
    tagline: t("wrapped.card.hours.note"),
  };
}

type Formats = ReturnType<typeof formats>;

function formats(locale: Locale) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const month = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  return {
    number: (value: number) => number.format(value),
    percent: (value: number) => percent.format(value),
    month: (month1to12: number) => month.format(Date.UTC(2026, month1to12 - 1, 1)),
    // 2 February 2026 is a Monday: weekday 1.
    weekday: (isoWeekday: number) => weekday.format(Date.UTC(2026, 1, 1 + isoWeekday)),
    day: (date: string | Date, timeZone: string) =>
      new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone }).format(new Date(date)),
  };
}

const bold: CSSProperties = { fontFamily: CARD_FONT, fontWeight: 700 };

/** A Wrapped slide's image: its colour, the slide's name, the poster, Padelaso's logo at the foot. */
function WrappedFrame({
  context: { group, layout },
  color,
  seed,
  kicker,
  title,
  poster: { hero, headline, lines = [], rows = [], tagline, summary },
}: {
  context: Context;
  color: WrappedColor;
  /** The slide's place in the story, so neighbouring slides' gradients differ. */
  seed: number;
  kicker: string;
  title: string;
  poster: Poster;
}) {
  const { format, gap, text } = layout;
  const square = format !== "story";
  const shownRows = square && summary ? rows.filter((row) => row.reduced) : rows;
  // As big as fits on one line: a number or an emoji is huge, a word (a month, a name) shrinks
  // to the width (Geist Bold averages ~0.62 em a character), down to the headline's size.
  const width = layout.width - layout.padding * 2;
  const heroSize = hero
    ? Math.max(text.title * 1.2, Math.min(text.hero * (square ? (shownRows.length ? 1.4 : 2) : 2.6), Math.floor(width / ([...hero].length * 0.62))))
    : 0;
  const colors = { background: color.background, surface: color.background, primary: color.text, text: color.text, muted: color.text };
  const backdrop = ditherBackground({ width: layout.width, height: layout.height, back: color.background, front: color.front, cell: 8, seed: seed * 0.7 });
  return (
    <CardFrame layout={layout} group={group} subtitle={kicker} colors={colors} backdrop={backdrop}>
      <div style={{ display: "flex", flexDirection: "column", gap: gap * 0.5, minWidth: 0 }}>
        <div style={{ ...oneLine, ...bold, fontSize: text.small, letterSpacing: 2, textTransform: "uppercase" }}>{title}</div>
        {hero && <div style={{ ...oneLine, ...bold, fontSize: heroSize, lineHeight: 1.05, letterSpacing: -4 }}>{hero}</div>}
        {headline && <Wrap style={{ ...bold, fontSize: text.title * (square ? 1 : 1.15), lineHeight: 1.1 }}>{headline}</Wrap>}
        {lines.map((line, i) => (
          <Wrap key={i} style={{ fontSize: text.body, lineHeight: 1.25 }}>
            {line}
          </Wrap>
        ))}
        {!square && tagline && <Wrap style={{ fontSize: text.small, lineHeight: 1.3, marginTop: gap * 0.25 }}>{tagline}</Wrap>}
      </div>
      {shownRows.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: gap * 0.5, minWidth: 0 }}>
          {shownRows.map((row, i) => (
            <RowLine key={i} layout={layout} row={row} color={color} />
          ))}
        </div>
      )}
    </CardFrame>
  );
}

/** Text that wraps onto as many lines as it needs. */
function Wrap({ style, children }: { style: CSSProperties; children: ReactNode }) {
  return <div style={{ display: "flex", minWidth: 0, ...style }}>{children}</div>;
}

function RowLine({ layout, row, color }: { layout: CardLayout; row: Row; color: WrappedColor }) {
  const { text, icon, gap } = layout;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: gap * 0.5,
        padding: `${gap * 0.4}px ${gap * 0.6}px`,
        borderRadius: gap * 0.6,
        border: `4px solid ${color.text}`,
        // Solid, so small text never sits on the dithered grain.
        background: color.background,
        minWidth: 0,
      }}
    >
      {row.icon && <div style={{ display: "flex", flexShrink: 0, fontSize: icon * 0.8 }}>{row.icon}</div>}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        {row.label && <div style={{ ...oneLine, fontSize: text.small }}>{row.label}</div>}
        <div style={{ ...(row.names ? { display: "flex", lineHeight: 1.15 } : oneLine), ...bold, fontSize: text.body }}>{row.value}</div>
        {row.detail && <div style={{ ...oneLine, fontSize: text.small }}>{row.detail}</div>}
      </div>
    </div>
  );
}
