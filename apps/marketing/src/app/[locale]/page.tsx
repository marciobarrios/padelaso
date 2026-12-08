import { ArrowUpRight, BarChart3, PartyPopper, UsersRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { locales, type Locale } from "@padelaso/i18n";
import { LanguageSuggestion } from "@/components/language-suggestion";
import { LanguageSwitch } from "@/components/language-switch";
import { type LocaleParams, resolveLocale } from "@/i18n/metadata";
import { richTags } from "@/components/rich-text";
import { DashboardPreview, StatsPreview } from "./phone-previews";
import { ThemeSwitcher } from "./theme-switcher";

const appUrl = "https://app.padelaso.com";

const shell =
  "mx-auto w-[min(1160px,calc(100%_-_40px))] max-[560px]:w-[min(1160px,calc(100%_-_28px))]";
const displayHeading = "font-pixel leading-[0.91] tracking-[-0.065em]";
const sectionHeading = `${displayHeading} text-[clamp(50px,6vw,84px)]`;
const sectionLabel = "text-xs font-semibold tracking-[0.12em] uppercase";
const phone =
  "relative z-10 w-[min(100%,360px)] overflow-hidden rounded-[35px] border-[3px] border-[#101b16] bg-[#101b16] shadow-[14px_16px_0_var(--phone-shadow)] max-[560px]:w-[min(78vw,330px)]";

const features = [
  { icon: UsersRound, key: "group" },
  { icon: PartyPopper, key: "moments" },
  { icon: BarChart3, key: "stats" },
] as const;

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

function AppLink({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <a
      className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-sm border-2 border-button-border bg-button px-5 font-[750] text-button-ink shadow-[5px_5px_0_var(--color-orange)] transition-[transform,box-shadow] duration-150 ease-out hover:shadow-[3px_3px_0_var(--color-orange)] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus motion-safe:hover:[transform:translate(2px,2px)] motion-reduce:transition-none ${className}`}
      href={appUrl}
    >
      {children}
      <ArrowUpRight aria-hidden="true" size={19} strokeWidth={2.5} />
    </a>
  );
}

function Brand() {
  const t = useTranslations("home");
  return (
    <a
      className="inline-flex items-center gap-2 font-pixel text-2xl font-semibold tracking-[-0.05em] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus max-[560px]:text-[21px]"
      href="#inicio"
      aria-label={t("brandLabel")}
    >
      <span
        className="text-[31px] leading-none text-orange [text-shadow:7px_0_0_var(--color-acid)] [transform:translateY(-1px)]"
        aria-hidden="true"
      >
        ●
      </span>
      Padelaso
    </a>
  );
}

export default async function Home({ params }: LocaleParams) {
  const locale = await resolveLocale(params);
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const site = await getTranslations("site");
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Padelaso",
    applicationCategory: "SportsApplication",
    operatingSystem: "Web",
    inLanguage: locale,
    url: appUrl,
    description: site("appDescription"),
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
  };

  return (
    <main className="bg-paper text-ink">
      <SuggestedLanguage locale={locale} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <nav
        className={`${shell} flex min-h-[84px] items-center justify-between gap-4 border-b border-line max-[560px]:min-h-[72px]`}
        aria-label={t("navLabel")}
      >
        <Brand />
        <div className="flex items-center gap-3">
          <ThemeSwitcher />
          <AppLink className="min-h-[42px] px-4 text-sm max-sm:hidden">{t("openApp")}</AppLink>
        </div>
      </nav>

      <section
        className={`${shell} grid min-h-[690px] grid-cols-[1.08fr_0.92fr] items-center gap-18 overflow-hidden pt-18 pb-16 max-[850px]:grid-cols-1 max-[850px]:gap-12 max-[850px]:pt-14 max-[560px]:pt-12`}
        id="inicio"
      >
        <div className="max-[850px]:text-center">
          <p className="mb-6 text-[13px] font-semibold tracking-[0.08em] uppercase">
            {t("hero.eyebrow")}
          </p>
          <h1
            className={`${displayHeading} max-w-[700px] text-[clamp(66px,7.5vw,112px)] max-[560px]:text-[clamp(58px,19vw,82px)]`}
          >
            {t("hero.titleLine1")}
            <br />
            {t("hero.titleLine2")}
          </h1>
          <p className="my-8 max-w-[590px] text-[clamp(18px,2vw,22px)] leading-normal text-ink-soft max-[850px]:mx-auto max-[560px]:text-lg">
            {t("hero.lead")}
          </p>
          <div className="flex items-center gap-6 max-[850px]:justify-center max-[560px]:flex-col max-[560px]:gap-3">
            <AppLink className="max-[560px]:w-[min(100%,330px)]">{t("hero.start")}</AppLink>
            <a
              className="border-b-2 border-ink py-3 font-[750] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus"
              href="#como-funciona"
            >
              {t("hero.howItWorks")}
            </a>
          </div>
          <p className="mt-5 text-[13px] text-ink-soft">
            {t("hero.perks")}
          </p>
        </div>

        <div className="relative grid min-h-[520px] place-items-center max-[850px]:min-h-[560px]">
          <div
            className="absolute size-[430px] rounded-full border-2 border-ink bg-acid shadow-[17px_17px_0_var(--color-mint)] max-[560px]:size-[330px]"
            aria-hidden="true"
          />
          <span className="absolute top-[45px] right-[14px] z-20 border-2 border-acid-ink bg-orange px-3.5 pt-2.5 pb-2 font-pixel font-semibold text-acid-ink shadow-[5px_5px_0_var(--color-ink)] [transform:rotate(7deg)]">
            {t("hero.stickerShot")}
          </span>
          <div
            className={`${phone} [transform:rotate(2.5deg)]`}
            role="img"
            aria-label={t("hero.dashboardLabel")}
          >
            <DashboardPreview />
          </div>
          <span className="absolute bottom-10 left-2 z-20 border-2 border-ink bg-acid px-3.5 pt-2.5 pb-2 font-pixel font-semibold text-acid-ink shadow-[5px_5px_0_var(--color-ink)] [transform:rotate(-5deg)]">
            {t("hero.stickerStreak")}
          </span>
        </div>
      </section>

      <div
        className="overflow-hidden border-y-2 border-acid-ink bg-orange py-[13px] pt-[15px] font-pixel text-lg font-semibold tracking-[0.06em] whitespace-nowrap text-acid-ink"
        aria-hidden="true"
      >
        <div className="flex w-max will-change-transform motion-safe:animate-[ticker_35s_linear_infinite]">
          {[0, 1].map((group) => (
            <div
              className="flex min-w-screen flex-none items-center justify-around gap-4"
              key={group}
            >
              {Array.from({ length: 2 }, () => tickerKeys.map((key) => t(`ticker.${key}`)))
                .flat()
                .flatMap((item, index) => [
                  <span key={`${item}-${index}`}>{item}</span>,
                  <span className="text-acid" key={`separator-${index}`}>
                    ·
                  </span>,
                ])}
            </div>
          ))}
        </div>
      </div>

      <section
        className={`${shell} py-28 max-[560px]:py-20`}
        id="como-funciona"
      >
        <p className={sectionLabel}>{t("features.eyebrow")}</p>
        <h2 className={`${sectionHeading} mt-6 mb-16`}>
          {t("features.titleLine1")}
          <br />
          {t("features.titleLine2")}
        </h2>
        <div className="grid grid-cols-3 border-2 border-ink max-[850px]:grid-cols-1">
          {features.map(({ icon: Icon, key }, index) => {
            const isHighlighted = index === 1;

            return (
              <article
                className={`min-h-[380px] border-r-2 border-ink p-8 last:border-r-0 max-[850px]:min-h-[300px] max-[850px]:border-r-0 max-[850px]:border-b-2 max-[850px]:last:border-b-0 ${
                  isHighlighted ? "bg-acid text-acid-ink" : "bg-card"
                }`}
                key={key}
              >
                <Icon
                  className="mt-10 mb-12 max-[850px]:mb-8"
                  aria-hidden="true"
                  size={30}
                  strokeWidth={2.2}
                />
                <p
                  className={`mb-3 text-xs font-semibold tracking-[0.09em] uppercase ${
                    isHighlighted ? "text-acid-ink/75" : "text-ink-soft"
                  }`}
                >
                  {t(`features.${key}.eyebrow`)}
                </p>
                <h3 className="mb-4 font-pixel text-[27px] leading-[1.05] tracking-[-0.04em]">
                  {t(`features.${key}.title`)}
                </h3>
                <span
                  className={`leading-[1.55] ${
                    isHighlighted ? "text-acid-ink/75" : "text-ink-soft"
                  }`}
                >
                  {t(`features.${key}.copy`)}
                </span>
              </article>
            );
          })}
        </div>
      </section>

      <section className="overflow-hidden bg-showcase text-showcase-ink">
        <div
          className={`${shell} grid min-h-[740px] grid-cols-[1.05fr_0.95fr] items-center gap-20 py-28 max-[850px]:grid-cols-1 max-[850px]:gap-14 max-[560px]:py-20`}
        >
          <div className="max-[850px]:text-center">
            <p className={`${sectionLabel} text-acid`}>{t("showcase.eyebrow")}</p>
            <h2 className={`${sectionHeading} mt-6 mb-8`}>
              {t("showcase.titleLine1")}
              <br />
              <em className="font-normal text-acid not-italic">{t("showcase.titleLine2")}</em>
            </h2>
            <p className="max-w-[600px] text-lg leading-[1.6] text-showcase-soft max-[850px]:mx-auto">
              {t("showcase.copy")}
            </p>
            <ul className="mt-8 grid list-none gap-3 p-0 font-bold max-[850px]:mx-auto max-[850px]:w-fit max-[850px]:text-left">
              <li>{t("showcase.ranking")}</li>
              <li>{t("showcase.history")}</li>
              <li>{t("showcase.moments")}</li>
            </ul>
          </div>
          <div
            className={`${phone} justify-self-center shadow-[16px_16px_0_var(--color-orange)] [transform:rotate(-2deg)]`}
            role="img"
            aria-label={t("showcase.statsLabel")}
          >
            <StatsPreview />
          </div>
        </div>
      </section>

      <section
        className={`${shell} grid grid-cols-[1.3fr_0.7fr] items-end gap-20 py-28 max-[850px]:grid-cols-1 max-[850px]:gap-8 max-[560px]:py-20`}
      >
        <div>
          <p className={sectionLabel}>{t("cta.eyebrow")}</p>
          <h2 className={`${sectionHeading} mt-6`}>
            {t("cta.titleLine1")}
            <br />
            {t("cta.titleLine2")}
          </h2>
        </div>
        <div>
          <p className="mb-8 text-lg leading-[1.55] text-ink-soft">
            {t("cta.copy")}
          </p>
          <AppLink>{t("cta.button")}</AppLink>
        </div>
      </section>

      <footer
        className={`${shell} grid min-h-[100px] grid-cols-[1fr_auto_1fr] items-center gap-x-6 border-t border-line py-6 text-[13px] text-ink-soft max-[560px]:grid-cols-1 max-[560px]:gap-4 max-[560px]:text-center`}
      >
        <Brand />
        <p className="text-center max-[560px]:m-0">
          {t.rich("footer", { privacy: richTags.privacy, terms: richTags.terms })}
        </p>
        <div className="flex items-center justify-end gap-4 max-[560px]:flex-col max-[560px]:gap-3">
          <LanguageSwitch />
          <p className="m-0">© {new Date().getFullYear()} Padelaso</p>
        </div>
      </footer>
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
