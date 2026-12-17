import type { CSSProperties, ReactNode } from "react";

// Illustrated faces for the sample players, drawn on a 100×100 grid and
// cropped by the round `.l-face` frame they sit in. Outlines use the
// surrounding `--navy`, so they match whatever section they're in.

export type AvatarName = "pablo" | "javi" | "marta" | "lucia";

const shirt = "M12 104C14 84 30 76 50 76s36 8 38 28Z";
const neck = "M43 64v14c3 4 11 4 14 0V64Z";

type Look = {
  skin: string;
  shirt: string;
  /** Drawn behind the head: a ponytail, the back of a bob. */
  back?: ReactNode;
  /** Drawn over the head: hair, a headband, a visor, a beard, glasses. */
  front: ReactNode;
  /** Ears show unless the hair covers them. */
  ears?: boolean;
  /** An open grin instead of a closed smile. */
  grin?: boolean;
  /** Over everything else: glasses. */
  top?: ReactNode;
  /** Mouth colour, when a beard surrounds it. */
  mouth?: string;
  /** Seconds before the first blink, so the faces don't blink together. */
  blink: number;
};

const looks: Record<AvatarName, Look> = {
  pablo: {
    skin: "#f5cfb0",
    shirt: "#ffd84d",
    ears: true,
    blink: 0.4,
    front: (
      <>
        <path d="M28 46c-2-18 10-26 23-26s24 8 21 26c-2-8-8-13-16-12-4-4-12-4-16 0-6 0-10 6-12 12Z" fill="#5b3a22" />
        <path d="M27.5 38c12.5-7 32.5-7 45 0l-.5 7c-12-6.5-32-6.5-44 0Z" fill="#fff" />
        <path d="M28 41.5c12-6.5 32-6.5 44 0" fill="none" stroke="#7fd8ff" strokeWidth="2.5" />
      </>
    ),
  },
  javi: {
    skin: "#d39a72",
    shirt: "#7fd8ff",
    ears: true,
    blink: 2.1,
    mouth: "#f6e4d8",
    front: (
      <>
        <g fill="#1f1a24">
          <circle cx="31" cy="39" r="8" />
          <circle cx="37" cy="30" r="8" />
          <circle cx="46" cy="25" r="9" />
          <circle cx="56" cy="25" r="9" />
          <circle cx="65" cy="30" r="8" />
          <circle cx="70" cy="39" r="8" />
        </g>
        <path d="M30 44c0-14 10-18 20-18s20 4 20 18Z" fill="#1f1a24" stroke="none" />
        <path d="M28 52c1 17 12 24 22 24s21-7 22-24c-3 9-10 13-16 13-4-2-8-2-12 0-6 0-13-4-16-13Z" fill="#1f1a24" />
      </>
    ),
    top: (
      <g fill="rgb(255 255 255 / 25%)" strokeWidth="2.5">
        <circle cx="41" cy="53" r="7.5" />
        <circle cx="59" cy="53" r="7.5" />
        <path d="M48.5 53h3" fill="none" />
      </g>
    ),
  },
  marta: {
    skin: "#f6d3b6",
    shirt: "#ff9a75",
    ears: true,
    grin: true,
    blink: 3.3,
    back: <path d="M66 30c18-6 28 10 22 30-2 6-8 8-10 4 4-10 2-22-8-24Z" fill="#b5532c" />,
    front: (
      <>
        <path d="M28 50c-3-20 9-29 22-29s25 9 22 29c-2-8-8-14-16-14-6 0-16 2-22 6-3 2-5 5-6 8Z" fill="#b5532c" />
        <path d="M28 37c12-7 32-7 44 0v5c-12-6-32-6-44 0Z" fill="#b6ee4c" />
        <path d="M27 41c13-5 33-5 46 0-7 5-39 5-46 0Z" fill="#b6ee4c" />
      </>
    ),
  },
  lucia: {
    skin: "#9c6644",
    shirt: "#b6ee4c",
    blink: 1.2,
    back: <path d="M24 50c-2-22 12-31 26-31s28 9 26 31l1 18c-5 4-11 3-13-2H36c-2 5-8 6-13 2Z" fill="#24182c" />,
    front: (
      <>
        <path d="M28 46c-1-16 10-23 22-23s23 7 22 23c-6-2-12-6-15-11-5 6-17 10-29 11Z" fill="#24182c" />
        <circle cx="29" cy="65" r="2.6" fill="#ffd84d" strokeWidth="2" />
        <circle cx="71" cy="65" r="2.6" fill="#ffd84d" strokeWidth="2" />
      </>
    ),
  },
};

/** A sample player's illustrated face. It blinks now and then (not with reduced motion). */
export function Avatar({ name }: { name: AvatarName }) {
  const look = looks[name];
  return (
    <svg
      className="l-avatar"
      viewBox="0 0 100 100"
      aria-hidden="true"
      style={{ "--blink-delay": `${look.blink}s` } as CSSProperties}
    >
      <g stroke="var(--navy)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        {look.back}
        <path d={shirt} fill={look.shirt} />
        <path d="M44 77l6 7 6-7" fill="none" />
        <path d={neck} fill={look.skin} />
        {look.ears && (
          <>
            <circle cx="28" cy="51" r="5" fill={look.skin} />
            <circle cx="72" cy="51" r="5" fill={look.skin} />
          </>
        )}
        <ellipse cx="50" cy="48" rx="22" ry="23" fill={look.skin} />
        {look.front}
        <path d="M36 46.5q4-2.5 8 0M56 46.5q4-2.5 8 0" fill="none" strokeWidth="2.5" />
        <g className="l-avatar-eyes" stroke="none">
          <ellipse cx="41" cy="53" rx="3.6" ry="4.6" fill="var(--navy)" />
          <ellipse cx="59" cy="53" rx="3.6" ry="4.6" fill="var(--navy)" />
          <circle cx="42.4" cy="51.2" r="1.4" fill="#fff" />
          <circle cx="60.4" cy="51.2" r="1.4" fill="#fff" />
        </g>
        <g stroke="none" fill="#ff7a6b" opacity="0.45">
          <ellipse cx="34" cy="60" rx="4.5" ry="2.6" />
          <ellipse cx="66" cy="60" rx="4.5" ry="2.6" />
        </g>
        {look.grin ? (
          <path d="M44.5 61.5q5.5 6.5 11 0Z" fill="#fff" strokeWidth="2.5" />
        ) : (
          <path d="M45 62q5 4.5 10 0" fill="none" stroke={look.mouth ?? "var(--navy)"} strokeWidth="2.5" />
        )}
        {look.top}
      </g>
    </svg>
  );
}
