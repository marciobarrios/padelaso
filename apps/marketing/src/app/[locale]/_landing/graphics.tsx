import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";

// The pictures beside each feature. They only illustrate the text next to
// them, so screen readers skip them. Sample names read the same everywhere.

const vars = (values: Record<string, string | number>) => values as CSSProperties;

const matches = [
  { pair: "Marta & Javi", score: "6-4 7-5" },
  { pair: "Lucía & Irene", score: "3-6 6-2" },
  { pair: "Pablo & Dani", score: "6-1 6-3" },
  { pair: "Marta & Lucía", score: "7-6 4-6" },
] as const;

/** A phone with the group's latest matches. */
export function MatchList() {
  const t = useTranslations("home.features.art");
  return (
    <div className="l-panel" style={vars({ "--c": "var(--sky)" })} aria-hidden="true">
      <div className="l-phone">
        <div className="l-kicker">
          {t("groupName")} · {t("groupMatches", { count: 48 })}
        </div>
        {matches.map((match, index) => (
          <div className="l-mrow" key={match.pair} style={vars({ "--i": index })}>
            <span>{match.pair}</span>
            <b>{match.score}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A watch keeping score: a point goes in and the set is won. */
export function WatchScore() {
  const t = useTranslations("home.features.art");
  return (
    <div className="l-panel" style={vars({ "--c": "var(--coral)" })} aria-hidden="true">
      <div className="l-watch">
        <div className="l-kicker">{t("watchSet")}</div>
        <div className="l-score l-swap">
          <span>5-4</span>
          <span>6-4</span>
        </div>
        <div className="l-points l-swap">
          <span>40 · 30</span>
          <span>{t("watchSetWon")}</span>
        </div>
        <div className="l-wbtn">
          {t("watchButton")}
          <span className="l-plus-one">+1</span>
        </div>
      </div>
    </div>
  );
}

const badges = [
  { key: "streak", color: "var(--butter)", r: "0deg" },
  { key: "pair", color: "var(--sky)", r: "-6deg" },
  { key: "comeback", color: "#fff", r: "0deg" },
  { key: "lob", color: "var(--coral)", r: "5deg" },
  { key: "wall", color: "var(--lilac)", r: "0deg" },
  { key: "mvp", color: "var(--lime)", r: "-4deg" },
] as const;

/** Achievements as round stickers. */
export function Badges() {
  const t = useTranslations("home.features.art.badges");
  return (
    <div className="l-panel" style={vars({ "--c": "var(--sprout)" })} aria-hidden="true">
      <div className="l-badges">
        {badges.map((badge, index) => (
          <div className="l-badge" key={badge.key} style={vars({ "--c": badge.color, "--r": badge.r, "--i": index })}>
            {t(badge.key)}
          </div>
        ))}
      </div>
    </div>
  );
}

const podium = [
  { name: "Javi", points: 24, place: 2, color: "var(--coral)", height: "110px" },
  { name: "Marta", points: 27, place: 1, color: "var(--butter)", height: "150px" },
  { name: "Lucía", points: 21, place: 3, color: "var(--lilac)", height: "80px" },
] as const;

/** The season's podium. */
export function Podium() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--sun)" })} aria-hidden="true">
      <div className="l-podium">
        {podium.map((step, index) => (
          <div className="l-step-col" key={step.name} style={vars({ "--c": step.color })}>
            <div className="l-face">{step.name.slice(0, 2).toUpperCase()}</div>
            <small>{t("points", { points: step.points })}</small>
            <div className="l-bar" style={vars({ "--h": step.height, "--i": index })}>
              {step.place}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const story = { pair: "Marta & Javi", mvp: "Marta", player: "Javi" } as const;

/** A match result and a player card, ready for the group chat. */
export function ShareCards() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--sky)" })} aria-hidden="true">
      <div className="l-story">
        <div className="l-kicker">{t("storyKicker")}</div>
        <div className="l-story-score">
          6-4
          <br />
          7-5
        </div>
        <div className="l-story-team">{story.pair}</div>
        <span className="l-story-mvp">MVP · {story.mvp}</span>
      </div>
      <div className="l-story-square">
        <div>
          <div className="l-face">{story.player.slice(0, 2).toUpperCase()}</div>
          {t("squareWin")}
        </div>
      </div>
    </div>
  );
}

const slides = [
  { key: "streak", color: "var(--lime)", r: "-10deg", x: "-58px" },
  { key: "matches", color: "var(--coral)", r: "9deg", x: "58px" },
  { key: "year", color: "var(--sun)", r: "-2deg", x: "0px" },
] as const;

/** The yearly Wrapped, as a fanned stack of slides. */
export function WrappedSlides() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--lilac)" })} aria-hidden="true">
      <div className="l-slides">
        {slides.map((slide) => (
          <div
            className={`l-slide l-slide-${slide.key === "matches" ? "end" : slide.key}`}
            key={slide.key}
            style={vars({ "--c": slide.color, "--r": slide.r, "--x": slide.x })}
          >
            {slide.key === "year" && (
              <>
                <div>
                  <div className="l-slide-progress">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <span>{t("wrappedKicker")}</span>
                </div>
                <strong>2026</strong>
              </>
            )}
            {slide.key === "matches" && (
              <>
                <span>{t("wrappedMatches")}</span>
                <strong>48</strong>
              </>
            )}
            {slide.key === "streak" && (
              <>
                <span>{t("wrappedStreak")}</span>
                <strong>6</strong>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A question to an AI assistant and Padelaso's answer. */
export function AssistantChat() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--lime)" })} aria-hidden="true">
      <div className="l-chat">
        <div className="l-bubble l-bubble-me" style={vars({ "--i": 0 })}>
          {t("chatQuestion")}
        </div>
        <div className="l-bubble l-bubble-ai" style={vars({ "--i": 1 })}>
          {t("chatAnswer")}
        </div>
        <div className="l-bubble l-bubble-me" style={vars({ "--i": 2 })}>
          {t("chatFollowUp")}
        </div>
      </div>
    </div>
  );
}
