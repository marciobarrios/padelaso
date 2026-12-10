// The image cards' brand components (MAR-476). They render with `next/og`
// (Satori): only flexbox and a subset of CSS, every element with more than one
// child needs `display: flex`, and no hooks or context, so each component takes
// the `layout` it draws at. They take finished text: translate with the card's
// `t` and `write` before passing it in.

import type { CSSProperties, ReactNode } from "react";
import { formatEloChange } from "@padelaso/domain/elo-display";
import { PODIUM_MEDALS } from "@padelaso/domain/season-recap";
import { CARD_COLORS, CARD_FONT, type CardColors, type CardLayout } from "./theme";

/** One line, cut with «…» when it doesn't fit: for names, which can be long. */
export const oneLine: CSSProperties = {
  display: "block",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
};

const bold: CSSProperties = { fontFamily: CARD_FONT, fontWeight: 700 };

/**
 * The base every card shares: dark background, a header with the group and
 * what the card is about (a date, a season), the card's content, and a footer
 * with «Padelaso» and `padelaso.com`. `colors` swaps the dark theme for
 * another (the Wrapped's bright slides).
 */
export function CardFrame({
  layout,
  group,
  subtitle,
  colors = CARD_COLORS,
  backdrop,
  children,
}: {
  layout: CardLayout;
  group: { name: string; emoji: string };
  /** Under the group's name: the match's date, the season, … */
  subtitle?: string;
  colors?: CardColors;
  /** An image URL drawn over the background colour, stretched to the card. */
  backdrop?: string;
  children: ReactNode;
}) {
  const { padding, gap, text, icon } = layout;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding,
        gap,
        background: colors.background,
        ...(backdrop && { backgroundImage: `url(${backdrop})`, backgroundSize: "100% 100%" }),
        color: colors.text,
        fontFamily: CARD_FONT,
        fontSize: text.body,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: gap * 0.75 }}>
        <div
          style={{
            width: icon * 1.6,
            height: icon * 1.6,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: icon * 0.4,
            background: colors.surface,
            border: `3px solid ${colors.primary}`,
            fontSize: icon,
          }}
        >
          {group.emoji}
        </div>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
          <div style={{ ...oneLine, ...bold, fontSize: text.title }}>{group.name}</div>
          {subtitle && <div style={{ ...oneLine, fontSize: text.small, color: colors.muted }}>{subtitle}</div>}
        </div>
      </div>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          // Content taller than the card is cut here instead of covering the header and footer.
          overflow: "hidden",
          display: "flex",
          flexDirection: layout.direction,
          justifyContent: "center",
          alignItems: layout.direction === "row" ? "center" : "stretch",
          gap,
        }}
      >
        {children}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: text.small,
          color: colors.muted,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: text.small * 0.4 }}>
          <span>🎾</span>
          <span style={{ ...bold, color: colors.text }}>Padelaso</span>
        </div>
        {/* eslint-disable-next-line padelaso/no-literal-copy -- the domain, the same in every language */}
        <span>padelaso.com</span>
      </div>
    </div>
  );
}

/** A block on the card's surface colour, for grouping rows. */
export function CardPanel({ layout, children, style }: { layout: CardLayout; children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: layout.gap * 0.6,
        padding: layout.gap,
        borderRadius: layout.gap,
        background: CARD_COLORS.surface,
        border: `2px solid ${CARD_COLORS.border}`,
        minWidth: 0,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** A rating change: «↑ +11» in green, «↓ −22» in red, «= 0» in grey. */
export function EloChange({ layout, change }: { layout: CardLayout; change: number }) {
  const [arrow, color] =
    change > 0 ? ["↑", CARD_COLORS.primary] : change < 0 ? ["↓", CARD_COLORS.down] : ["=", CARD_COLORS.muted];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, color, ...bold, fontSize: layout.text.body }}>
      <span>{arrow}</span>
      <span>{formatEloChange(change)}</span>
    </div>
  );
}

/**
 * A player's row: an optional emoji or medal, the name (cut when long), an
 * optional detail under it, and the rating change when there is one. Pass
 * `t("common.deletedPlayer")` as the name of a deleted player.
 */
export function PlayerRow({
  layout,
  name,
  detail,
  leading,
  eloChange,
  highlight = false,
}: {
  layout: CardLayout;
  name: string;
  detail?: string;
  /** An emoji, a `PodiumMedal`, a position… */
  leading?: ReactNode;
  eloChange?: number | null;
  /** The row of the card's protagonist (the MVP, the champion). */
  highlight?: boolean;
}) {
  const { text, icon } = layout;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: layout.gap * 0.5, minWidth: 0 }}>
      {leading !== undefined && (
        <div style={{ display: "flex", width: icon, justifyContent: "center", flexShrink: 0, fontSize: icon * 0.8 }}>
          {leading}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ ...oneLine, ...bold, fontSize: text.body, color: highlight ? CARD_COLORS.primary : CARD_COLORS.text }}>
          {name}
        </div>
        {detail && <div style={{ ...oneLine, fontSize: text.small, color: CARD_COLORS.muted }}>{detail}</div>}
      </div>
      {eloChange !== undefined && eloChange !== null && <EloChange layout={layout} change={eloChange} />}
    </div>
  );
}

/**
 * The score by sets, one column per set with team 1 above team 2. Each
 * set's winning score is green. `teams` are the two lines' labels, when shown.
 */
export function SetScore({
  layout,
  sets,
  teams,
}: {
  layout: CardLayout;
  sets: readonly { team1Score: number; team2Score: number }[];
  teams?: readonly [string, string];
}) {
  const { text, gap } = layout;
  const size = text.hero * 0.75;
  const cell = (score: number, won: boolean) => (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        width: size * 1.3,
        ...bold,
        fontSize: size,
        lineHeight: 1.1,
        color: won ? CARD_COLORS.primary : CARD_COLORS.muted,
      }}
    >
      {String(score)}
    </div>
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap, minWidth: 0 }}>
      {teams && (
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-around", flex: 1, minWidth: 0, gap: gap * 0.5 }}>
          {teams.map((team, i) => (
            <div key={i} style={{ ...oneLine, ...bold, fontSize: text.body }}>
              {team}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: gap * 0.5, flexShrink: 0 }}>
        {sets.map((set, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: gap * 0.25 }}>
            {cell(set.team1Score, set.team1Score > set.team2Score)}
            {cell(set.team2Score, set.team2Score > set.team1Score)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A momentazo: its emoji and name, and how many times when more than once. */
export function MomentChip({ layout, emoji, label, count }: { layout: CardLayout; emoji: string; label: string; count?: number }) {
  const { text } = layout;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: text.small * 0.4,
        padding: `${text.small * 0.3}px ${text.small * 0.6}px`,
        borderRadius: 999,
        background: CARD_COLORS.surface,
        border: `2px solid ${CARD_COLORS.border}`,
        fontSize: text.small,
        maxWidth: "100%",
      }}
    >
      <span>{emoji}</span>
      <span style={oneLine}>{label}</span>
      {count !== undefined && count > 1 && <span style={{ ...bold, color: CARD_COLORS.primary }}>{`×${count}`}</span>}
    </div>
  );
}

/** Chips that wrap onto as many lines as they need. */
export function MomentChips({ layout, children }: { layout: CardLayout; children: ReactNode }) {
  return <div style={{ display: "flex", flexWrap: "wrap", gap: layout.gap * 0.4 }}>{children}</div>;
}

/** A podium medal (🥇 🥈 🥉) for places 1 to 3. */
export function PodiumMedal({ layout, place, size }: { layout: CardLayout; place: 1 | 2 | 3; size?: number }) {
  return <span style={{ fontSize: size ?? layout.icon }}>{PODIUM_MEDALS[place - 1]}</span>;
}

/**
 * A season award: its icon and name, who won it, and the reason. Pass the
 * vacant text (`vacantAwardText`) as `winner` when nobody won it.
 */
export function AwardBlock({
  layout,
  icon,
  title,
  winner,
  detail,
}: {
  layout: CardLayout;
  icon: string;
  title: string;
  winner: string;
  detail?: string;
}) {
  const { text } = layout;
  return (
    <CardPanel layout={layout} style={{ flexDirection: "row", alignItems: "center" }}>
      <div style={{ display: "flex", fontSize: layout.icon, flexShrink: 0 }}>{icon}</div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ ...oneLine, fontSize: text.small, color: CARD_COLORS.muted }}>{title}</div>
        <div style={{ ...oneLine, ...bold, fontSize: text.body }}>{winner}</div>
        {detail && <div style={{ ...oneLine, fontSize: text.small, color: CARD_COLORS.muted }}>{detail}</div>}
      </div>
    </CardPanel>
  );
}
