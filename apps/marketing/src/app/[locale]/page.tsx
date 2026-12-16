import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { locales, type Locale } from "@padelaso/i18n";
import { LanguageSuggestion } from "@/components/language-suggestion";
import { Link } from "@/i18n/navigation";
import { type LocaleParams, resolveLocale } from "@/i18n/metadata";
import { Faq, faqStructuredData } from "./_landing/faq";
import { bricolage, jetbrainsMono } from "./_landing/fonts";
import { AssistantChat, Badges, MatchList, Podium, ShareCards, WatchScore, WrappedSlides } from "./_landing/graphics";
import { PlayerCards } from "./_landing/player-cards";
import { AppLink, appUrl, Closing, SiteNav } from "./_landing/site";
import "./_landing/landing.css";

const tickerKeys = [
  "matches",
  "shots",
  "rivalries",
  "comebacks",
  "stats",
  "achievements",
  "standings",
  "streaks",
] as const;

const steps = [
  { key: "create", color: "var(--sky)" },
  { key: "log", color: "var(--coral)" },
  { key: "share", color: "var(--butter)" },
] as const;

const features = [
  { key: "group", id: "partidos", Art: MatchList },
  { key: "moments", id: "momentazos", Art: WatchScore },
  { key: "stats", id: "estadisticas", Art: Badges },
] as const;

const extras = [
  { key: "seasons", Art: Podium },
  { key: "cards", Art: ShareCards },
  { key: "wrapped", Art: WrappedSlides },
  { key: "assistants", Art: AssistantChat },
] as const;

/** Delay for the header's entrance, in the order things appear. */
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** The title's first line, one word at a time. */
function RisingWords({ text, startMs }: { text: string; startMs: number }) {
  return text.split(" ").map((word, index, words) => (
    <span key={index}>
      <span className="l-word">
        <span style={delay(startMs + index * 80)}>{word}</span>
      </span>
      {index < words.length - 1 && " "}
    </span>
  ));
}

function Hero() {
  const t = useTranslations("home.hero");
  const titleWords = t("titleLine1").split(" ").length;
  const stampAt = 220 + titleWords * 80 + 60;

  return (
    <header className="l-hero" id="inicio">
      <div className="l-wrap">
        <SiteNav home />
        <div className="l-hero-body">
          <p className="l-kicker l-in" style={delay(60)}>
            {t("eyebrow")}
          </p>
          <h1 className="l-display l-h1">
            <span className="l-line">
              <RisingWords text={t("titleLine1")} startMs={220} />
            </span>{" "}
            <span className="l-stamp" style={delay(stampAt)}>
              {t("titleLine2")}
            </span>
          </h1>
          <p className="l-lead l-in" style={delay(stampAt + 200)}>
            {t("lead")}
          </p>
          <div className="l-ctas l-in" style={delay(stampAt + 300)}>
            <AppLink>{t("start")}</AppLink>
            <a className="l-btn l-btn-ghost" href="#como-funciona">
              {t("howItWorks")}
              <ArrowRight aria-hidden="true" size={20} strokeWidth={2.75} />
            </a>
          </div>
          <p className="l-perks l-in" style={delay(stampAt + 420)}>
            {t("perks")}
          </p>
          <PlayerCards />
        </div>
      </div>
    </header>
  );
}

function Ticker() {
  const t = useTranslations("home.ticker");
  return (
    <div className="l-ticker" aria-hidden="true">
      <div className="l-ticker-track">
        {[0, 1].map((group) => (
          <div className="l-ticker-group" key={group}>
            {tickerKeys.map((key) => (
              <span key={key}>
                {t(key)}
                <b>●</b>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Steps() {
  const t = useTranslations("home.steps");
  return (
    <section className="l-section" id="como-funciona" aria-labelledby="como-funciona-title">
      <div className="l-wrap">
        <div className="l-section-head l-reveal">
          <p className="l-kicker">{t("eyebrow")}</p>
          <h2 className="l-display l-h2" id="como-funciona-title">
            {t("title")}
          </h2>
        </div>
        <ol className="l-steps">
          {steps.map(({ key, color }, index) => (
            <li className="l-step l-reveal" key={key}>
              <span className="l-step-number" style={{ "--c": color } as CSSProperties} aria-hidden="true">
                {index + 1}
              </span>
              <h3>{t(`${key}.title`)}</h3>
              <p>{t(`${key}.copy`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Features() {
  const t = useTranslations("home.features");
  return (
    <section className="l-section" style={{ paddingTop: 0 }} aria-label={t("label")}>
      <div className="l-wrap">
        {features.map(({ key, id, Art }, index) => {
          const text = (
            <div className="l-reveal">
              <p className="l-kicker">{t(`${key}.eyebrow`)}</p>
              <h2 className="l-display l-h2">{t(`${key}.title`)}</h2>
              <p className="l-copy">{t(`${key}.copy`)}</p>
            </div>
          );
          return (
            <article className="l-feat" id={id} key={key}>
              {index % 2 === 0 ? (
                <>
                  {text}
                  <Art />
                </>
              ) : (
                <>
                  <Art />
                  {text}
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function More() {
  const t = useTranslations("home.more");
  return (
    <section className="l-section l-more" id="mas" aria-labelledby="mas-title">
      <div className="l-wrap">
        <div className="l-section-head l-reveal">
          <p className="l-kicker">{t("eyebrow")}</p>
          <h2 className="l-display l-h2" id="mas-title">
            {t("title")}
          </h2>
        </div>
        <div className="l-bento">
          {extras.map(({ key, Art }) => (
            <article className="l-tile l-reveal" key={key}>
              <div className="l-tile-text">
                <h3>{t(`${key}.title`)}</h3>
                <p>{t(`${key}.copy`)}</p>
                {key === "assistants" && (
                  <Link className="l-tile-link" href="/assistants">
                    {t("assistants.link")}
                    <ArrowRight aria-hidden="true" size={18} strokeWidth={2.75} />
                  </Link>
                )}
              </div>
              <Art />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export default async function Home({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const site = await getTranslations("site");
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Padelaso",
      applicationCategory: "SportsApplication",
      operatingSystem: "Web",
      inLanguage: locale,
      url: appUrl,
      description: site("appDescription"),
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    },
    await faqStructuredData(),
  ];

  return (
    <main className={`landing ${bricolage.variable} ${jetbrainsMono.variable}`}>
      <SuggestedLanguage locale={locale} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <Hero />
      <Ticker />
      <Steps />
      <Features />
      <More />
      <Faq />
      <Closing />
    </main>
  );
}

/**
 * Offers the visitor's browser language when it isn't this page's, in that
 * language. A suggestion only: the page never redirects (see routing.ts).
 */
async function SuggestedLanguage({ locale }: { locale: Locale }) {
  // The browser's language is only known on the client, so the page carries
  // the note in every other language and the client picks one.
  const others = locales.filter((language) => language !== locale);
  const suggestions = Object.fromEntries(
    await Promise.all(
      others.map(async (language) => {
        const t = await getTranslations({ locale: language, namespace: "common.languageSuggestion" });
        return [language, { text: t("text"), action: t("action"), dismiss: t("dismiss") }] as const;
      }),
    ),
  );
  return <LanguageSuggestion pageLocale={locale} suggestions={suggestions} />;
}
