import { BarChart3, Home, Plus, Trophy, UsersRound } from "lucide-react";
import { useTranslations } from "next-intl";

const phoneScreen =
  "flex aspect-[430/932] w-full flex-col overflow-hidden rounded-[31px] bg-[#080b08] font-pixel text-[#f5f5ed]";
const previewContent = "flex min-h-0 flex-1 flex-col px-[15px] pt-6";
const overline =
  "mb-1 text-[10px] font-extrabold tracking-[0.13em] text-[#8ee000] uppercase";
const sectionHeading =
  "flex items-center justify-between text-[9px] tracking-[0.09em] text-[#a4a79f] uppercase";

const matches = [
  {
    date: "yesterday",
    score: "6-4 3-6 10-7",
    winners: "Marc · Dani",
    losers: "Àlex · Javi",
    event: "comeback",
  },
  {
    date: "august12",
    score: "6-2 6-3",
    winners: "Pau · Javi",
    losers: "Marc · Àlex",
    event: "vibora",
  },
  {
    date: "august7",
    score: "7-5 6-4",
    winners: "Dani · Pau",
    losers: "Nil · Javi",
    event: "fall",
  },
] as const;

const ranking = [
  { place: 1, player: "🦊 Marc", matches: 18, streak: "+4", score: "68%" },
  { place: 2, player: "🐙 Pau", matches: 21, streak: "+2", score: "62%" },
  { place: 3, player: "🦁 Dani", matches: 16, streak: "+1", score: "59%" },
  { place: 4, player: "🐻 Javi", matches: 24, streak: "-1", score: "54%" },
  { place: 5, player: "🐸 Àlex", matches: 19, streak: "-2", score: "48%" },
];

const previewNavItems = [
  { icon: Home, id: "home" },
  { icon: Trophy, id: "matches" },
  { icon: Plus, id: "new" },
  { icon: UsersRound, id: "players" },
  { icon: BarChart3, id: "stats" },
] as const;

function PreviewNav({ active }: { active: "home" | "stats" }) {
  const t = useTranslations("previews.nav");
  return (
    <div className="grid min-h-[58px] grid-cols-5 border-t border-[#252a24] bg-[#080b08] px-[5px] pt-[7px] pb-[5px]">
      {previewNavItems.map(({ icon: Icon, id }) => (
        <div
          className={`flex flex-col items-center justify-center gap-[3px] text-[7px] ${
            active === id ? "text-[#79dc0c]" : "text-[#8d918a]"
          }`}
          key={id}
        >
          <Icon aria-hidden="true" size={17} strokeWidth={2} />
          <span>{t(id)}</span>
        </div>
      ))}
    </div>
  );
}

export function DashboardPreview() {
  const t = useTranslations("previews");
  return (
    <div className={phoneScreen} aria-hidden="true">
      <div className={previewContent}>
        <p className={overline}>{t("group")}</p>
        <div className="flex items-center justify-between">
          <div className="flex flex-col">
            <strong className="text-[25px] leading-none">Padelaso</strong>
            <span className="mt-[5px] text-[10px] text-[#999d96]">
              {t("groupSummary")}
            </span>
          </div>
          <span className="grid size-[42px] place-items-center rounded-full border border-[#30362f] bg-[#161b16] text-[22px]">
            🎾
          </span>
        </div>

        <div className="my-6 mb-[27px] grid min-h-[50px] w-full place-items-center rounded-[7px] bg-[#72db00] text-[15px] font-[850] text-[#233315] shadow-[0_5px_0_#466e15]">
          {t("addMatch")}
        </div>

        <div className={sectionHeading}>
          <span>{t("recentMatches")}</span>
          <span className="normal-case tracking-normal text-[#73d900]">{t("seeAll")}</span>
        </div>

        <div className="mt-2.5 grid gap-2.5">
          {matches.map(({ date, score, winners, losers, event }) => (
            <div
              className="overflow-hidden rounded-[18px] border border-[#32342e] bg-[#24251f]"
              key={`${date}-${score}`}
            >
              <div className="flex min-h-[35px] items-center justify-between border-b border-[#3a3b35] px-3.5 text-[9px] text-[#a9aaa4] uppercase">
                <span>{t(date)}</span>
                <strong className="text-sm text-white">{score}</strong>
              </div>
              <div className="flex min-h-[42px] items-center justify-between px-3.5 text-[11px]">
                <strong>{winners}</strong>
                <span className="text-[8px] text-[#898b85] uppercase">{t("versus")}</span>
                <span className="text-[#898b85]">{losers}</span>
              </div>
              <div className="min-h-[27px] border-t border-[#3a3b35] px-3.5 pt-[7px] pb-1.5 text-[9px] text-[#a8aaa4]">
                {t(event)}
              </div>
            </div>
          ))}
        </div>
      </div>
      <PreviewNav active="home" />
    </div>
  );
}

export function StatsPreview() {
  const t = useTranslations("previews");
  return (
    <div className={phoneScreen} aria-hidden="true">
      <div className={previewContent}>
        <p className={overline}>{t("group")}</p>
        <div className="mb-[18px] flex flex-col">
          <strong className="text-[25px] leading-none">{t("statsTitle")}</strong>
          <span className="mt-[5px] text-[10px] text-[#999d96]">
            {t("statsSubtitle")}
          </span>
        </div>

        <div className="grid min-h-[42px] grid-cols-3 items-center rounded-[10px] border border-[#343831] bg-[#242620] p-1 text-center text-[10px] text-[#9b9e97]">
          <strong className="grid h-8 place-items-center rounded-[7px] bg-[#080b08] text-white">
            {t("overall")}
          </strong>
          <span>{t("pairs")}</span>
          <span>{t("events")}</span>
        </div>

        <div className="my-4 mb-[18px] flex min-h-16 items-center justify-between rounded-[18px] border border-[#33451b] bg-[#11190b] px-[13px] py-[11px]">
          <div className="flex flex-col">
            <span className="text-[8px] font-extrabold tracking-[0.08em] text-[#79dc0c] uppercase">
              {t("hotStreak")}
            </span>
            {/* eslint-disable-next-line i18next/no-literal-string -- a sample player's name, the same in every language */}
            <strong className="mt-1 text-[15px]">🦊 Marc</strong>
          </div>
          <span className="rounded-full bg-[#72db00] px-2 pt-[5px] pb-1 text-[10px] text-[#32451e]">
            {t("streakWins")}
          </span>
        </div>

        <div className={`${sectionHeading} mb-2`}>
          <span>{t("groupRanking")}</span>
          <span className="tracking-normal text-[#9b9e97] normal-case">{t("minMatches")}</span>
        </div>

        <div className="overflow-hidden rounded-[18px] border border-[#33352f] bg-[#24251f]">
          {ranking.map(({ place, player, matches, streak, score }) => (
            <div
              className="grid min-h-[52px] grid-cols-[22px_1fr_auto] items-center border-b border-[#3a3b35] px-3 py-1.5 last:border-b-0"
              key={player}
            >
              <span className="text-sm font-[850] text-[#79dc0c]">{place}</span>
              <div className="flex flex-col">
                <strong className="text-[11px]">{player}</strong>
                <span className="mt-[3px] text-[7px] text-[#9b9e97]">
                  {t("rankingDetail", { matches, streak })}
                </span>
              </div>
              <strong className="flex flex-col text-right text-[17px]">
                {score}
                <small className="text-[6px] font-medium tracking-[0.05em] text-[#8d918a] uppercase">
                  {t("wins")}
                </small>
              </strong>
            </div>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="flex min-h-[66px] flex-col justify-center gap-[5px] rounded-[15px] border border-[#33352f] bg-[#24251f] p-2.5">
            <span className="text-[8px] text-[#9b9e97]">{t("mostAccurate")}</span>
            <strong className="text-[10px]">{t("mostAccurateValue")}</strong>
          </div>
          <div className="flex min-h-[66px] flex-col justify-center gap-[5px] rounded-[15px] border border-[#33352f] bg-[#24251f] p-2.5">
            <span className="text-[8px] text-[#9b9e97]">{t("showman")}</span>
            <strong className="text-[10px]">{t("showmanValue")}</strong>
          </div>
        </div>
      </div>
      <PreviewNav active="stats" />
    </div>
  );
}
