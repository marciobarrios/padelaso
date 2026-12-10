// The yearly Wrapped's share images (MAR-497): one per slide of the player's
// and the group's Wrapped (MAR-495), plus a final summary card for each. Same
// pipeline and base as the other cards (`CardFrame`), but each slide draws on
// its own bright colour from the Wrapped palette, the one its slide in the
// story uses (`@padelaso/domain/wrapped-palette`). The numbers come from
// `computePlayerWrapped` / `computeGroupWrapped` over the same data the story
// reads (`loadWrappedInput`). Each image repeats that slide: the same number
// in the lead, the same list, and the story's own lines.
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
 * the caller (RLS). Null for a group that isn't theirs. The story (MAR-496,
 * `loadWrappedStories`) reads it too, so its slides and these images show the
 * same numbers. From 1 January it's the group's stored final edition (MAR-498).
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
  return frozenWrappedInput(client, groupId, {
    year,
    timeZone: group.timezone,
    matches,
    events,
    votes,
    players: players.map(({ id, name, emoji }) => ({ id, name, emoji })),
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
function deletedPlayersOf(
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
    return playerWrappedImage({ context, wrapped, names: namesOf(input), emojis: emojisOf(input), slide });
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
    return groupWrappedImage({ context, wrapped, names: namesOf(input), emojis: emojisOf(input), slide, timeZone: input.timeZone });
  },
};

const namesOf = (input: WrappedInput) => new Map(input.players.map(({ id, name }) => [id, name]));
const emojisOf = (input: WrappedInput) =>
  new Map(input.players.flatMap(({ id, emoji }) => (emoji ? [[id, emoji] as const] : [])));

type Context = Pick<CardContext, "group" | "layout" | "locale" | "t" | "write">;

/** One item in a list: an emoji, what it is, the value, and an optional detail under it. */
interface Row {
  icon?: string;
  label?: string;
  value: string;
  detail?: string;
  /** The value holds several names (a pair, «A vs B»): it wraps instead of cutting, so none is lost. */
  names?: boolean;
  /** The label is a kicker, in capitals, as on the slide. */
  caps?: boolean;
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
  /** A line under the rows, on every size: the story's closing line. */
  closing?: string;
  /** A summary: the 1:1 card keeps only its `reduced` rows. */
  summary?: boolean;
}

// ---------- Player ----------

/** A player slide's image, or null when the Wrapped doesn't show that slide. A function, not a component: the route needs the null. */
export function playerWrappedImage({
  context,
  wrapped,
  names,
  emojis = new Map(),
  slide,
}: {
  context: Context;
  wrapped: PlayerWrapped;
  names: ReadonlyMap<PlayerId, string>;
  /** The player's emoji, so a name reads as on the slide («🏄 Ana»). */
  emojis?: ReadonlyMap<PlayerId, string>;
  slide: PlayerWrappedSlideId;
}) {
  const { t, write } = context;
  if (!wrapped.available) return null;
  const f = formats(context.locale);
  const story = "wrapped.story.player" as const;
  const name = (id: PlayerId) => {
    const text = names.get(id);
    if (!text) return t("wrapped.story.someone");
    const emoji = emojis.get(id);
    return emoji ? `${emoji} ${text}` : text;
  };
  const data = shownData<PlayerWrappedData>(wrapped.slides);
  const kicker = t("wrapped.card.playerKicker", { year: wrapped.year, edition: wrapped.edition });
  const frame = (title: string, poster: Poster | null) =>
    poster && <WrappedFrame context={context} color={playerSlideColor(slide)} seed={PLAYER_WRAPPED_SLIDES.indexOf(slide)} kicker={kicker} title={title} poster={poster} />;

  if (slide === "summary") return frame(t("wrapped.story.brand", { year: wrapped.year }), playerSummary(context, wrapped.year, name(wrapped.playerId), data, name, f));
  const shown = wrapped.slides.find((candidate) => candidate.id === slide);
  if (!shown?.shown || !shown.data) return null;
  const title = write(shown.title);

  switch (shown.id) {
    case "cover":
      return frame(title, {
        hero: String(shown.data.year),
        headline: t(`${story}.cover.headline`, { year: shown.data.year, name: name(wrapped.playerId) }),
        lines: [t(`${story}.cover.detail`)],
      });
    case "sets": {
      const { played, wins, losses, draws, winRate } = shown.data;
      return frame(title, {
        hero: f.number(played),
        headline: t(`${story}.sets.unit`, { played }),
        lines: [t(`${story}.sets.detail`, { wins, losses, draws })],
        closing: t(`${story}.sets.headline`, { rate: f.percent(winRate) }),
      });
    }
    case "calendar":
      return frame(title, calendarPoster(context, shown.data, "player", f));
    case "hours":
      return frame(title, hoursPoster(context, shown.data, "player", f));
    case "elo": {
      const { start, end, peak, low, comeback } = shown.data;
      return frame(title, {
        hero: f.number(peak),
        headline: t(`${story}.elo.unit`),
        lines: [t(`${story}.elo.detail`, { start, end, low })],
        closing: comeback
          ? t(`${story}.elo.comeback`, { gain: comeback.gain, from: comeback.from, sets: comeback.sets })
          : t(`${story}.elo.headline`),
      });
    }
    case "partner": {
      const { playerId, sets, wins, winRate } = shown.data;
      return frame(title, {
        hero: name(playerId),
        headline: t(`${story}.partner.unit`, { rate: f.percent(winRate) }),
        lines: [t(`${story}.partner.detail`, { wins, sets })],
        closing: t(`${story}.partner.headline`),
      });
    }
    case "rivals": {
      const { dominated, nemesis, mostPlayed } = shown.data;
      const rival = (key: "dominated" | "nemesis" | "mostPlayed", r: typeof dominated): Row[] =>
        r ? [{ caps: true, label: t(`${story}.rivals.${key}`), value: name(r.playerId), detail: t(`${story}.rivals.record`, { wins: r.wins, losses: r.losses, sets: r.sets }) }] : [];
      return frame(title, {
        headline: t(`${story}.rivals.headline`),
        rows: [...rival("dominated", dominated), ...rival("nemesis", nemesis), ...rival("mostPlayed", mostPlayed)],
      });
    }
    case "signature": {
      const event = getEventConfig(shown.data.type);
      return frame(title, {
        hero: f.number(shown.data.count),
        headline: write(event.label),
        closing: t(`${story}.signature.headline`, { count: shown.data.count }),
      });
    }
    case "archetype":
      return frame(title, {
        hero: shown.data.emoji,
        headline: write(shown.data.title),
        closing: t(`${story}.archetype.headline`, { count: shown.data.count }),
      });
    case "moments": {
      const { top, record } = shown.data;
      return frame(title, {
        rows: top.map(({ type, count }) => ({
          caps: true,
          label: t("wrapped.story.times", { count }),
          value: write(getEventConfig(type).label),
        })),
        closing: t(`${story}.moments.record`, { count: record.count, moment: write(getEventConfig(record.type).label) }),
      });
    }
  }
}

function playerSummary(
  { t, write }: Context,
  year: number,
  playerName: string,
  data: Partial<PlayerWrappedData>,
  name: (id: PlayerId) => string,
  f: Formats,
): Poster | null {
  const rows: Row[] = [];
  const label = (key: "sets" | "partner" | "nemesis" | "signature" | "archetype" | "hours") => t(`wrapped.story.player.summary.${key}`);
  if (data.sets) rows.push({ caps: true, label: label("sets"), value: `${f.number(data.sets.played)} · ${f.percent(data.sets.winRate)}`, reduced: true });
  if (data.partner) rows.push({ caps: true, label: label("partner"), value: name(data.partner.playerId), reduced: true });
  if (data.rivals?.nemesis) rows.push({ caps: true, label: label("nemesis"), value: name(data.rivals.nemesis.playerId), reduced: true });
  if (data.signature) rows.push({ caps: true, label: label("signature"), value: write(getEventConfig(data.signature.type).label), reduced: true });
  if (data.archetype) rows.push({ caps: true, label: label("archetype"), value: `${data.archetype.emoji} ${write(data.archetype.title)}`, reduced: true });
  if (data.hours) rows.push({ caps: true, label: label("hours"), value: write(data.hours.label), reduced: true });
  return rows.length ? { headline: t("wrapped.story.player.summary.title", { year, name: playerName }), rows, summary: true } : null;
}

// ---------- Group ----------

/** A group slide's image, or null when the Wrapped doesn't show that slide. */
export function groupWrappedImage({
  context,
  wrapped,
  names,
  emojis = new Map(),
  slide,
  timeZone,
}: {
  context: Context;
  wrapped: GroupWrapped;
  names: ReadonlyMap<PlayerId, string>;
  /** The player's emoji, so a pair reads as on the slide («🏄 Alberto»). */
  emojis?: ReadonlyMap<PlayerId, string>;
  slide: GroupWrappedSlideId;
  timeZone: string;
}) {
  const { t, write } = context;
  if (!wrapped.available) return null;
  const f = formats(context.locale);
  const story = "wrapped.story.group" as const;
  // Group slides never name a deleted player or one who opted out: the domain hands them over as null.
  const name = (id: PlayerId | null) => {
    if (id === null) return t("wrapped.story.someone");
    const text = names.get(id);
    if (!text) return t("wrapped.story.someone");
    const emoji = emojis.get(id);
    return emoji ? `${emoji} ${text}` : text;
  };
  const pairLine = (ids: readonly (PlayerId | null)[]) => write(joinNames(ids.map((id) => name(id))));
  const data = shownData<GroupWrappedData>(wrapped.slides);
  const kicker = t("wrapped.card.groupKicker", { year: wrapped.year, edition: wrapped.edition });
  const frame = (title: string, poster: Poster | null) =>
    poster && <WrappedFrame context={context} color={groupSlideColor(slide)} seed={GROUP_WRAPPED_SLIDES.indexOf(slide)} kicker={kicker} title={title} poster={poster} />;

  if (slide === "summary") {
    return frame(
      t("wrapped.story.brand", { year: wrapped.year }),
      groupSummary(context, wrapped.year, `${context.group.emoji} ${context.group.name}`, data, name, pairLine, f),
    );
  }
  const shown = wrapped.slides.find((candidate) => candidate.id === slide);
  if (!shown?.shown || !shown.data) return null;
  const title = write(shown.title);

  switch (shown.id) {
    case "totals": {
      const { sets, players, moments } = shown.data;
      return frame(title, {
        hero: f.number(sets),
        headline: t(`${story}.totals.unit`, { sets }),
        lines: [t(`${story}.totals.detail`, { players, moments })],
        closing: t(`${story}.totals.headline`, { group: `${context.group.emoji} ${context.group.name}` }),
      });
    }
    case "calendar":
      return frame(title, calendarPoster(context, shown.data, "group", f));
    case "hours":
      return frame(title, hoursPoster(context, shown.data, "group", f));
    case "epicSet": {
      const { moments, team1, team2, sets, date, highlights } = shown.data;
      return frame(title, {
        hero: f.number(moments),
        headline: t(`${story}.epicSet.unit`, { moments }),
        lines: [
          t(`${story}.epicSet.teams`, {
            first: pairLine(team1),
            second: pairLine(team2),
            score: sets.map((set) => `${set.team1Score}–${set.team2Score}`).join(", "),
          }),
          f.day(date, timeZone),
        ],
        // Nobody named for a mistake (MAR-496). Same lines the slide lists.
        rows: highlights.filter(({ type }) => namesWhoDidIt(type)).map(({ type, playerId, count }) => ({
          names: true,
          value: `${write(getEventConfig(type).label)} × ${count} · ${name(playerId)}`,
        })),
        closing: t(`${story}.epicSet.headline`),
      });
    }
    case "awards": {
      const { faithful, showman, mvp, goldenPair } = shown.data;
      const award = (key: "faithful" | "showman" | "mvp" | "goldenPair") => t(`${story}.awards.${key}`);
      return frame(title, {
        rows: [
          ...(faithful ? [{ caps: true, label: award("faithful"), value: name(faithful.playerId), detail: t(`${story}.awards.faithfulNote`, { sets: faithful.sets }) }] : []),
          ...(showman ? [{ caps: true, label: award("showman"), value: name(showman.playerId), detail: t(`${story}.awards.showmanNote`, { moments: showman.moments }) }] : []),
          ...(mvp ? [{ caps: true, label: award("mvp"), value: name(mvp.playerId), detail: t(`${story}.awards.mvpNote`, { votes: mvp.votes }) }] : []),
          ...(goldenPair
            ? [{ caps: true, label: award("goldenPair"), value: pairLine(goldenPair.players), names: true, detail: t(`${story}.pairs.record`, { rate: f.percent(goldenPair.winRate), sets: goldenPair.sets }) }]
            : []),
        ],
      });
    }
    case "champions":
      return frame(title, {
        headline: t(`${story}.champions.headline`),
        rows: shown.data.map(({ quarter, playerIds, points }) => ({
          caps: true,
          label: t(`${story}.champions.quarter`, { quarter: String(quarter) }),
          value: playerIds.map((id) => name(id)).join(" · "),
          names: true,
          detail: t(`${story}.champions.points`, { points }),
        })),
      });
    case "moments":
      // The slide lists the year's moments as equals. The group's totals for every
      // moment, but only a good one names who did it most (MAR-496).
      return frame(title, {
        rows: shown.data.slice(0, 4).map((moment) => ({
          caps: true,
          label: t("wrapped.story.times", { count: moment.total }),
          value: write(getEventConfig(moment.type).label),
          detail: namesWhoDidIt(moment.type)
            ? t(`${story}.moments.record`, { name: name(moment.record.playerId), count: moment.record.count })
            : undefined,
        })),
      });
    case "rivalries": {
      const top = shown.data.mostRepeated;
      const versus = (players: readonly (PlayerId | null)[]) =>
        t(`${story}.rivalries.versus`, { first: name(players[0]), second: name(players[1]) });
      return frame(title, {
        hero: `${top.wins[0]}–${top.wins[1]}`,
        headline: versus(top.players),
        lines: [t(`${story}.rivalries.headline`, { sets: top.sets })],
        rows: shown.data.top.slice(1).map((rivalry) => ({
          caps: true,
          names: true,
          label: t(`${story}.rivalries.sets`, { sets: rivalry.sets }),
          value: versus(rivalry.players),
          detail: `${rivalry.wins[0]}–${rivalry.wins[1]}`,
        })),
      });
    }
    case "topPairs":
    case "horrorPairs": {
      const key = shown.id;
      return frame(title, {
        headline: t(`${story}.${key}.headline`),
        closing: key === "horrorPairs" ? t(`${story}.horrorPairs.detail`) : undefined,
        rows: shown.data.map((p) => ({
          label: t(`${story}.pairs.record`, { rate: f.percent(p.winRate), sets: p.sets }),
          caps: true,
          value: pairLine(p.players),
          names: true,
          detail: `${p.wins}–${p.losses}`,
        })),
      });
    }
  }
}

function groupSummary(
  { t, write }: Context,
  year: number,
  groupName: string,
  data: Partial<GroupWrappedData>,
  name: (id: PlayerId | null) => string,
  pair: (ids: readonly (PlayerId | null)[]) => string,
  f: Formats,
): Poster | null {
  const rows: Row[] = [];
  const label = (key: "sets" | "hours" | "rivalry") => t(`wrapped.story.group.summary.${key}`);
  const award = (key: "faithful" | "goldenPair") => t(`wrapped.story.group.awards.${key}`);
  if (data.totals) rows.push({ caps: true, label: label("sets"), value: f.number(data.totals.sets), reduced: true });
  if (data.hours) rows.push({ caps: true, label: label("hours"), value: write(data.hours.label), reduced: true });
  if (data.awards?.faithful) rows.push({ caps: true, label: award("faithful"), value: name(data.awards.faithful.playerId), reduced: true });
  if (data.awards?.goldenPair) rows.push({ caps: true, label: award("goldenPair"), value: pair(data.awards.goldenPair.players), names: true, reduced: true });
  const rivalry = data.rivalries?.mostRepeated;
  if (rivalry) {
    rows.push({
      caps: true,
      label: label("rivalry"),
      names: true,
      reduced: true,
      value: t("wrapped.story.group.rivalries.versus", { first: name(rivalry.players[0]), second: name(rivalry.players[1]) }),
    });
  }
  return rows.length ? { headline: t("wrapped.story.group.summary.title", { year, group: groupName }), rows, summary: true } : null;
}

// ---------- Shared ----------

/** The data of every slide the Wrapped shows, by slide id. */
function shownData<D>(slides: readonly { id: string; shown: boolean; data: unknown }[]): Partial<D> {
  return Object.fromEntries(slides.filter((s) => s.shown && s.data !== null).map((s) => [s.id, s.data])) as Partial<D>;
}

function calendarPoster({ t }: Context, data: PlayerWrappedData["calendar"], scope: "player" | "group", f: Formats): Poster {
  return {
    hero: f.month(data.month.month),
    headline: t(`wrapped.story.${scope}.calendar.month`, { sets: data.month.sets }),
    lines: [
      t(`wrapped.story.${scope}.calendar.weekday`, { weekday: String(data.weekday.weekday) }),
      t(`wrapped.story.${scope}.calendar.weekdayDetail`, { sets: data.weekday.sets }),
    ],
  };
}

function hoursPoster({ t }: Context, data: PlayerWrappedData["hours"], scope: "player" | "group", f: Formats): Poster {
  return {
    hero: `≈ ${f.number(data.hours)}`,
    headline: t("wrapped.story.hoursUnit", { hours: data.hours }),
    lines: [t("wrapped.story.hoursDetail", { days: data.days })],
    closing: t(`wrapped.story.${scope}.hours.headline`),
  };
}

type Formats = ReturnType<typeof formats>;

function formats(locale: Locale) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const month = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
  return {
    number: (value: number) => number.format(value),
    percent: (value: number) => percent.format(value),
    month: (month1to12: number) => month.format(Date.UTC(2026, month1to12 - 1, 1)),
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
  poster: { hero, headline, lines = [], rows = [], tagline, closing, summary },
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
      {closing && <Wrap style={{ fontSize: text.small, lineHeight: 1.3 }}>{closing}</Wrap>}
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
        {row.label && (
          <div style={{ ...oneLine, fontSize: text.small, ...(row.caps ? { ...bold, textTransform: "uppercase", letterSpacing: 1 } : {}) }}>{row.label}</div>
        )}
        <div style={{ ...(row.names ? { display: "flex", lineHeight: 1.15 } : oneLine), ...bold, fontSize: text.body }}>{row.value}</div>
        {row.detail && <div style={{ ...oneLine, fontSize: text.small }}>{row.detail}</div>}
      </div>
    </div>
  );
}
