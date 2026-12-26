// The image cards' brand components (MAR-476). They render with `next/og`
// (Satori): only flexbox and a subset of CSS, every element with more than one
// child needs `display: flex`, and no hooks or context, so each component takes
// the `layout` it draws at. They take finished text: translate with the card's
// `t` and `write` before passing it in.

import type { CSSProperties, ReactNode } from "react";
import { formatEloChange } from "@padelaso/domain/elo-display";
import { PODIUM_MEDALS } from "@padelaso/domain/season-recap";
import { CARD_COLORS, CARD_DISPLAY_FONT, CARD_FONT, CARD_MONO_FONT, type CardColors, type CardLayout } from "./theme";

/** One line, cut with «…» when it doesn't fit: for names, which can be long. */
export const oneLine: CSSProperties = {
  display: "block",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
};

const bold: CSSProperties = { fontFamily: CARD_FONT, fontWeight: 800 };
/** The app's condensed display type, for names, titles and scores. */
export const display: CSSProperties = { fontFamily: CARD_DISPLAY_FONT, fontWeight: 800, letterSpacing: "-0.02em" };
/** The app's small uppercase label. */
export const kicker: CSSProperties = { fontFamily: CARD_MONO_FONT, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" };

/** The app's ink outline and hard shadow, sized for the card's format. */
export function inkBox(layout: CardLayout, shadow = true): CSSProperties {
  const line = inkLine(layout);
  return {
    border: `${line}px solid ${CARD_COLORS.border}`,
    ...(shadow && { boxShadow: `${inkShadow(layout)}px ${inkShadow(layout)}px 0 ${CARD_COLORS.border}` }),
  };
}

const inkLine = (layout: CardLayout) => (layout.format === "story" ? 6 : 5);
/** How far the hard shadow reaches right and down. */
const inkShadow = (layout: CardLayout) => inkLine(layout) * 1.6;

/**
 * The Padelaso ball, as `public/brand/ball.svg` draws it on the web. Inlined so the card
 * needs no file or request to draw it; keep the two in step.
 */
const LOGO = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 10 80 80" width="80" height="80">
  <defs>
    <clipPath id="ball"><circle cx="50" cy="50" r="40"/></clipPath>
    <mask id="crescent" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
      <circle cx="50" cy="50" r="40" fill="#fff"/>
      <circle cx="45" cy="45" r="40" fill="#000"/>
    </mask>
    <path id="seam" d="M41 96C32 85 27 67 28.5 48C30 35 40.5 26 52.5 25.5C64.5 25 72.5 31.5 72.5 40C72.5 49 64.5 54 54 54C44 54 35.5 55 29.5 60"/>
  </defs>
  <g clip-path="url(#ball)">
    <circle cx="50" cy="50" r="40" fill="#b4d41f"/>
    <circle cx="45" cy="45" r="40" fill="#d5f03a"/>
    <g fill="none" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round">
      <use href="#seam" stroke="#fff"/>
      <use href="#seam" stroke="#e2e9c2" mask="url(#crescent)"/>
    </g>
  </g>
</svg>`,
).toString("base64")}`;

/**
 * The base every card shares: dark background, a header with the group and
 * what the card is about (a date, a season), the card's content, and a footer
 * with the Padelaso ball, «Padelaso» and `padelaso.com`. `colors` swaps the dark theme for
 * another (the Wrapped's bright slides).
 */
export function CardFrame({
  layout,
  group,
  subtitle,
  colors = CARD_COLORS,
  backdrop,
  blockGap = layout.gap,
  children,
}: {
  layout: CardLayout;
  group: { name: string; emoji: string };
  /** Under the group's name: the match's date, the season, … */
  subtitle?: string;
  colors?: CardColors;
  /** An image URL drawn over the background colour, stretched to the card. */
  backdrop?: string;
  /** The space between the header, the content's blocks and the footer. */
  blockGap?: number;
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
        gap: blockGap,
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
            background: CARD_COLORS.gold,
            ...inkBox(layout),
            fontSize: icon,
          }}
        >
          {group.emoji}
        </div>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
          <div style={{ ...oneLine, ...display, fontSize: text.title }}>{group.name}</div>
          {subtitle && <div style={{ ...oneLine, ...kicker, fontSize: text.small * 0.8, color: colors.muted }}>{subtitle}</div>}
        </div>
      </div>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          // Content taller than the card is cut here instead of covering the header and footer.
          overflow: "hidden",
          // Room for the panels' hard shadow, which the cut above would otherwise clip on the right.
          paddingRight: inkShadow(layout),
          paddingBottom: inkShadow(layout),
          display: "flex",
          flexDirection: layout.direction,
          justifyContent: "center",
          alignItems: layout.direction === "row" ? "center" : "stretch",
          gap: blockGap,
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
          {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws the card: next/image doesn't apply */}
          <img src={LOGO} width={text.small * 1.25} height={text.small * 1.25} alt="" />
          <span style={{ ...display, color: colors.text }}>Padelaso</span>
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
        borderRadius: layout.gap * 1.1,
        background: CARD_COLORS.surface,
        ...inkBox(layout),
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
    change > 0 ? ["↑", CARD_COLORS.up] : change < 0 ? ["↓", CARD_COLORS.down] : ["=", CARD_COLORS.muted];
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
  // A won set is a yellow tile, as on the app's score card.
  const cell = (score: number, won: boolean) => (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        width: size * 1.3,
        height: size * 1.25,
        borderRadius: size * 0.22,
        background: won ? CARD_COLORS.gold : "transparent",
        ...display,
        fontSize: size,
        lineHeight: 1,
        color: won ? CARD_COLORS.text : CARD_COLORS.lose,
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
        border: `3px solid ${CARD_COLORS.border}`,
        fontSize: text.small,
        maxWidth: "100%",
      }}
    >
      <span style={{ flexShrink: 0 }}>{emoji}</span>
      <span style={oneLine}>{label}</span>
      {count !== undefined && count > 1 && <span style={{ ...bold, flexShrink: 0, color: CARD_COLORS.primary }}>{`×${count}`}</span>}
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
        <div style={{ ...oneLine, ...kicker, fontSize: text.small * 0.8, color: CARD_COLORS.muted }}>{title}</div>
        <div style={{ ...oneLine, ...bold, fontSize: text.body }}>{winner}</div>
        {detail && <div style={{ ...oneLine, fontSize: text.small, color: CARD_COLORS.muted }}>{detail}</div>}
      </div>
    </CardPanel>
  );
}
