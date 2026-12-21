import { useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type HostInstance } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import { daysLeft, seasonName } from "@padelaso/domain/season-copy";
import type { GroupSeason, SeasonOption } from "@padelaso/domain/season-lifecycle";
import { seasonKeyOf } from "@padelaso/domain/seasons";
import { Body, breaksWord, useScrollIntoView } from "../components/ui";
import { useMessage } from "../i18n/message";
import { Combos, CombosPreview } from "../stats/combos";
import { Events } from "../stats/events";
import { Pairs } from "../stats/pairs";
import { PlayerFilter } from "../stats/player-filter";
import { Results } from "../stats/results";
import { SeasonNotice, useSeasonNotice } from "../stats/season-notice";
import { Sentence } from "../stats/sentence";
import { buildStatsView } from "../stats/stats-view";
import { theme, themedStyles } from "../theme";
import { EloSection } from "./elo";
import { SeasonSelector } from "./season-selector";
import type { GroupStatsData } from "./use-group-season";

const tabs = ["ranking", "pairs", "events"] as const;

/** What Temporada needs from the panel: the chosen player, and the Combos to place between its own parts. */
export interface SeasonSlots {
  selectedPlayer: string | null;
  combosPreview: ReactNode;
  combos: ReactNode;
}

export function StatsPanel({
  data,
  userId,
  season,
  options,
  onSelectSeason,
  notice,
  children,
}: {
  data: GroupStatsData;
  userId: string | undefined;
  /** The season to count; undefined for the whole history. */
  season?: GroupSeason;
  options: SeasonOption[];
  onSelectSeason: (seasonId: string) => void;
  /** Above the toggle: why there is no season to show. */
  notice?: ReactNode;
  /** Temporada's content. */
  children: (slots: SeasonSlots) => ReactNode;
}) {
  const t = useTranslations("stats");
  const native = useTranslations("native.stats");
  const format = useFormatter();
  const m = useMessage();
  const styles = useStyles();
  const { fontScale, width } = useWindowDimensions();
  // The label too long for an equal box even at the default text size (Catalan's «Esdeveniments»), and where.
  const [tooLong, setTooLong] = useState<string>();
  // The tabs grow up to 1.3×, less when their three labels wouldn't fit on the row: a letter is about 0.57 of the
  // text's 16 points wide, and 80 points go to the row's margins and gaps.
  const tabLetters = tabs.reduce((total, key) => total + t(`tabs.${key}`).length, 0);
  const tabScale = Math.max(1, Math.min(1.3, (width - 80) / (tabLetters * 16 * 0.57)));
  const combosList = useRef<HostInstance>(null);
  const scrollIntoView = useScrollIntoView();
  const [tab, setTab] = useState<(typeof tabs)[number]>("ranking");
  const [playerId, setPlayer] = useState<string | null>(null);
  // Ranking's parts, one at a time, as on the web: the season, the Elo table, the period's results.
  const [rawSection, setSection] = useState<"season" | "elo" | "results">("season");
  const sections = season ? (["season", "elo", "results"] as const) : (["elo", "results"] as const);
  const section = (sections as readonly string[]).includes(rawSection) ? rawSection : sections[0];
  const sectionLabel = { season: t("tabs.season"), elo: t("elo.title"), results: t("general.results") };

  const players = useMemo(() => new Map(data.players.map((player) => [player.id, player])), [data.players]);
  // A chosen player who has since been deleted counts as nobody chosen.
  const selectedPlayer = playerId !== null && players.has(playerId) ? playerId : null;
  const player = selectedPlayer ? players.get(selectedPlayer) : undefined;
  const view = useMemo(
    () =>
      buildStatsView({
        playerIds: [...players.keys()],
        matches: data.matches,
        events: data.events ?? [],
        votes: data.votes ?? [],
        selectedPlayer,
        period: season ? { season: seasonKeyOf(season), timeZone: season.timezone } : null,
      }),
    [players, data.matches, data.events, data.votes, selectedPlayer, season],
  );
  const seasonNotice = useSeasonNotice(
    userId,
    data.seasons,
    tab === "ranking" && section === "season" && Boolean(season),
  );

  // Two boxes about the period, two more about the chosen player or, for everyone, the group.
  const remaining = season?.status === "active" ? daysLeft(season) : null;
  const counters = [
    { label: t("counters.matches"), value: format.number(view.matchCount) },
    { label: t("counters.events"), value: data.events ? format.number(view.eventCount) : "—" },
    ...(player
      ? [
          {
            label: t("counters.winRate"),
            value: view.playerStats ? format.number(view.playerStats.winRate, { style: "percent" }) : "—",
          },
          { label: t("counters.streak"), value: format.number(Math.max(view.playerStats?.currentStreak ?? 0, 0)) },
        ]
      : [
          { label: t("counters.players"), value: format.number(view.results.length) },
          ...(remaining != null ? [{ label: t("counters.daysLeft"), value: format.number(remaining) }] : []),
        ]),
  ];
  // Four equal boxes only have room for whole words up to the default text size, and not for every word.
  const place = (label: string) => `${label} ${counters.length} ${fontScale} ${width}`;
  const snugCounters = counters.some(({ label }) => place(label) === tooLong);
  const wrapCounters = fontScale > 1 || snugCounters;
  // Events and votes can fail on their own: say so instead of showing nothing, and pull to refresh tries again.
  const combos = data.events ? (
    <Combos awards={view.awards} players={players} selectedPlayer={selectedPlayer} anchor={combosList} />
  ) : (
    <Body>{native("failed")}</Body>
  );
  const period = season ? m(seasonName(season)) : t("period.all");
  const sentence = !data.seasons.seasonsEnabled
    ? "sentence.noPeriod"
    : season
      ? "sentence.season"
      : "sentence.allTime";

  return (
    <>
      <View style={styles.header}>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {tabs.map((key) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: key === tab }}
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tab, key === tab && styles.tabActive]}
            >
              <Text style={[styles.tabText, key === tab && styles.tabTextActive]} maxFontSizeMultiplier={tabScale}>
                {t(`tabs.${key}`)}
              </Text>
            </Pressable>
          ))}
        </View>
        {/* One sentence holds the choices; each yellow word opens its picker. */}
        <Sentence>
          {t.rich(sentence, {
            view: t(`tabs.${tab}`),
            player: player?.name ?? t("sentence.everyone"),
            period,
            who: (chunks) => (
              <PlayerFilter key="who" players={data.players} selected={player} onSelect={setPlayer}>
                {chunks}
              </PlayerFilter>
            ),
            when: (chunks) => (
              <SeasonSelector
                key="when"
                groupId={data.group.id}
                options={options}
                selectedId={season?.id}
                onSelect={onSelectSeason}
              >
                {chunks}
              </SeasonSelector>
            ),
          })}
        </Sentence>
        {/* The key draws the boxes again when the layout changes: back in equal ones, they'd keep their old widths. */}
        <View key={String(wrapCounters)} style={[styles.counters, wrapCounters && styles.countersWrapped]}>
          {counters.map(({ label, value }) => (
            <View
              key={label}
              accessible
              accessibilityLabel={`${value} ${label}`}
              style={[styles.counter, wrapCounters ? styles.counterWrapped : styles.counterEqual]}
            >
              <Text style={styles.count} numberOfLines={1} adjustsFontSizeToFit>
                {value}
              </Text>
              <Text
                style={styles.caption}
                numberOfLines={2}
                onTextLayout={
                  wrapCounters
                    ? undefined
                    : ({ nativeEvent: { lines } }) => {
                        if (breaksWord(lines)) setTooLong(place(label));
                      }
                }
              >
                {/* A word per line, as in the equal boxes, so all four still fit in a row on most phones. */}
                {snugCounters ? label.replace(" ", "\n") : label}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {tab === "ranking" && (
        <>
          {!season && notice}
          <View accessibilityRole="radiogroup" accessibilityLabel={t("tabs.ranking")} style={styles.sections}>
            {sections.map((key) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: key === section }}
                key={key}
                onPress={() => setSection(key)}
                style={[styles.section, key === section && styles.sectionActive]}
              >
                <Text
                  style={[styles.sectionText, key === section && styles.sectionTextActive]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {sectionLabel[key]}
                </Text>
              </Pressable>
            ))}
          </View>
          {section === "season" && (
            <>
              {seasonNotice.notice && (
                <SeasonNotice groupId={data.group.id} notice={seasonNotice.notice} onDismiss={seasonNotice.dismiss} />
              )}
              {children({
                selectedPlayer,
                combos,
                combosPreview: (
                  <CombosPreview
                    awards={view.awards}
                    players={players}
                    selectedPlayer={selectedPlayer}
                    onSeeAll={scrollIntoView ? () => scrollIntoView(combosList.current) : undefined}
                  />
                ),
              })}
            </>
          )}
          {section === "elo" && <EloSection data={data} selectedPlayer={selectedPlayer} />}
          {section === "results" && (
            <>
              <Results groupId={data.group.id} view={view} players={players} player={player} period={period} />
              {!data.votes && <Body>{native("failed")}</Body>}
              {/* Combos live in Temporada when there is one. */}
              {!season && (data.events || data.votes) && combos}
            </>
          )}
        </>
      )}
      {tab === "pairs" && (
        <Pairs groupId={data.group.id} view={view} players={players} selectedPlayer={selectedPlayer} />
      )}
      {tab === "events" &&
        (data.events ? (
          <Events groupId={data.group.id} view={view} players={players} selectedPlayer={selectedPlayer} />
        ) : (
          <Body>{native("failed")}</Body>
        ))}
    </>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    header: {
      backgroundColor: colors.court,
      gap: 20,
      marginTop: -22,
      marginHorizontal: -16,
      paddingHorizontal: 16,
      paddingBottom: 24,
      borderBottomWidth: colors.headerRule,
      borderColor: colors.line,
    },
    tabs: { flexDirection: "row", gap: 24, borderBottomWidth: 2, borderBottomColor: "rgba(255, 255, 255, 0.3)" },
    // The underline sits over the row's own line.
    tab: {
      minHeight: 44,
      justifyContent: "center",
      marginBottom: -2,
      borderBottomWidth: 4,
      borderBottomColor: "transparent",
    },
    tabActive: { borderBottomColor: colors.sun },
    tabText: { fontFamily: theme.font.bold, fontSize: 16, color: "rgba(255, 255, 255, 0.8)" },
    tabTextActive: { color: "#ffffff" },
    counters: { flexDirection: "row", alignItems: "stretch", gap: 8 },
    countersWrapped: { flexWrap: "wrap" },
    counterEqual: { flex: 1, minWidth: 0 },
    // As wide as its text; the ones that don't fit go to the next row.
    counterWrapped: { flexGrow: 1, maxWidth: "100%" },
    counter: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: "#ffffff55",
      backgroundColor: "#ffffff20",
      borderRadius: 14,
    },
    count: { fontFamily: theme.font.heading, fontSize: 24, color: "white", fontVariant: ["tabular-nums"] },
    caption: { fontFamily: theme.font.body, fontSize: 12, color: "white" },
    sections: {
      flexDirection: "row",
      borderRadius: 999,
      borderColor: colors.line,
      borderWidth: 3,
      padding: theme.space.xs,
      backgroundColor: colors.surface,
    },
    section: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 999 },
    sectionActive: { backgroundColor: colors.text },
    sectionText: { fontFamily: theme.font.bold, fontSize: 13, color: colors.muted },
    sectionTextActive: { color: colors.background },
  }),
);
