import { useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type HostInstance } from "react-native";
import { useFormatter, useTranslations } from "use-intl";
import { FUN_AWARD_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import {
  computeFunAwards,
  filterEventsToMatches,
  getEventLeaderboards,
  getGroupResults,
  getMvpRankings,
  getPairStats,
} from "@padelaso/domain/stats";
import { getSeasonMatches, seasonKeyOf } from "@padelaso/domain/seasons";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import { daysLeft } from "@padelaso/domain/season-copy";
import { Ball } from "../components/ball";
import { Action, Body, Card, Heading, useScrollIntoView } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles } from "../theme";
import { Sheet } from "../components/sheet";
import { EloSection } from "./elo";
import { Combos, CombosPreview, MvpAndAwards } from "../stats/stats-screen";
import type { GroupStatsData } from "./use-group-season";

const tabs = ["ranking", "pairs", "events"] as const;

export function StatsPanel({
  data,
  season,
  picker,
  children,
}: {
  data: GroupStatsData;
  season?: GroupSeason;
  picker: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("stats");
  const common = useTranslations("common");
  const combosList = useRef<HostInstance>(null);
  const scrollIntoView = useScrollIntoView();
  const native = useTranslations("native.season");
  const format = useFormatter();
  const styles = useStyles();
  const m = useMessage();
  const [tab, setTab] = useState<(typeof tabs)[number]>("ranking");
  const [playerId, setPlayer] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // Ranking's parts, one at a time, as on the web: the season, the Elo table, the period's results.
  const [rawSection, setSection] = useState<"season" | "elo" | "results">("season");
  const sections = season ? (["season", "elo", "results"] as const) : (["elo", "results"] as const);
  const section = (sections as readonly string[]).includes(rawSection) ? rawSection : sections[0];
  const sectionLabel = { season: t("tabs.season"), elo: t("elo.title"), results: t("general.results") };
  const players = useMemo(() => new Map(data.players.map((p) => [p.id, p])), [data.players]);
  const player = playerId ? players.get(playerId) : undefined;
  const name = (id: string) => {
    const p = players.get(id);
    return p ? p.emoji + " " + p.name : common("deletedPlayer");
  };
  const choose = (id: string | null) => {
    setOpen(false);
    setPlayer(id);
  };
  const matches = useMemo(
    () =>
      season
        ? getSeasonMatches(data.matches, { season: seasonKeyOf(season), timeZone: season.timezone })
        : data.matches,
    [data.matches, season],
  );
  const events = useMemo(
    () => data.events && filterEventsToMatches(data.events, matches).filter((e) => !player || e.playerId === player.id),
    [data.events, matches, player],
  );
  const results = useMemo(
    () => getGroupResults(player ? [player.id] : [...players.keys()], matches),
    [player, players, matches],
  );
  const pairs = useMemo(
    () =>
      tab === "pairs"
        ? getPairStats(matches).filter((p) => !player || p.player1Id === player.id || p.player2Id === player.id)
        : [],
    [matches, player, tab],
  );
  // Resultados' MVP, and Combos (in Temporada when there is one), for the period and the chosen player's events, as on the web.
  const mvp = useMemo(() => {
    if (section !== "results" || !data.votes) return [];
    const ids = new Set(matches.map((match) => match.id));
    return getMvpRankings(data.votes.filter((vote) => ids.has(vote.matchId)));
  }, [data.votes, matches, section]);
  const awards = useMemo(
    () =>
      section !== "elo" && events
        ? computeFunAwards(events, FUN_AWARD_CONFIGS).filter((award) => award.leaders.length > 0)
        : [],
    [events, section],
  );
  const boards = useMemo(
    () => (tab === "events" && events ? getEventLeaderboards(events, matches) : []),
    [events, matches, tab],
  );
  const count = player
    ? matches.filter((match) => match.team1.includes(player.id) || match.team2.includes(player.id)).length
    : matches.length;
  // Two boxes about the period, two more about the chosen player or, for everyone, the group.
  const mine = player ? results[0] : undefined;
  const remaining = season?.status === "active" ? daysLeft(season) : null;
  const counters = [
    { label: t("counters.matches"), value: format.number(count) },
    { label: t("counters.events"), value: events ? format.number(events.length) : "—" },
    ...(player
      ? [
          { label: t("counters.winRate"), value: mine ? format.number(mine.winRate, { style: "percent" }) : "—" },
          { label: t("counters.streak"), value: format.number(Math.max(mine?.currentStreak ?? 0, 0)) },
        ]
      : [
          { label: t("counters.players"), value: format.number(results.length) },
          ...(remaining != null ? [{ label: t("counters.daysLeft"), value: format.number(remaining) }] : []),
        ]),
  ];
  return (
    <>
      <View style={styles.header}>
        <View style={styles.row}>
          {picker}
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.filter}>
            <Text style={styles.filterText} numberOfLines={1}>
              {player?.name ?? t("playerFilter.all")}
            </Text>
            <Text style={styles.filterText}>▾</Text>
          </Pressable>
        </View>
        <Sheet title={t("playerFilter.title")} visible={open} onClose={() => setOpen(false)}>
          <Action label={t("playerFilter.all")} outline={!!player} onPress={() => choose(null)} />
          {data.players.map((p) => (
            <Action key={p.id} label={name(p.id)} outline={player?.id !== p.id} onPress={() => choose(p.id)} />
          ))}
        </Sheet>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {tabs.map((key) => (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: key === tab }}
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tab, key === tab && styles.active]}
            >
              <Text style={[styles.label, key === tab && styles.selected]}>{t(`tabs.${key}`)}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.counters}>
          {counters.map(({ label, value }) => (
            <View key={label} accessible accessibilityLabel={`${value} ${label}`} style={styles.counter}>
              <Text style={styles.count} numberOfLines={1} adjustsFontSizeToFit>
                {value}
              </Text>
              <Text style={styles.caption} numberOfLines={2}>
                {label}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {tab === "ranking" && (
        <>
          {/* Without a season, its notice or the Hall of Fame link sits above the toggle. */}
          {!season && children}
          <View accessibilityRole="radiogroup" accessibilityLabel={t("tabs.ranking")} style={styles.tabs}>
            {sections.map((key) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: key === section }}
                key={key}
                onPress={() => setSection(key)}
                style={[styles.tab, key === section && styles.active]}
              >
                <Text style={[styles.label, key === section && styles.selected]} numberOfLines={1}>
                  {sectionLabel[key]}
                </Text>
              </Pressable>
            ))}
          </View>
          {section === "season" && (
            <>
              <CombosPreview
                awards={awards}
                players={players}
                selectedPlayer={playerId}
                onSeeAll={scrollIntoView ? () => scrollIntoView(combosList.current) : undefined}
              />
              {children}
              <Combos awards={awards} players={players} selectedPlayer={playerId} anchor={combosList} />
            </>
          )}
          {section === "elo" && <EloSection groupId={data.group.id} />}
          {section === "results" && (
            <>
              <Heading>{t("general.results")}</Heading>
              {!results.length && <Body muted>{t("general.noResults")}</Body>}
              {results.map((r) => (
                <Card key={r.playerId}>
                  <Body>{name(r.playerId)}</Body>
                  <Body muted>{t("general.record", { wins: r.wins, losses: r.losses, matches: r.matches })}</Body>
                </Card>
              ))}
              <MvpAndAwards
                groupId={data.group.id}
                mvp={mvp}
                awards={season ? [] : awards}
                players={players}
                selectedPlayer={playerId}
              />
            </>
          )}
        </>
      )}
      {tab === "pairs" && (
        <>
          <Heading>{t("pairs.ranking")}</Heading>
          {!pairs.length && (
            <>
              <Ball />
              <Body muted>{t("pairs.empty")}</Body>
            </>
          )}
          {pairs.map((pair, i) => (
            <Card key={pair.player1Id + ":" + pair.player2Id}>
              <Body>
                {i + 1} · {name(pair.player1Id)} · {name(pair.player2Id)}
              </Body>
              <Body muted>{t("general.record", { wins: pair.wins, losses: pair.losses, matches: pair.matches })}</Body>
            </Card>
          ))}
        </>
      )}
      {tab === "events" &&
        (!events ? (
          <Body>{native("failed")}</Body>
        ) : !boards.length ? (
          <>
            <Ball />
            <Body muted>{t("events.empty")}</Body>
          </>
        ) : (
          boards.map((board) => {
            const config = getEventConfig(board.type);
            return (
              <Card key={board.type}>
                <Heading>
                  {config.emoji} {m(config.label)}
                </Heading>
                {board.entries.map((entry) => (
                  <View key={entry.playerId} style={styles.row}>
                    <View style={styles.flex}>
                      <Body>{name(entry.playerId)}</Body>
                    </View>
                    <Body>
                      {entry.count} ·{" "}
                      {entry.eligible
                        ? t("events.perMatch", { value: format.number(entry.perMatch, { maximumFractionDigits: 1 }) })
                        : "—"}
                    </Body>
                  </View>
                ))}
              </Card>
            );
          })
        ))}
    </>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    header: {
      backgroundColor: colors.court,
      gap: 16,
      marginTop: -22,
      marginHorizontal: -16,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 22,
      borderBottomWidth: colors.headerRule,
      borderColor: colors.line,
    },
    row: { flexDirection: "row", alignItems: "stretch", gap: 12 },
    flex: { flex: 1 },
    filter: {
      flex: 1,
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 6,
      backgroundColor: "white",
      minHeight: 48,
      borderWidth: 3,
      borderColor: colors.ink,
      borderRadius: 28,
      paddingHorizontal: 10,
      boxShadow: colors.shadow,
    },
    filterText: { flexShrink: 1, color: colors.ink, fontFamily: theme.font.bold, fontSize: 15 },
    tabs: {
      flexDirection: "row",
      borderRadius: 999,
      borderColor: colors.line,
      borderWidth: 3,
      padding: theme.space.xs,
      backgroundColor: colors.surface,
    },
    tab: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 40, borderRadius: 999 },
    active: { backgroundColor: colors.text },
    label: { fontFamily: theme.font.bold, fontSize: 14, color: colors.muted },
    selected: { color: colors.background },
    counters: { flexDirection: "row", alignItems: "stretch", gap: 8 },
    counter: {
      flex: 1,
      minWidth: 0,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: "#ffffff55",
      backgroundColor: "#ffffff20",
      borderRadius: 14,
    },
    count: { fontFamily: theme.font.heading, fontSize: 24, color: "white", fontVariant: ["tabular-nums"] },
    caption: { fontFamily: theme.font.body, fontSize: 12, color: "white" },
  }),
);
