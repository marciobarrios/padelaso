import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { AwardCombos } from "./award-combos";
import { AssistantThread } from "./assistant-thread";
import { ChatToList } from "./chat-to-list";
import { LiveScore } from "./live-score";
import { SeasonRace } from "./season-race";
import { ShareFlip } from "./share-flip";
import { WrappedCarousel } from "./wrapped-carousel";

// The pictures beside each feature. They only illustrate the text next to
// them, so screen readers skip them. Sample names read the same everywhere.

const vars = (values: Record<string, string | number>) => values as CSSProperties;

/** Court lines behind a picture. */
function Court() {
  return (
    <svg className="l-court" viewBox="0 0 560 420" preserveAspectRatio="none">
      <rect x="-20" y="40" width="600" height="340" />
      <path d="M280 40v340M110 40v340M450 40v340M110 210h340" />
    </svg>
  );
}

const listed = [
  { pair: "Lucía & Irene", score: "6-3 6-2" },
  { pair: "Pablo & Dani", score: "6-1 6-3" },
  { pair: "Marta & Lucía", score: "7-6 6-4" },
  { pair: "Javi & Dani", score: "6-2 6-4" },
] as const;

/** The match the chat argues about: "6-4 y 7-5, creo" / "el segundo fue 7-6". */
const logged = { pair: "Marta & Javi", score: "6-4 7-6" };

/** The group chat arguing about a result, then the result logged in the group's list. */
export function MatchList() {
  const t = useTranslations("home.features.art");
  const bubbles = [
    { who: "Pablo", text: t("chat.ask") },
    { who: "Irene", text: t("chat.guess"), alt: true },
    { who: "Javi", text: t("chat.fix") },
    { who: "Dani", text: t("chat.who", { player: "Marta" }), alt: true },
    { who: "Lucía", text: t("chat.shrug") },
  ];
  return (
    <div className="l-panel" style={vars({ "--c": "var(--sky)" })} aria-hidden="true">
      <Court />
      <ChatToList
        kicker={`${t("groupName")} · ${t("groupMatches", { count: 48 })}`}
        bubbles={bubbles}
        rows={listed}
        logged={logged}
        stamp={t("chat.logged")}
      />
    </div>
  );
}

/** The highlights the phone offers, and the one already logged, as in the app. */
const liveEvents = [
  ["🎯", "ace"],
  ["🤯", "por3Metros"],
  ["🗣️", "gritoGuerra"],
  ["☄️", "tomahawk"],
] as const;

/** One match scored live from the phone and the watch: a point on the watch, a highlight on the phone. */
export function WatchScore() {
  const t = useTranslations("home.features.art");
  const event = ([emoji, key]: readonly [string, (typeof liveEvents)[number][1] | "por4Metros" | "dejadaImposible"]) => ({ emoji, label: t(`combos.events.${key}`) });
  return (
    <div className="l-panel" style={vars({ "--c": "var(--coral)" })} aria-hidden="true">
      <LiveScore
        kicker={t("watchSet")}
        live={t("phoneLive")}
        moments={t("phoneMoments")}
        who={t("phoneWho")}
        watchPoints="40 · 30"
        setWon={t("watchSetWon")}
        button={t("watchButton")}
        events={liveEvents.map(event)}
        earlier={[
          { event: event(["🦅", "por4Metros"]), player: "javi" },
          { event: event(["🪦", "dejadaImposible"]), player: "lucia" },
        ]}
      />
    </div>
  );
}

/** Real fun awards and the two events that earn each one, as in the app. */
const combos = [
  { events: [["🤯", "por3Metros"], ["🦅", "por4Metros"]], award: ["👑", "reyDelAire"], color: "var(--butter)" },
  { events: [["🎯", "ace"], ["🪦", "dejadaImposible"]], award: ["🎯", "sniper"], color: "var(--sky)" },
  { events: [["🗣️", "gritoGuerra"], ["☄️", "tomahawk"]], award: ["⚡", "vikingo"], color: "var(--coral)" },
  { events: [["🦵🏽", "porDebajoPiernas"], ["⚽", "cano"]], award: ["⚽", "ronaldinho"], color: "var(--lilac)" },
] as const;

/** Two events in one match turning into a fun award. */
export function Awards() {
  const t = useTranslations("home.features.art.combos");
  return (
    <div className="l-panel" style={vars({ "--c": "var(--sprout)" })} aria-hidden="true">
      <AwardCombos
        kicker={t("kicker")}
        combos={combos.map(({ events: [first, second], award, color }) => {
          const events = [first, second].map(([emoji, key]) => ({ emoji, label: t(`events.${key}`) }));
          return {
            events,
            award: { emoji: award[0], title: t(`awards.${award[1]}`), color },
            hint: t("hint", { first: events[0].label, second: events[1].label }),
          };
        })}
      />
    </div>
  );
}

/** Every season total the podium race passes through, as "{points} pts". */
const seasonPoints = Array.from({ length: 20 }, (_, index) => index + 10);

/** The season's podium, raced to the end: points go up match by match and the leader takes the trophy. */
export function Podium() {
  const t = useTranslations("home.more.art");
  const labels = Object.fromEntries(seasonPoints.map((points) => [points, t("points", { points })]));
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--sun)" })} aria-hidden="true">
      <SeasonRace labels={labels} elo={t("elo", { rating: 1312 })} />
    </div>
  );
}

/** A match result and a player card, ready for the group chat, flipping to a season podium and an MVP. */
export function ShareCards() {
  const t = useTranslations("home.more.art");
  const hero = useTranslations("home.hero");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--sky)" })} aria-hidden="true">
      <ShareFlip
        resultKicker={t("storyKicker")}
        podiumKicker={t("storyPodium")}
        win={t("squareWin")}
        labels={Object.fromEntries([27, 24, 21].map((points) => [points, t("points", { points })]))}
        cromoMeta={[hero("sides.backhand"), hero("matches", { count: 18 })]}
      />
    </div>
  );
}

/** The yearly Wrapped, as a fan of slides that plays like stories. */
export function WrappedSlides() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--lilac)" })} aria-hidden="true">
      <WrappedCarousel
        slides={[
          { kind: "cover", label: t("wrappedKicker"), value: 2026, color: "var(--sun)" },
          { kind: "matches", label: t("wrappedMatches"), value: 48, color: "var(--coral)" },
          { kind: "streak", label: t("wrappedStreak"), value: 6, color: "var(--lime)" },
        ]}
      />
    </div>
  );
}

/** A conversation with an AI assistant: a question, the answer, and today's match logged. */
export function AssistantChat() {
  const t = useTranslations("home.more.art");
  return (
    <div className="l-tile-art" style={vars({ "--c": "var(--lime)" })} aria-hidden="true">
      <AssistantThread
        messages={[
          { me: true, text: t("chatQuestion") },
          { me: false, text: t("chatAnswer") },
          { me: true, text: t("chatFollowUp") },
          { me: false, text: t("chatDone") },
        ]}
      />
    </div>
  );
}
