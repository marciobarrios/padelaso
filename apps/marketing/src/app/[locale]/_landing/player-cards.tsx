import type { CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Avatar } from "./avatars";
import { CardGrain } from "./card-grain";

// Sample players. Names read the same in every language. `small` places the
// fan tighter on phones, so every card stays inside the screen. `grain` is the
// photo's colour and a deeper one for its dithered texture, in hex for the shader.
const players = [
  { name: "Pablo", avatar: "pablo", side: "backhand", matches: 18, elo: 1142, color: "var(--sky)", grain: ["#7fd8ff", "#5bc2f2"], x: -470, y: -10, r: -14, bob: "3.6s", small: { x: -355, y: 0, r: -10 } },
  { name: "Javi", avatar: "javi", side: "forehand", matches: 22, elo: 1231, color: "var(--coral)", grain: ["#ff9a75", "#ff7d55"], x: -240, y: 36, r: -5, bob: "3.1s", small: { x: -202, y: 30, r: -3 } },
  { name: "Marta", avatar: "marta", side: "backhand", matches: 25, elo: 1284, color: "var(--butter)", grain: ["#ffd84d", "#ffc524"], x: -10, y: 46, r: 4, bob: "3.9s", small: { x: -48, y: 34, r: 4 } },
  { name: "Lucía", avatar: "lucia", side: "forehand", matches: 20, elo: 1190, color: "var(--lilac)", grain: ["#c9b6ff", "#ad97f7"], x: 220, y: 6, r: 13, bob: "3.3s", small: { x: 105, y: 4, r: 11 } },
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
                  <CardGrain back={player.grain[0]} front={player.grain[1]} />
                  <span className="l-elo">{format.number(player.elo)}</span>
                  <div className="l-face">
                    <Avatar name={player.avatar} />
                  </div>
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
