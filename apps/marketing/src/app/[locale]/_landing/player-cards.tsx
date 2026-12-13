import type { CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";

// Sample players. Names read the same in every language. `small` places the
// fan tighter on phones, so every card stays inside the screen.
const players = [
  { name: "Pablo", side: "backhand", matches: 18, elo: 1142, color: "var(--sky)", x: -470, y: -10, r: -14, bob: "3.6s", small: { x: -355, y: 0, r: -10 } },
  { name: "Javi", side: "forehand", matches: 22, elo: 1231, color: "var(--coral)", x: -240, y: 36, r: -5, bob: "3.1s", small: { x: -202, y: 30, r: -3 } },
  { name: "Marta", side: "backhand", matches: 25, elo: 1284, color: "var(--butter)", x: -10, y: 46, r: 4, bob: "3.9s", small: { x: -48, y: 34, r: 4 } },
  { name: "Lucía", side: "forehand", matches: 20, elo: 1190, color: "var(--lilac)", x: 220, y: 6, r: 13, bob: "3.3s", small: { x: 105, y: 4, r: 11 } },
] as const;

/** The hero's fan of player cards, dealt in one after another. */
export function PlayerCards() {
  const t = useTranslations("home.hero");
  const format = useFormatter();

  return (
    <div className="l-fan" role="img" aria-label={t("cardsLabel")}>
      <div className="l-fan-stage">
        {players.map((player, index) => (
          <div
            className="l-slot"
            key={player.name}
            style={
              {
                "--x-wide": player.x,
                "--y-wide": player.y,
                "--r-wide": `${player.r}deg`,
                "--x-small": player.small.x,
                "--y-small": player.small.y,
                "--r-small": `${player.small.r}deg`,
                "--d": `${750 + index * 110}ms`,
                "--bob": player.bob,
              } as CSSProperties
            }
          >
            <div className="l-float">
              <div className="l-card" aria-hidden="true">
                <div className="l-photo" style={{ "--c": player.color } as CSSProperties}>
                  <span className="l-elo">{format.number(player.elo)}</span>
                  <div className="l-face">{player.name.slice(0, 2).toUpperCase()}</div>
                </div>
                <div className="l-cname">{player.name}</div>
                <div className="l-cmeta">
                  <span>{t(`sides.${player.side}`)}</span>
                  <span>{t("matches", { count: player.matches })}</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
