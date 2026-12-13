import type { CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";

// Sample players. Names read the same in every language.
const players = [
  { name: "Pablo", side: "backhand", matches: 18, elo: 1142, color: "var(--sky)", x: -470, y: -10, r: -14, bob: "3.6s" },
  { name: "Javi", side: "forehand", matches: 22, elo: 1231, color: "var(--coral)", x: -240, y: 36, r: -5, bob: "3.1s" },
  { name: "Marta", side: "backhand", matches: 25, elo: 1284, color: "var(--butter)", x: -10, y: 46, r: 4, bob: "3.9s" },
  { name: "Lucía", side: "forehand", matches: 20, elo: 1190, color: "var(--lilac)", x: 220, y: 6, r: 13, bob: "3.3s" },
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
                "--x": player.x,
                "--y": player.y,
                "--r": `${player.r}deg`,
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
