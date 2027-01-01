// The player card as an image (MAR-478): the collectible «cromo» from the
// player page and the Stats dialog (`components/players/player-trading-card.tsx`),
// with the same numbers, plus the player's Nivel Elo, their place in the live
// season and the fun awards they've earned.

import type { CSSProperties, ReactNode } from "react";
import { z } from "zod";
import { listGroupMatchEvents, listGroupPlayers, listMatches, getGroupCompetition, getMemberGroupSettings } from "@padelaso/data/queries";
import type { GroupElo } from "@padelaso/domain/elo";
import { calibrationBadge, shownElo } from "@padelaso/domain/elo-display";
import { FUN_AWARD_CONFIGS } from "@padelaso/domain/events";
import { calculatePlayerCardStats } from "@padelaso/domain/player-card";
import { ordinal, seasonName } from "@padelaso/domain/season-copy";
import { currentSeasonStandings, type GroupSeason } from "@padelaso/domain/season-lifecycle";
import type { SeasonStanding } from "@padelaso/domain/seasons";
import {
  computeFunAwards,
  getCountedMatches,
  filterEventsToMatches,
  matchesInPeriod,
  STATS_PERIOD,
} from "@padelaso/domain/stats";
import type { Match, MatchEvent } from "@padelaso/domain/types";
import type { WriteMessage } from "@padelaso/i18n/message";
import type { CardDefinition, CardTranslator } from "./card-route";
import { CardFrame, CardPanel, MomentChip, MomentChips, PodiumMedal, display, inkBox, kicker, oneLine } from "./components";
import { CARD_COLORS, CARD_FONT, type CardLayout } from "./theme";

/** The cromo's green tints on the surface colour, as on screen (`bg-primary/10`, `border-primary/40`). */
const CROMO = { band: CARD_COLORS.gold, line: CARD_COLORS.border, court: CARD_COLORS.primary, courtLine: "rgba(255,255,255,0.55)" } as const;

/** At most this many fun awards on the card, most earned first. */
const MAX_FUN_AWARDS = 3;

/** What the player card shows, read from the group's data. */
export interface PlayerCardData {
  player: { id: string; name: string; emoji: string };
  /** The group's matches and events; the card keeps those of `period`. */
  matches: Match[];
  events: MatchEvent[];
  /** `all`, a year such as `2026`, or a season such as `2026-Q4`. */
  period: string;
  /** The group's time zone, for a year or a season. */
  timeZone: string;
  /** Null when the group's ratings couldn't be read. */
  elo: GroupElo | null;
  /** The live season's standings, or null when seasons are off or none is live. */
  season: readonly SeasonStanding[] | null;
}

export const playerCard: CardDefinition<{ player: string; period: string }> = {
  name: "player",
  params: z.object({
    player: z.uuid(),
    period: z.string().regex(STATS_PERIOD).default("all"),
  }),
  async render(context, { player: playerId, period }) {
    const { client, group } = context;
    const [players, matches, events, competition, settings] = await Promise.all([
      listGroupPlayers(client, group.id),
      listMatches(client, group.id),
      listGroupMatchEvents(client, group.id),
      getGroupCompetition(client, group.id),
      period === "all" ? null : getMemberGroupSettings(client, group.id),
    ]);
    const player = players.find((candidate) => candidate.id === playerId);
    if (!player) return null;
    if (period !== "all" && !settings) return null;
    const found = competition.status === "found" ? competition : null;
    const live = found && currentSeasonStandings(found.seasons, found.standings);
    return playerCardImage(context, {
      player,
      matches,
      events,
      period,
      timeZone: settings?.timezone ?? "",
      elo: found?.elo ?? null,
      season: live ? live.standings : null,
    });
  },
};

/** The card for `data`, in `layout`'s size and the reader's language. */
export function playerCardImage(
  { group, layout, t, write }: { group: { name: string; emoji: string }; layout: CardLayout; t: CardTranslator; write: WriteMessage },
  { player, matches, events, period, timeZone, elo, season }: PlayerCardData,
) {
  // The same period and numbers as the cromo on screen.
  const periodMatches = matchesInPeriod(getCountedMatches(matches), period, timeZone);
  const periodEvents = filterEventsToMatches(events, periodMatches);
  const { results, aciertos, fallos, espectaculo, signature } = calculatePlayerCardStats(
    player.id,
    periodMatches,
    periodEvents,
  );
  const rating = elo?.ratings.find((r) => r.playerId === player.id);
  const standing = season?.find((s) => s.playerId === player.id);
  // Only the 9:16 card has room for them.
  const ownEvents = periodEvents.filter((event) => event.playerId === player.id);
  const funAwards = (layout.format === "story" ? computeFunAwards(ownEvents, FUN_AWARD_CONFIGS) : [])
    .flatMap((award) => {
      const count = award.leaders.find((leader) => leader.playerId === player.id)?.count ?? 0;
      return count > 0 ? [{ award, count }] : [];
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_FUN_AWARDS);

  const subtitle = period === "all"
    ? t("stats.period.all")
    : period.length === 4
      ? period
      : write(seasonName({ year: Number(period.slice(0, 4)), quarter: Number(period.slice(6)) as GroupSeason["quarter"] }));
  const wide = layout.direction === "row";
  const { text, gap } = layout;
  const line = layout.format === "story" ? 6 : 5;
  const avatar = wide ? text.hero * 2 : ART_HEIGHT[layout.format] * 0.72;

  const band = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap,
        padding: `${gap * 0.5}px ${gap}px`,
        background: CROMO.band,
        borderBottom: `${line}px solid ${CROMO.line}`,
      }}
    >
      <div style={{ ...oneLine, ...display, flex: 1, fontSize: text.title }}>{player.name}</div>
      <div style={{ display: "flex", flexShrink: 0, ...kicker, fontSize: text.small * 0.75, color: CARD_COLORS.text }}>
        {t("players.card.sport")}
      </div>
    </div>
  );

  const art = (
    <div
      style={{
        display: "flex",
        position: "relative",
        alignItems: "center",
        justifyContent: "center",
        ...(wide ? { flex: 1 } : { height: ART_HEIGHT[layout.format] }),
        background: CROMO.court,
      }}
    >
      {/* The court, as on the cromo. */}
      <div style={{ position: "absolute", top: gap, left: gap, right: gap, bottom: gap, display: "flex", border: `3px solid ${CROMO.courtLine}` }} />
      <div style={{ position: "absolute", top: "50%", left: gap, right: gap, display: "flex", borderTop: `3px solid ${CROMO.courtLine}` }} />
      <div style={{ position: "absolute", left: "50%", top: gap, bottom: gap, display: "flex", borderLeft: `3px solid ${CROMO.courtLine}` }} />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: avatar,
          height: avatar,
          borderRadius: avatar,
          background: CARD_COLORS.mint,
          border: `${line}px solid ${CARD_COLORS.border}`,
          fontSize: avatar * 0.6,
        }}
      >
        {player.emoji}
      </div>
    </div>
  );

  const numbers = (
    <div style={{ display: "flex", gap: gap * 0.5 }}>
      <Figure layout={layout} value={String(results.matches)} label={t("players.cardImage.matches")} />
      <Figure layout={layout} value={String(results.wins)} label={t("players.cardImage.wins")} />
      <Figure
        layout={layout}
        value={`${Math.round(results.winRate * 100)}%`}
        label={t("players.cardImage.winRate")}
        accent
      />
    </div>
  );

  const attributes = (
    <div style={{ display: "flex", gap: gap * 0.5 }}>
      <Figure layout={layout} emoji="🎯" value={String(aciertos)} label={t("players.card.aciertos")} />
      <Figure layout={layout} emoji="🫠" value={String(fallos)} label={t("players.card.fallos")} />
      <Figure layout={layout} emoji="✨" value={String(espectaculo)} label={t("players.card.espectaculo")} />
    </div>
  );

  const signatureLine = (
    <Line layout={layout} label={t("players.card.signature")}>
      {signature ? (
        <div style={{ display: "flex", alignItems: "center", gap: gap * 0.4, minWidth: 0, padding: `${gap * 0.3}px ${gap * 0.5}px`, borderRadius: gap * 0.6, background: "#fff6c2" }}>
          <span style={{ fontSize: layout.icon * 0.8 }}>{signature.event.emoji}</span>
          <span style={{ ...oneLine, ...bold, flex: 1, fontSize: text.body }}>{write(signature.event.label)}</span>
          <span style={{ ...kicker, fontSize: text.small, flexShrink: 0, padding: `${text.small * 0.15}px ${text.small * 0.5}px`, borderRadius: 999, background: CARD_COLORS.surface }}>{`×${signature.count}`}</span>
        </div>
      ) : (
        <span style={{ ...oneLine, fontSize: text.body, color: CARD_COLORS.muted }}>{t("players.cardImage.noSignature")}</span>
      )}
    </Line>
  );

  // Nivel Elo and the live season. A place in the season shows only on the
  // podium (a medal); anyone else gets their points, so no low place stands out.
  const level = (rating || standing) && (
    <div style={{ display: "flex", gap: gap * 0.5 }}>
      {rating && (
        <Line layout={layout} label={t("elo.title")} style={{ flex: 1 }}>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <span style={{ ...bold, fontSize: text.body }}>{String(shownElo(rating.rating))}</span>
            {rating.provisional && (
              <span style={{ fontSize: text.small, lineHeight: 1.15, color: CARD_COLORS.muted }}>{write(calibrationBadge(rating.matches))}</span>
            )}
          </div>
        </Line>
      )}
      {standing && (
        <Line layout={layout} label={t("players.card.thisSeason")} style={{ flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: gap * 0.4 }}>
            {standing.rank <= 3 && <PodiumMedal layout={layout} place={standing.rank as 1 | 2 | 3} size={layout.icon * 0.8} />}
            <span style={{ ...bold, fontSize: text.body }}>
              {standing.rank <= 3
                ? `${write(ordinal(standing.rank))} · ${standing.points} ${t("seasons.pointsUnit")}`
                : `${standing.points} ${t("seasons.pointsUnit")}`}
            </span>
          </div>
        </Line>
      )}
    </div>
  );

  const awards = funAwards.length > 0 && (
    <Line layout={layout} label={t("players.cardImage.funAwards")}>
      <MomentChips layout={layout}>
        {funAwards.map(({ award, count }) => (
          <MomentChip key={award.id} layout={layout} emoji={award.emoji} label={write(award.title)} count={count} />
        ))}
      </MomentChips>
    </Line>
  );

  return (
    <CardFrame layout={layout} group={group} subtitle={subtitle}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          ...(wide ? { flex: 1, alignSelf: "stretch" } : {}),
          // Too much content is cut inside the cromo, never its border.
          flexShrink: 1,
          minHeight: 0,
          ...inkBox(layout),
          borderRadius: gap * 1.2,
          background: CARD_COLORS.surface,
          overflow: "hidden",
        }}
      >
        {band}
        <div style={{ display: "flex", flexDirection: wide ? "row" : "column", ...(wide ? { flex: 1 } : {}), minHeight: 0 }}>
          {art}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: gap * 0.6,
              padding: gap * 0.8,
              ...(wide ? { flex: 1.4, borderLeft: `${line}px solid ${CROMO.line}` } : { borderTop: `${line}px solid ${CROMO.line}` }),
              minWidth: 0,
            }}
          >
            {numbers}
            {!wide && attributes}
            {signatureLine}
            {!wide && level}
            {awards}
          </div>
        </div>
      </div>
    </CardFrame>
  );
}

const bold: CSSProperties = { fontFamily: CARD_FONT, fontWeight: 800 };

/** The court's height; in the link preview it fills its column instead. */
const ART_HEIGHT: Record<CardLayout["format"], number> = { story: 220, square: 170, og: 0 };

/** A number with its label under it, on the panel colour. */
function Figure({ layout, value, label, emoji, accent = false }: {
  layout: CardLayout;
  value: string;
  label: string;
  emoji?: string;
  accent?: boolean;
}) {
  const { text, gap } = layout;
  return (
    <CardPanel
      layout={layout}
      style={{
        flex: 1,
        alignItems: "center",
        gap: gap * 0.2,
        padding: gap * 0.6,
        // Boxes inside the cromo are flat, as in the app.
        border: `3px solid ${CARD_COLORS.rule}`,
        boxShadow: "none",
        background: accent ? CARD_COLORS.mint : CARD_COLORS.background,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: gap * 0.3 }}>
        {emoji && <span style={{ fontSize: text.body }}>{emoji}</span>}
        <span style={{ ...display, fontSize: text.title * 1.1, color: CARD_COLORS.text }}>{value}</span>
      </div>
      <div style={{ display: "flex", textAlign: "center", fontSize: text.small, lineHeight: 1.15, color: CARD_COLORS.muted }}>{label}</div>
    </CardPanel>
  );
}

/** A labelled line of the cromo: a small caption above its content. */
function Line({ layout, label, children, style }: { layout: CardLayout; label: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: layout.gap * 0.2, minWidth: 0, ...style }}>
      <div style={{ ...oneLine, ...kicker, fontSize: layout.text.small * 0.7, color: CARD_COLORS.muted }}>
        {label}
      </div>
      {children}
    </div>
  );
}
