"use client";

import type { ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { getEventConfig } from "@padelaso/domain/events";
import { messageKeyOf, type Message } from "@padelaso/domain/message";
import type { MatchEventType, Player } from "@padelaso/domain/types";
import type {
  GroupWrapped,
  GroupWrappedData,
  PlayerRival,
  PlayerWrapped,
  PlayerWrappedData,
  WrappedPair,
  WrappedRivalry,
} from "@padelaso/domain/wrapped";
import { WRAPPED_RULES } from "@padelaso/domain/wrapped";
import { groupSlideColor, playerSlideColor, type GroupWrappedSlideId, type PlayerWrappedSlideId } from "@padelaso/domain/wrapped-palette";
import { useMessage } from "@/i18n/message";
import type { StorySlide } from "./wrapped-story";

// ---------- Building blocks ----------

/** The line above the hero: what the slide is about. */
function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-base font-bold uppercase tracking-wide">{children}</p>;
}

/** The slide's one big number or word. */
function Hero({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return (
    <p className={small ? "my-2 text-5xl font-black leading-none break-words" : "my-2 text-[5.5rem] font-black leading-[0.9] tracking-tight tabular-nums break-words"}>
      {children}
    </p>
  );
}

/** What the hero counts, right under it. */
function Unit({ children }: { children: ReactNode }) {
  return <p className="text-2xl font-extrabold leading-tight">{children}</p>;
}

/** The hook: a short, funny headline. */
function Headline({ children }: { children: ReactNode }) {
  return <h2 className="mt-6 text-3xl font-black leading-tight text-balance">{children}</h2>;
}

function Detail({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-lg font-semibold leading-snug">{children}</p>;
}

/** Rows of label and value, for awards, rivals and lists. */
function Rows({ rows }: { rows: { key: string; label: ReactNode; value: ReactNode; note?: ReactNode }[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {rows.map((row) => (
        // Solid, so small text never sits on the dithered grain.
        <li key={row.key} className="rounded-2xl border-[3px] border-[var(--story-fg)] bg-[var(--story-bg)] px-4 py-2.5">
          <p className="text-sm font-bold uppercase tracking-wide">{row.label}</p>
          <p className="text-2xl font-black leading-tight break-words">{row.value}</p>
          {row.note && <p className="text-base font-semibold">{row.note}</p>}
        </li>
      ))}
    </ul>
  );
}

// ---------- Shared helpers ----------

export interface WrappedPeople {
  /** Live players by id. Missing ids (deleted) and null (opted out) read as «Alguien». */
  byId: ReadonlyMap<string, Pick<Player, "name" | "emoji">>;
}

function useNames(people: WrappedPeople) {
  const t = useTranslations("wrapped.story");
  const name = (id: string | null) => {
    const player = id ? people.byId.get(id) : undefined;
    return player ? `${player.emoji} ${player.name}` : t("someone");
  };
  const pair = (ids: readonly (string | null)[]) => t("pair", { first: name(ids[0] ?? null), second: name(ids[1] ?? null) });
  return { name, pair };
}

function useFormat() {
  const format = useFormatter();
  const tEvents = useTranslations("events.types");
  return {
    percent: (rate: number) => format.number(rate, { style: "percent", maximumFractionDigits: 0 }),
    number: (value: number) => format.number(value, { maximumFractionDigits: 1 }),
    month: (month: number) => format.dateTime(new Date(Date.UTC(2026, month - 1, 15)), { month: "long", timeZone: "UTC" }),
    date: (date: string | Date) => format.dateTime(new Date(date), { day: "numeric", month: "long" }),
    event: (type: MatchEventType) => tEvents(messageKeyOf(type) as Parameters<typeof tEvents>[0]),
  };
}

const record = (wins: number, losses: number) => `${wins}–${losses}`;

// ---------- Player ----------

type PlayerSlideData = { [K in keyof PlayerWrappedData]: { id: K; data: PlayerWrappedData[K] } }[keyof PlayerWrappedData];

/** The player's slides with data, in the domain's order, then the summary. */
export function usePlayerSlides(wrapped: PlayerWrapped, me: Pick<Player, "name" | "emoji">, people: WrappedPeople): (StorySlide & { id: PlayerWrappedSlideId })[] {
  const t = useTranslations("wrapped.story.player");
  const story = useTranslations("wrapped.story");
  const m = useMessage();
  const f = useFormat();
  const { name } = useNames(people);
  const color = playerSlideColor;

  const rival = (label: string, value: PlayerRival | null) =>
    value ? [{ key: label, label: t(`rivals.${label}` as "rivals.dominated"), value: name(value.playerId), note: t("rivals.record", { wins: value.wins, losses: value.losses, sets: value.sets }) }] : [];

  const render = (slide: PlayerSlideData): ReactNode => {
    switch (slide.id) {
      case "cover":
        return (
          <>
            <Hero>{slide.data.year}</Hero>
            <Headline>{t("cover.headline", { year: slide.data.year, name: `${me.emoji} ${me.name}` })}</Headline>
            <Detail>{t("cover.detail")}</Detail>
          </>
        );
      case "sets":
        return (
          <>
            <Hero>{slide.data.played}</Hero>
            <Unit>{t("sets.unit", { played: slide.data.played })}</Unit>
            <Detail>{t("sets.detail", { wins: slide.data.wins, losses: slide.data.losses, draws: slide.data.draws })}</Detail>
            <Headline>{t("sets.headline", { rate: f.percent(slide.data.winRate) })}</Headline>
          </>
        );
      case "calendar":
        return (
          <>
            <Hero small>{f.month(slide.data.month.month)}</Hero>
            <Unit>{t("calendar.month", { sets: slide.data.month.sets })}</Unit>
            <Headline>{t("calendar.weekday", { weekday: String(slide.data.weekday.weekday) })}</Headline>
            <Detail>{t("calendar.weekdayDetail", { sets: slide.data.weekday.sets })}</Detail>
          </>
        );
      case "elo":
        return (
          <>
            <Hero>{slide.data.peak}</Hero>
            <Unit>{t("elo.unit")}</Unit>
            <Detail>{t("elo.detail", { start: slide.data.start, end: slide.data.end, low: slide.data.low })}</Detail>
            <Headline>
              {slide.data.comeback
                ? t("elo.comeback", { gain: slide.data.comeback.gain, from: slide.data.comeback.from, sets: slide.data.comeback.sets })
                : t("elo.headline")}
            </Headline>
          </>
        );
      case "partner":
        return (
          <>
            <Hero small>{name(slide.data.playerId)}</Hero>
            <Unit>{t("partner.unit", { rate: f.percent(slide.data.winRate) })}</Unit>
            <Detail>{t("partner.detail", { wins: slide.data.wins, sets: slide.data.sets })}</Detail>
            <Headline>{t("partner.headline")}</Headline>
          </>
        );
      case "rivals":
        return (
          <>
            <Headline>{t("rivals.headline")}</Headline>
            <Rows rows={[...rival("dominated", slide.data.dominated), ...rival("nemesis", slide.data.nemesis), ...rival("mostPlayed", slide.data.mostPlayed)]} />
          </>
        );
      case "signature":
        return (
          <>
            <Hero>{slide.data.count}</Hero>
            <Unit>{f.event(slide.data.type)}</Unit>
            <Headline>{t("signature.headline", { count: slide.data.count })}</Headline>
          </>
        );
      case "archetype":
        return (
          <>
            <Hero>
              <span aria-hidden="true">{slide.data.emoji}</span>
            </Hero>
            <Unit>{m(slide.data.title)}</Unit>
            <Headline>{t("archetype.headline", { count: slide.data.count })}</Headline>
          </>
        );
      case "hours":
        return (
          <>
            <Hero>≈ {f.number(slide.data.hours)}</Hero>
            <Unit>{story("hoursUnit", { hours: slide.data.hours })}</Unit>
            <Detail>{story("hoursDetail", { days: slide.data.days })}</Detail>
            <Headline>{t("hours.headline")}</Headline>
          </>
        );
      case "moments":
        return (
          <>
            <Rows
              rows={slide.data.top.map((moment) => ({
                key: moment.type,
                label: story("times", { count: moment.count }),
                value: f.event(moment.type),
              }))}
            />
            <Headline>{t("moments.record", { count: slide.data.record.count, moment: f.event(slide.data.record.type) })}</Headline>
          </>
        );
    }
  };

  const shown = wrapped.slides.filter((slide) => slide.shown && slide.data !== null) as unknown as (PlayerSlideData & { title: Message })[];
  const data = Object.fromEntries(shown.map((slide) => [slide.id, slide.data])) as Partial<PlayerWrappedData>;
  const summaryRows = [
    data.sets && { key: "sets", label: t("summary.sets"), value: `${data.sets.played} · ${f.percent(data.sets.winRate)}` },
    data.partner && { key: "partner", label: t("summary.partner"), value: name(data.partner.playerId) },
    data.rivals?.nemesis && { key: "nemesis", label: t("summary.nemesis"), value: name(data.rivals.nemesis.playerId) },
    data.signature && { key: "signature", label: t("summary.signature"), value: f.event(data.signature.type) },
    data.archetype && { key: "archetype", label: t("summary.archetype"), value: `${data.archetype.emoji} ${m(data.archetype.title)}` },
    data.hours && { key: "hours", label: t("summary.hours"), value: m(data.hours.label) },
  ].filter((row) => !!row);

  return [
    ...shown.map((slide) => ({ key: `player-${slide.id}`, id: slide.id, color: color(slide.id), content: (
        <>
          <Kicker>{m(slide.title)}</Kicker>
          {render(slide)}
        </>
      ) })),
    {
      key: "player-summary",
      id: "summary" as const,
      color: color("summary"),
      content: (
        <>
          <Kicker>{story("brand", { year: wrapped.year })}</Kicker>
          <Headline>{t("summary.title", { year: wrapped.year, name: `${me.emoji} ${me.name}` })}</Headline>
          <Rows rows={summaryRows} />
        </>
      ),
    },
  ];
}

// ---------- Group ----------

type GroupSlideData = { [K in keyof GroupWrappedData]: { id: K; data: GroupWrappedData[K] } }[keyof GroupWrappedData];

/** How many moment types the group's «Momentazos del año» lists. */
const GROUP_MOMENTS = 4;

/** Fun events that are still one person's mistake. */
const FUN_MISTAKES: ReadonlySet<MatchEventType> = new Set(["raquetazo_companero", "tocaste_techo"]);

/** Group slides never name one person for a mistake. */
const notAMistake = ({ type }: { type: MatchEventType }) =>
  getEventConfig(type).sentiment !== "negative" && !FUN_MISTAKES.has(type);

/** The group's slides with data, in the domain's order, then the summary. */
export function useGroupSlides(wrapped: GroupWrapped, group: { name: string; emoji: string }, people: WrappedPeople): (StorySlide & { id: GroupWrappedSlideId })[] {
  const t = useTranslations("wrapped.story.group");
  const story = useTranslations("wrapped.story");
  const m = useMessage();
  const f = useFormat();
  const { name, pair } = useNames(people);
  const color = groupSlideColor;

  const pairRows = (pairs: WrappedPair[]) =>
    pairs.map((p) => ({
      key: p.players.join(":"),
      label: t("pairs.record", { rate: f.percent(p.winRate), sets: p.sets }),
      value: pair(p.players),
      note: record(p.wins, p.losses),
    }));
  const rivalryRow = (r: WrappedRivalry) => ({
    key: r.players.join(":"),
    label: t("rivalries.sets", { sets: r.sets }),
    value: t("rivalries.versus", { first: name(r.players[0]), second: name(r.players[1]) }),
    note: record(r.wins[0], r.wins[1]),
  });

  const render = (slide: GroupSlideData): ReactNode => {
    switch (slide.id) {
      case "totals":
        return (
          <>
            <Hero>{slide.data.sets}</Hero>
            <Unit>{t("totals.unit", { sets: slide.data.sets })}</Unit>
            <Detail>{t("totals.detail", { players: slide.data.players, moments: slide.data.moments })}</Detail>
            <Headline>{t("totals.headline", { group: `${group.emoji} ${group.name}` })}</Headline>
          </>
        );
      case "calendar":
        return (
          <>
            <Hero small>{f.month(slide.data.month.month)}</Hero>
            <Unit>{t("calendar.month", { sets: slide.data.month.sets })}</Unit>
            <Headline>{t("calendar.weekday", { weekday: String(slide.data.weekday.weekday) })}</Headline>
            <Detail>{t("calendar.weekdayDetail", { sets: slide.data.weekday.sets })}</Detail>
          </>
        );
      case "epicSet":
        return (
          <>
            <Hero>{slide.data.moments}</Hero>
            <Unit>{t("epicSet.unit", { moments: slide.data.moments })}</Unit>
            <Detail>
              {t("epicSet.teams", {
                first: pair(slide.data.team1),
                second: pair(slide.data.team2),
                score: slide.data.sets.map((set) => `${set.team1Score}–${set.team2Score}`).join(", "),
              })}
            </Detail>
            <Detail>{f.date(slide.data.date)}</Detail>
            {slide.data.highlights.some(notAMistake) && (
              <ul className="mt-3 space-y-1 text-lg font-bold leading-snug">
                {slide.data.highlights.filter(notAMistake).map((highlight, index) => (
                  <li key={`${index}:${highlight.type}`}>
                    {f.event(highlight.type)} × {highlight.count} · {name(highlight.playerId)}
                  </li>
                ))}
              </ul>
            )}
            <Headline>{t("epicSet.headline")}</Headline>
          </>
        );
      case "awards": {
        const { faithful, showman, mvp, goldenPair } = slide.data;
        return (
          <>
            <Rows
              rows={[
                faithful && { key: "faithful", label: t("awards.faithful"), value: name(faithful.playerId), note: t("awards.faithfulNote", { sets: faithful.sets }) },
                showman && { key: "showman", label: t("awards.showman"), value: name(showman.playerId), note: t("awards.showmanNote", { moments: showman.moments }) },
                mvp && { key: "mvp", label: t("awards.mvp"), value: name(mvp.playerId), note: t("awards.mvpNote", { votes: mvp.votes }) },
                goldenPair && { key: "goldenPair", label: t("awards.goldenPair"), value: pair(goldenPair.players), note: t("pairs.record", { rate: f.percent(goldenPair.winRate), sets: goldenPair.sets }) },
              ].filter((row) => !!row)}
            />
          </>
        );
      }
      case "champions":
        return (
          <>
            <Headline>{t("champions.headline")}</Headline>
            <Rows
              rows={slide.data.map((quarter) => ({
                key: quarter.season,
                label: t("champions.quarter", { quarter: String(quarter.quarter) }),
                value: quarter.playerIds.map((id) => name(id)).join(" · "),
                note: t("champions.points", { points: quarter.points }),
              }))}
            />
          </>
        );
      case "hours":
        return (
          <>
            <Hero>≈ {f.number(slide.data.hours)}</Hero>
            <Unit>{story("hoursUnit", { hours: slide.data.hours })}</Unit>
            <Detail>{story("hoursDetail", { days: slide.data.days })}</Detail>
            <Headline>{t("hours.headline")}</Headline>
          </>
        );
      case "moments":
        return (
          <>
            <Rows
              rows={slide.data.slice(0, GROUP_MOMENTS).map((moment) => ({
                key: moment.type,
                label: story("times", { count: moment.total }),
                value: f.event(moment.type),
                // The group's totals for every moment, but only a good one names who did it most.
                note: notAMistake(moment)
                  ? t("moments.record", { name: name(moment.record.playerId), count: moment.record.count })
                  : undefined,
              }))}
            />
          </>
        );
      case "rivalries": {
        const top = slide.data.mostRepeated;
        return (
          <>
            <Hero>{record(top.wins[0], top.wins[1])}</Hero>
            <Unit>{t("rivalries.versus", { first: name(top.players[0]), second: name(top.players[1]) })}</Unit>
            <Headline>{t("rivalries.headline", { sets: top.sets })}</Headline>
            {slide.data.top.length > 1 && <Rows rows={slide.data.top.slice(1).map(rivalryRow)} />}
          </>
        );
      }
      case "topPairs":
        return (
          <>
            <Headline>{t("topPairs.headline")}</Headline>
            <Rows rows={pairRows(slide.data)} />
          </>
        );
      case "horrorPairs":
        return (
          <>
            <Headline>{t("horrorPairs.headline")}</Headline>
            <Rows rows={pairRows(slide.data)} />
            <Detail>{t("horrorPairs.detail")}</Detail>
          </>
        );
    }
  };

  const shown = wrapped.slides.filter((slide) => slide.shown && slide.data !== null) as unknown as (GroupSlideData & { title: Message })[];
  const data = Object.fromEntries(shown.map((slide) => [slide.id, slide.data])) as Partial<GroupWrappedData>;
  const summaryRows = [
    data.totals && { key: "sets", label: t("summary.sets"), value: data.totals.sets },
    data.hours && { key: "hours", label: t("summary.hours"), value: m(data.hours.label) },
    data.awards?.faithful && { key: "faithful", label: t("awards.faithful"), value: name(data.awards.faithful.playerId) },
    data.awards?.goldenPair && { key: "goldenPair", label: t("awards.goldenPair"), value: pair(data.awards.goldenPair.players) },
    data.rivalries && {
      key: "rivalry",
      label: t("summary.rivalry"),
      value: t("rivalries.versus", { first: name(data.rivalries.mostRepeated.players[0]), second: name(data.rivalries.mostRepeated.players[1]) }),
    },
  ].filter((row) => !!row);

  return [
    ...shown.map((slide) => ({ key: `group-${slide.id}`, id: slide.id, color: color(slide.id), content: (
        <>
          <Kicker>{m(slide.title)}</Kicker>
          {render(slide)}
        </>
      ) })),
    {
      key: "group-summary",
      id: "summary" as const,
      color: color("summary"),
      content: (
        <>
          <Kicker>{story("brand", { year: wrapped.year })}</Kicker>
          <Headline>{t("summary.title", { year: wrapped.year, group: `${group.emoji} ${group.name}` })}</Headline>
          <Rows rows={summaryRows} />
        </>
      ),
    },
  ];
}

// ---------- Not enough sets yet ----------

/** «Tu año empieza ahora»: below the minimum, a kind slide instead of an empty story. */
export function NotYet({ scope, sets }: { scope: "player" | "group"; sets: number }) {
  const t = useTranslations("wrapped.story.notYet");
  return (
    <>
      <Hero small>{t("title")}</Hero>
      <Detail>
        {scope === "player"
          ? t("player", { missing: Math.max(1, WRAPPED_RULES.minPlayerSets - sets) })
          : t("group", { sets: WRAPPED_RULES.minGroupSets, players: WRAPPED_RULES.minGroupPlayers })}
      </Detail>
    </>
  );
}
