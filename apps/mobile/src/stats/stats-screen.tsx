import { useCallback, useRef, useState, type ReactNode, type Ref } from "react";
import { Pressable, StyleSheet, Text, View, type HostInstance } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useFormatter, useTranslations } from "use-intl";
import type { GroupPlayer, PlayerSummary } from "@padelaso/data/queries";
import { FUN_AWARD_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { daysLeft, seasonName } from "@padelaso/domain/season-copy";
import { buildSeasonOptions, defaultSeasonId } from "@padelaso/domain/season-lifecycle";
import { seasonKeyOf } from "@padelaso/domain/seasons";
import { getRecentForm, rankUnlockedCombos, type EventLeaderboardEntry, type FunAwardResult } from "@padelaso/domain/stats";
import type { Match, MatchEventType } from "@padelaso/domain/types";
import { Avatar } from "../components/avatar";
import { Action, Body, GroupNotReady, GroupScreen, TextLink, useStyles as useUIStyles } from "../components/ui";
import { Sheet } from "../components/sheet";
import { EloLink } from "../competition/elo";
import { SeasonSelector } from "../competition/season-selector";
import { useGroupStats } from "../competition/use-group-season";
import { useMessage } from "../i18n/message";
import type { WriteMessage } from "@padelaso/i18n/message";
import { useTeamName } from "../i18n/team";
import { MatchRow } from "../matches/matches";
import { theme, themedStyles, useColors } from "../theme";
import { buildStatsView, type StatsView } from "./stats-view";

type Tab = "general" | "pairs" | "events";
const TABS: Tab[] = ["general", "pairs", "events"];
type Players = ReadonlyMap<string, GroupPlayer>;
type Named = ReadonlyMap<string, PlayerSummary>;

/**
 * The web's Stats page on the phone (MAR-613): General, Parejas and Eventos,
 * filtered by player and by period (the whole history, as the web counts
 * them, or one season). Every number comes from `buildStatsView`, which calls
 * the same `@padelaso/domain` functions as the web.
 */
export function StatsScreen({ id }: { id: string }) {
  const styles = useStyles();
  const format = useFormatter();
  const { state, refreshing, refresh, retry } = useGroupStats(id);
  // Back from a match (a vote, a finished match), a player or another screen: read again, so the numbers are current.
  const shown = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (shown.current) refresh();
      shown.current = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `refresh` is a new function every render; the load it runs is keyed by `id`.
    }, [id]),
  );
  const [tab, setTab] = useState<Tab>("general");
  // null: the whole history; otherwise the picked season's id.
  const [seasonChoice, setSeasonChoice] = useState<string | null>(null);
  const [playerChoice, setPlayerChoice] = useState<string | null>(null);
  const t = useTranslations("native.stats");
  const stats = useTranslations("stats");
  const m = useMessage();
  if (state.status !== "ready")
    return <GroupNotReady state={state} retry={retry} loading={t("loading")} failed={t("failed")} />;
  const { data } = state;
  const players: Players = new Map(data.players.map((player) => [player.id, player]));

  if (data.matches.length === 0)
    return (
      <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
        <Text style={styles.bigEmoji}>📊</Text>
        <Body muted>{stats("empty.title")}</Body>
        {data.seasons.seasonsEnabled && (
          <Action
            label={stats("empty.recordMatch")}
            onPress={() => router.push({ pathname: "/groups/[id]/matches/new", params: { id } })}
          />
        )}
      </GroupScreen>
    );

  // A player deleted on refresh, or a season no longer listed, falls back to everyone and the whole history.
  const selectedPlayer = playerChoice && players.has(playerChoice) ? playerChoice : null;
  const options = data.seasons.seasonsEnabled ? buildSeasonOptions(data.seasons, data.tables) : [];
  const season = options.find((option) => option.selectable && option.season.id === seasonChoice)?.season;
  const view = buildStatsView({
    playerIds: data.players.map((player) => player.id),
    matches: data.matches,
    events: data.events,
    votes: data.votes,
    selectedPlayer,
    period: season ? { season: seasonKeyOf(season), timeZone: season.timezone } : null,
  });
  const period = season ? m(seasonName(season)) : stats("period.all");
  const firstSeason = defaultSeasonId(options);
  // Two boxes about the period, two more about the chosen player or, for everyone, the group.
  const remaining = season?.status === "active" ? daysLeft(season) : null;

  return (
    <GroupScreen stale={state.stale} refreshing={refreshing} refresh={refresh}>
      <View style={styles.controls}>
        <PlayerFilter players={data.players} selected={selectedPlayer} onSelect={setPlayerChoice} />
        {firstSeason && (
          <View accessibilityRole="radiogroup" accessibilityLabel={t("period")} style={styles.segments}>
            <Segment
              role="radio"
              label={stats("period.all")}
              selected={!season}
              onPress={() => setSeasonChoice(null)}
            />
            <Segment
              role="radio"
              label={stats("tabs.season")}
              selected={Boolean(season)}
              onPress={() => setSeasonChoice(season?.id ?? firstSeason)}
            />
          </View>
        )}
        {season && <SeasonSelector options={options} selectedId={season.id} onSelect={setSeasonChoice} />}
      </View>

      <View accessibilityRole="tablist" accessibilityLabel={t("view")} style={styles.segments}>
        {TABS.map((value) => (
          <Segment
            key={value}
            role="tab"
            label={stats(value === "general" ? "tabs.general" : value === "pairs" ? "tabs.pairs" : "tabs.events")}
            selected={tab === value}
            onPress={() => setTab(value)}
          />
        ))}
      </View>

      <View style={styles.counters}>
        <Counter value={view.matchCount} label={stats("counters.matches")} />
        <Counter value={view.eventCount} label={stats("counters.events")} />
        {selectedPlayer ? (
          <>
            <Counter
              value={view.playerStats ? format.number(view.playerStats.winRate, { style: "percent" }) : "—"}
              label={stats("counters.winRate")}
            />
            <Counter value={Math.max(view.playerStats?.currentStreak ?? 0, 0)} label={stats("counters.streak")} />
          </>
        ) : (
          <>
            <Counter value={view.results.length} label={stats("counters.players")} />
            {remaining != null && <Counter value={remaining} label={stats("counters.daysLeft")} />}
          </>
        )}
      </View>

      {tab === "general" ? (
        <GeneralTab groupId={id} view={view} players={players} selectedPlayer={selectedPlayer} period={period} />
      ) : tab === "pairs" ? (
        <PairsTab view={view} players={players} selectedPlayer={selectedPlayer} />
      ) : (
        <EventsTab groupId={id} view={view} players={players} selectedPlayer={selectedPlayer} />
      )}
    </GroupScreen>
  );
}

function openPlayer(groupId: string, playerId: string) {
  router.push({ pathname: "/groups/[id]/players/[playerId]", params: { id: groupId, playerId } });
}

function Segment({
  role,
  label,
  selected,
  onPress,
}: {
  role: "tab" | "radio";
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "tab" ? { selected } : { checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.segment, selected && styles.segmentSelected, pressed && ui.pressed]}
    >
      <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function Counter({ value, label }: { value: number | string; label: string }) {
  const ui = useUIStyles();
  const styles = useStyles();
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} style={[ui.card, styles.counter]}>
      <Text style={styles.counterValue}>{value}</Text>
      <Text style={[styles.small, styles.muted, styles.centered]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

/** «Todos» or one player, as the web's player filter drawer. */
function PlayerFilter({
  players,
  selected,
  onSelect,
}: {
  players: GroupPlayer[];
  selected: string | null;
  onSelect: (playerId: string | null) => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const t = useTranslations("native.stats");
  const filter = useTranslations("stats.playerFilter");
  const player = players.find((candidate) => candidate.id === selected);
  const choose = (playerId: string | null) => {
    setOpen(false);
    onSelect(playerId);
  };
  const option = (key: string, label: string, isSelected: boolean, playerId: string | null) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      onPress={() => choose(playerId)}
      style={({ pressed }) => [styles.option, isSelected && styles.optionSelected, pressed && ui.pressed]}
    >
      <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>{label}</Text>
    </Pressable>
  );
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("filter", { name: player ? player.name : filter("all") })}
        accessibilityHint={t("filterHint")}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.filter, pressed && ui.pressed]}
      >
        <Text style={[styles.filterText, styles.shrink]} numberOfLines={2}>
          {player ? `${player.emoji} ${player.name}` : filter("all")}
        </Text>
        <Text style={styles.filterText}>▾</Text>
      </Pressable>
      <Sheet visible={open} title={filter("title")} onClose={() => setOpen(false)}>
        {option("all", filter("all"), selected === null, null)}
        {players.map((candidate) =>
          option(candidate.id, `${candidate.emoji} ${candidate.name}`, candidate.id === selected, candidate.id),
        )}
      </Sheet>
    </>
  );
}

/** A box that shows or hides its content, like the web's MVP: an icon tile, the title, a chevron. */
function Collapsible({
  title,
  icon,
  tint,
  children,
}: {
  title: string;
  icon: string;
  tint: string;
  children: ReactNode;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  return (
    <View style={[ui.card, styles.box]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.boxHeader, pressed && ui.pressed]}
      >
        <View style={[styles.boxIcon, { backgroundColor: tint }]}>
          <Text style={styles.boxEmoji}>{icon}</Text>
        </View>
        <Text accessibilityRole="header" style={styles.boxTitle}>
          {title}
        </Text>
        <Text style={[styles.grow, styles.boxChevron]}>{open ? "▴" : "▾"}</Text>
      </Pressable>
      {open && <View style={styles.boxBody}>{children}</View>}
    </View>
  );
}

/** «MVP», folded until tapped, then «Combos»: on the Stats screen and in the Stats tab's Resultados. */
export function MvpAndAwards({
  groupId,
  mvp,
  awards,
  players,
  selectedPlayer,
}: {
  groupId: string;
  mvp: readonly { playerId: string; count: number }[];
  awards: readonly FunAwardResult[];
  players: Named;
  selectedPlayer: string | null;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const colors = useColors();
  return (
    <>
      {mvp.length > 0 && (
        <Collapsible title="MVP" icon="🏆" tint={colors.sun}>
          {mvp.slice(0, 3).map((entry, index) => {
            const voted = players.get(entry.playerId);
            if (!voted) return null;
            return (
              <Pressable
                key={entry.playerId}
                accessibilityRole="button"
                accessibilityLabel={`${index + 1}. ${voted.name}. ${t("votes", { count: entry.count })}`}
                onPress={() => openPlayer(groupId, voted.id)}
                style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
              >
                <Text style={styles.rank}>{index + 1}</Text>
                <Text style={styles.emoji}>{voted.emoji}</Text>
                <Text style={[styles.name, styles.grow]} numberOfLines={2}>
                  {voted.name}
                </Text>
                <Text style={[styles.small, styles.muted]}>{t("votes", { count: entry.count })}</Text>
              </Pressable>
            );
          })}
        </Collapsible>
      )}

      <Combos awards={awards} players={players} selectedPlayer={selectedPlayer} />
    </>
  );
}

function SectionTitle({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={[styles.small, styles.muted, styles.caps]}>
      {children}
    </Text>
  );
}

function GeneralTab({
  groupId,
  view,
  players,
  selectedPlayer,
  period,
}: {
  groupId: string;
  view: StatsView;
  players: Players;
  selectedPlayer: string | null;
  period: string;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const hint = useTranslations("native.players");
  const player = selectedPlayer ? players.get(selectedPlayer) : undefined;
  return (
    <View style={styles.tab}>
      {player && view.playerStats && (
        <View style={[ui.card, styles.personal]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${player.name}. ${t("personalStats")}`}
            accessibilityHint={hint("rowHint")}
            onPress={() => openPlayer(groupId, player.id)}
            style={({ pressed }) => [styles.rowStart, pressed && ui.pressed]}
          >
            <Text style={styles.emoji}>{player.emoji}</Text>
            <View style={styles.grow}>
              <Text style={styles.name} numberOfLines={2}>
                {player.name}
              </Text>
              <Text style={[styles.small, styles.muted]}>{t("personalStats")}</Text>
            </View>
          </Pressable>
          <View style={styles.counters}>
            <Figure value={view.playerStats.matches} label={t("matches")} />
            <Figure value={view.playerStats.wins} label={t("wins")} tone="up" />
            <Figure value={view.playerStats.losses} label={t("losses")} tone="down" />
          </View>
        </View>
      )}

      {/* Elo is the group's one ranking, always the whole history: its own screen. */}
      <EloLink groupId={groupId} />

      {selectedPlayer ? (
        <View style={styles.section}>
          <SectionTitle>{t("matches")}</SectionTitle>
          {view.playerMatches.length === 0 ? (
            <Body muted>{t("noResults")}</Body>
          ) : (
            view.playerMatches.map((match) => (
              <MatchRow key={match.id} groupId={groupId} match={match} players={players} />
            ))
          )}
        </View>
      ) : (
        <View style={styles.section}>
          <SectionTitle>{t("results")}</SectionTitle>
          <Text style={[styles.small, styles.muted]}>{t("resultsIntro", { period })}</Text>
          {view.results.length === 0 ? (
            <Body muted>{t("noResults")}</Body>
          ) : (
            view.results.map((stats) => {
              const rowPlayer = players.get(stats.playerId);
              return rowPlayer ? (
                <ResultRow
                  key={stats.playerId}
                  groupId={groupId}
                  player={rowPlayer}
                  stats={stats}
                  matches={view.matches}
                />
              ) : null;
            })
          )}
        </View>
      )}

      <MvpAndAwards groupId={groupId} mvp={view.mvp} awards={view.awards} players={players} selectedPlayer={selectedPlayer} />
    </View>
  );
}

function Figure({ value, label, tone }: { value: number; label: string; tone?: "up" | "down" }) {
  const styles = useStyles();
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} style={styles.figure}>
      <Text style={[styles.figureValue, tone === "up" && styles.up, tone === "down" && styles.down]}>{value}</Text>
      <Text style={[styles.small, styles.muted, styles.centered]}>{label}</Text>
    </View>
  );
}

/** «Resultados»: a record, not a ranking, so it has no position (as on web). */
function ResultRow({
  groupId,
  player,
  stats,
  matches,
}: {
  groupId: string;
  player: GroupPlayer;
  stats: StatsView["results"][number];
  matches: Match[];
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const format = useFormatter();
  const hint = useTranslations("native.players");
  const percent = Math.round(stats.winRate * 100);
  const record = t("record", { wins: stats.wins, losses: stats.losses, matches: stats.matches });
  const streak =
    stats.currentStreak === 0
      ? null
      : t("streak", { count: Math.abs(stats.currentStreak), result: stats.currentStreak > 0 ? "win" : "loss" });
  const form = getRecentForm(player.id, matches);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[player.name, record, t("winRate", { percent }), streak].filter(Boolean).join(". ")}
      accessibilityHint={hint("rowHint")}
      onPress={() => openPlayer(groupId, player.id)}
      style={({ pressed }) => [ui.card, styles.row, pressed && ui.pressed]}
    >
      <Text style={styles.emoji}>{player.emoji}</Text>
      <View style={styles.grow}>
        <Text style={styles.name} numberOfLines={2}>
          {player.name}
        </Text>
        <View style={styles.detail}>
          <Text style={[styles.small, styles.muted]}>{record}</Text>
          {form.length > 0 && (
            <View style={styles.dots}>
              {form.map((result, index) => (
                <View key={index} style={[styles.dot, result === "W" ? styles.dotWin : styles.dotLoss]} />
              ))}
            </View>
          )}
        </View>
      </View>
      <View style={styles.value}>
        <Text style={styles.figureSmall}>{format.number(stats.winRate, { style: "percent" })}</Text>
        {stats.currentStreak !== 0 && (
          <Text style={[styles.small, styles.tabular, stats.currentStreak > 0 ? styles.up : styles.down]}>
            {stats.currentStreak > 0 ? "🔥" : "💀"} {Math.abs(stats.currentStreak)}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

/** Each event type a combo needs, with how many times. */
function comboParts(events: MatchEventType[]) {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) counts.set(event, (counts.get(event) ?? 0) + 1);
  return [...counts.entries()].map(([type, count]) => ({ type, count }));
}

/** «3× Bola fuera + Pelotazo», what a screen reader says for a combo. */
function awardDescription(events: MatchEventType[], m: WriteMessage) {
  const counts = new Map<MatchEventType, number>();
  for (const event of events) counts.set(event, (counts.get(event) ?? 0) + 1);
  return [...counts.entries()]
    .map(([type, count]) => {
      const label = m(getEventConfig(type).label);
      return count > 1 ? `${count}× ${label}` : label;
    })
    .join(" + ");
}

/**
 * «Combos»: event combos a player pulled off in one match, as on the web.
 * Only the unlocked ones, most-repeated first; each shows the combo it takes,
 * who did it most (in yellow) and everyone else as chips.
 */
export function Combos({
  awards,
  players,
  selectedPlayer,
  anchor,
}: {
  awards: readonly FunAwardResult[];
  players: Named;
  selectedPlayer: string | null;
  /** Where «Ver todos» in the top three scrolls to. */
  anchor?: Ref<HostInstance>;
}) {
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  if (unlocked.length === 0) return null;
  return (
    <View ref={anchor} collapsable={false} style={styles.section}>
      <View style={styles.between}>
        <Text accessibilityRole="header" style={styles.sectionHeading}>
          {t("combos")}
        </Text>
        <Text style={styles.unlocked}>
          {t("combosUnlocked", { unlocked: unlocked.length, total: FUN_AWARD_CONFIGS.length })}
        </Text>
      </View>
      <Text style={[styles.small, styles.muted]}>{t("combosIntro")}</Text>
      {unlocked.map((award) => (
        <AwardCard key={award.id} award={award} players={players} selectedPlayer={selectedPlayer} m={m} />
      ))}
    </View>
  );
}

/**
 * The season's top three combos, at the top of Temporada (as on the web): small
 * cards side by side. The full list follows the season below.
 */
export function CombosPreview({
  awards,
  players,
  selectedPlayer,
  onSeeAll,
}: {
  awards: readonly FunAwardResult[];
  players: Named;
  selectedPlayer: string | null;
  /** «Ver todos (N)»: jumps to the full list below. */
  onSeeAll?: () => void;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const m = useMessage();
  const unlocked = rankUnlockedCombos(awards);
  const top = unlocked.slice(0, 3);
  if (top.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.between}>
        <Text accessibilityRole="header" style={styles.sectionHeading}>
          {t("combosTop")}
        </Text>
        {onSeeAll && (
          <Pressable accessibilityRole="link" hitSlop={12} onPress={onSeeAll}>
            <Text style={styles.seeAll}>{t("combosSeeAll", { count: unlocked.length }).toUpperCase()}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.previewRow}>
        {top.map((award) => {
          const leader = award.leaders[0];
          const player = players.get(leader.playerId);
          const who =
            selectedPlayer || !player
              ? t("times", { count: leader.count })
              : t("combosLeader", { name: player.name, count: leader.count });
          // Others who pulled it off too: «+1», read out as «y 1 jugador más».
          const others = selectedPlayer ? 0 : award.leaders.length - 1;
          return (
            <View
              key={award.id}
              accessible
              accessibilityLabel={[m(award.title), who, others > 0 ? t("combosOthers", { count: others }) : null]
                .filter(Boolean)
                .join(". ")}
              style={[ui.card, styles.previewCard]}
            >
              <View style={styles.awardIcon}>
                <Text style={styles.boxEmoji}>{award.emoji}</Text>
              </View>
              {/* A one-word name too long for the narrow card shrinks rather than break mid-word. */}
              <Text
                style={[styles.boxTitle, styles.centered]}
                numberOfLines={m(award.title).includes(" ") ? 2 : 1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {m(award.title)}
              </Text>
              <Text style={[styles.small, styles.muted, styles.centered]} numberOfLines={2}>
                {who}
              </Text>
              {others > 0 && <Text style={styles.othersChip}>{`+${others}`}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function AwardCard({
  award,
  players,
  selectedPlayer,
  m,
}: {
  award: FunAwardResult;
  players: Named;
  selectedPlayer: string | null;
  m: WriteMessage;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.general");
  const [leader, ...rest] = award.leaders;
  const top = players.get(leader.playerId);
  return (
    <View style={[ui.card, styles.award]}>
      <View style={styles.awardHead}>
        <View style={styles.awardIcon}>
          <Text style={styles.boxEmoji}>{award.emoji}</Text>
        </View>
        <View style={[styles.grow, styles.awardText]}>
          <Text accessibilityRole="header" style={styles.boxTitle}>
            {m(award.title)}
          </Text>
          <View accessible accessibilityLabel={awardDescription(award.events, m)} style={styles.combo}>
            {comboParts(award.events).map(({ type, count }, index) => {
              const config = getEventConfig(type);
              return (
                <View key={type} style={styles.comboItem}>
                  {index > 0 && <Text style={[styles.small, styles.muted, styles.strong]}>+</Text>}
                  <Text style={[styles.small, styles.chip]}>
                    {config.emoji} {count > 1 ? `${count}× ` : ""}
                    {m(config.label)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </View>
      {top && (
        <View style={[styles.leader, selectedPlayer ? styles.leaderMine : null]}>
          {!selectedPlayer && <Avatar emoji={top.emoji} size="sm" />}
          <Text style={[styles.name, styles.grow, !selectedPlayer && styles.onSun]} numberOfLines={2}>
            {selectedPlayer ? t("combosYours") : top.name}
          </Text>
          <Text style={[styles.figureSmall, !selectedPlayer && styles.onSun]}>{t("times", { count: leader.count })}</Text>
        </View>
      )}
      {!selectedPlayer && rest.length > 0 && (
        <View style={styles.combo}>
          {rest.map((other) => {
            const player = players.get(other.playerId);
            if (!player) return null;
            return (
              <View
                key={other.playerId}
                accessible
                accessibilityLabel={`${player.name}. ${t("times", { count: other.count })}`}
                style={styles.otherChip}
              >
                <Avatar emoji={player.emoji} size="xs" />
                <Text style={styles.small}>
                  {player.name} · {other.count}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function PairsTab({
  view,
  players,
  selectedPlayer,
}: {
  view: StatsView;
  players: Players;
  selectedPlayer: string | null;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.pairs");
  const match = useTranslations("native.match");
  const teamName = useTeamName();
  const label = (ids: readonly string[]) => {
    const team = ids.map((id) => players.get(id));
    return team.every(Boolean) ? team.map((player) => `${player!.emoji} ${player!.name}`) : null;
  };
  const spoken = (ids: readonly string[]) => teamName(ids.map((id) => players.get(id)?.name ?? ""));
  return (
    <View style={styles.tab}>
      <View style={styles.section}>
        <SectionTitle>{t("ranking")}</SectionTitle>
        {view.pairs.length === 0 ? (
          <Body muted>{t("empty")}</Body>
        ) : (
          view.pairs.map((pair, index) => {
            const names = label([pair.player1Id, pair.player2Id]);
            if (!names) return null;
            const many = view.pairs.length > 1;
            // Filtered by one player: their best partner first, their worst last (as on web).
            const best = selectedPlayer && many && index === 0;
            const worst = selectedPlayer && many && index === view.pairs.length - 1;
            const record = t("record", { wins: pair.wins, losses: pair.losses, matches: pair.matches });
            const streak = pair.currentStreak === 0 ? null : t("streak", { count: Math.abs(pair.currentStreak) });
            return (
              <View
                key={`${pair.player1Id}-${pair.player2Id}`}
                accessible
                accessibilityLabel={[
                  `${index + 1}`,
                  spoken([pair.player1Id, pair.player2Id]),
                  record,
                  `${Math.round(pair.winRate * 100)}%`,
                  streak,
                ]
                  .filter(Boolean)
                  .join(". ")}
                style={[ui.card, styles.row, best && styles.best, worst && styles.worst]}
              >
                <Text style={styles.rank}>{index + 1}</Text>
                <View style={styles.grow}>
                  {names.map((name) => (
                    <Text key={name} style={styles.name} numberOfLines={2}>
                      {name}
                    </Text>
                  ))}
                  <Text style={[styles.small, styles.muted]}>{record}</Text>
                </View>
                <View style={styles.value}>
                  <Text style={[styles.figureSmall, styles.up]}>{Math.round(pair.winRate * 100)}%</Text>
                  {streak && (
                    <Text style={[styles.small, pair.currentStreak > 0 ? styles.up : styles.down]}>
                      {pair.currentStreak > 0 ? "🔥" : "💀"} {streak}
                    </Text>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>

      {view.rivalries.length > 0 && (
        <View style={styles.section}>
          <SectionTitle>{t("rivalries")}</SectionTitle>
          {view.rivalries.slice(0, 10).map((rivalry, index) => {
            const first = label(rivalry.pair1);
            const second = label(rivalry.pair2);
            if (!first || !second) return null;
            const total = rivalry.pair1Wins + rivalry.pair2Wins;
            const share = total > 0 ? rivalry.pair1Wins / total : 0.5;
            return (
              <View
                key={index}
                accessible
                accessibilityLabel={`${match("teams", { team1: spoken(rivalry.pair1), team2: spoken(rivalry.pair2) })}. ${rivalry.pair1Wins} – ${rivalry.pair2Wins}`}
                style={[ui.card, styles.rivalry]}
              >
                <View style={styles.rivals}>
                  <View style={styles.grow}>
                    {first.map((name) => (
                      <Text key={name} style={styles.small} numberOfLines={2}>
                        {name}
                      </Text>
                    ))}
                  </View>
                  <Text style={[styles.small, styles.muted, styles.tabular]}>
                    {rivalry.pair1Wins} - {rivalry.pair2Wins}
                  </Text>
                  <View style={styles.grow}>
                    {second.map((name) => (
                      <Text key={name} style={[styles.small, styles.end]} numberOfLines={2}>
                        {name}
                      </Text>
                    ))}
                  </View>
                </View>
                <View style={styles.bar}>
                  <View style={[styles.barWin, { flex: share }]} />
                  <View style={[styles.barLoss, { flex: 1 - share }]} />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** «3 · 1,5/p»: the count and, once a player has played enough, the rate per match. */
function CountRate({ entry }: { entry: EventLeaderboardEntry }) {
  const styles = useStyles();
  const t = useTranslations("stats.events");
  const format = useFormatter();
  return (
    <Text style={[styles.small, styles.tabular]}>
      {entry.count}
      <Text style={styles.muted}>
        {" · "}
        {entry.eligible
          ? t("perMatch", { value: format.number(entry.perMatch, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
          : "—"}
      </Text>
    </Text>
  );
}

function EventsTab({
  groupId,
  view,
  players,
  selectedPlayer,
}: {
  groupId: string;
  view: StatsView;
  players: Players;
  selectedPlayer: string | null;
}) {
  const ui = useUIStyles();
  const styles = useStyles();
  const t = useTranslations("stats.events");
  const hint = useTranslations("native.players");
  const m = useMessage();
  const format = useFormatter();
  const [expanded, setExpanded] = useState<MatchEventType | null>(null);
  if (view.leaderboards.length === 0)
    return (
      <View style={styles.tab}>
        <Body muted>{t("empty")}</Body>
      </View>
    );
  return (
    <View style={styles.tab}>
      {view.leaderboards.map((board) => {
        const config = getEventConfig(board.type);
        const label = m(config.label);
        if (selectedPlayer) {
          const entry = board.entries[0];
          if (!entry) return null;
          return (
            <View key={board.type} style={[ui.card, styles.row]}>
              <Text style={styles.emoji}>{config.emoji}</Text>
              <Text style={[styles.name, styles.grow]}>{label}</Text>
              <CountRate entry={entry} />
            </View>
          );
        }
        const top = board.entries[0];
        const topPlayer = top ? players.get(top.playerId) : undefined;
        const open = expanded === board.type;
        const record = view.eventRecords.get(board.type);
        const recordPlayer = record ? players.get(record.playerId) : undefined;
        return (
          <View key={board.type} style={[ui.card, styles.board]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${t("leaderboard", { event: label })}. ${t("total", { count: board.totalCount })}${topPlayer ? `. ${topPlayer.name}` : ""}`}
              onPress={() => setExpanded(open ? null : board.type)}
              style={({ pressed }) => [styles.rowStart, pressed && ui.pressed]}
            >
              <Text style={styles.emoji}>{config.emoji}</Text>
              <View style={styles.grow}>
                <Text style={styles.name}>{label}</Text>
                <Text style={[styles.small, styles.muted]}>{t("total", { count: board.totalCount })}</Text>
                {topPlayer && top && (
                  <View style={styles.detail}>
                    <Text style={styles.small} numberOfLines={1}>
                      {topPlayer.emoji} {topPlayer.name}
                    </Text>
                    <CountRate entry={top} />
                  </View>
                )}
              </View>
              <Text style={[styles.small, styles.muted]}>{open ? "▴" : "▾"}</Text>
            </Pressable>
            {open && (
              <View style={styles.entries}>
                {record && recordPlayer && record.count >= 2 && (
                  <Text style={[styles.small, styles.muted]}>
                    {"🏆 "}
                    {t.rich("record", {
                      name: recordPlayer.name,
                      count: record.count,
                      date: format.dateTime(new Date(record.date), { day: "numeric", month: "short" }),
                      player: (chunks) => <Text style={styles.strong}>{chunks}</Text>,
                    })}
                  </Text>
                )}
                {board.entries.map((entry, index) => {
                  const player = players.get(entry.playerId);
                  if (!player) return null;
                  return (
                    <Pressable
                      key={entry.playerId}
                      accessibilityRole="button"
                      accessibilityHint={hint("rowHint")}
                      onPress={() => openPlayer(groupId, player.id)}
                      style={({ pressed }) => [styles.entry, pressed && ui.pressed]}
                    >
                      <Text style={styles.rankSmall}>{index + 1}</Text>
                      <Text style={[styles.small, styles.grow]} numberOfLines={2}>
                        {player.emoji} {player.name}
                      </Text>
                      <CountRate entry={entry} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** The group screen's way in to Stats. */
export function StatsLink({ groupId }: { groupId: string }) {
  const t = useTranslations("native.stats");
  return (
    <TextLink
      label={t("open")}
      hint={t("openHint")}
      onPress={() => router.push({ pathname: "/groups/[id]/stats", params: { id: groupId } })}
    />
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    bigEmoji: { fontSize: 40, textAlign: "center" },
    controls: { gap: theme.space.sm },
    filter: {
      alignSelf: "flex-start",
      maxWidth: "100%",
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: theme.space.xs,
      paddingVertical: theme.space.xs,
      paddingHorizontal: theme.space.md,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
    },
    filterText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 15 },
    // Toggles as on the web: the box's radius, the choice concentric inside its border and padding.
    segments: {
      flexDirection: "row",
      gap: theme.space.xs,
      padding: theme.space.xs,
      borderRadius: 999,
      borderWidth: 3,
      borderColor: colors.line,
      backgroundColor: colors.surface,
    },
    segment: {
      flex: 1,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 999,
      paddingHorizontal: theme.space.xs,
    },
    segmentSelected: { backgroundColor: colors.text },
    segmentText: { color: colors.muted, fontFamily: theme.font.body, fontSize: 14, textAlign: "center" },
    segmentTextSelected: { color: colors.background, fontFamily: theme.font.bold },
    counters: { flexDirection: "row", gap: theme.space.sm },
    counter: { flex: 1, minWidth: 0, alignItems: "center", gap: 2, paddingHorizontal: 6 },
    counterValue: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, fontVariant: ["tabular-nums"] },
    tab: { gap: theme.space.lg },
    section: { gap: theme.space.sm },
    box: { padding: 0, gap: 0 },
    boxHeader: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, padding: 12 },
    boxIcon: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    boxEmoji: { fontSize: 20 },
    boxTitle: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    boxChevron: { color: colors.text, fontSize: 16, textAlign: "right" },
    boxBody: {
      gap: theme.space.sm,
      padding: 12,
      borderTopWidth: 2,
      borderTopColor: colors.border,
      borderStyle: "dashed",
    },
    personal: { gap: theme.space.md },
    figure: { flex: 1, alignItems: "center" },
    figureValue: { color: colors.text, fontFamily: theme.font.heading, fontSize: 26, fontVariant: ["tabular-nums"] },
    figureSmall: {
      color: colors.text,
      fontFamily: theme.font.bold,
      fontSize: 16,
      fontVariant: ["tabular-nums"],
    },
    row: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, padding: theme.space.sm + 4 },
    rowStart: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, minHeight: 44 },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
    detail: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.space.sm, rowGap: 2 },
    rank: {
      minWidth: 24,
      textAlign: "center",
      color: colors.muted,
      fontFamily: theme.font.heading,
      fontSize: 18,
      fontVariant: ["tabular-nums"],
    },
    rankSmall: { minWidth: 20, textAlign: "center", color: colors.muted, fontFamily: theme.font.heading, fontSize: 15 },
    emoji: { fontSize: 22 },
    grow: { flex: 1, minWidth: 0 },
    shrink: { flexShrink: 1 },
    name: { color: colors.text, fontFamily: theme.font.bold, fontSize: 16 },
    value: { alignItems: "flex-end", flexShrink: 0 },
    dots: { flexDirection: "row", gap: 3 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    dotWin: { backgroundColor: colors.accent },
    dotLoss: { backgroundColor: colors.danger },
    award: { gap: theme.space.sm + 4, padding: 12 },
    awardHead: { flexDirection: "row", gap: 12 },
    previewRow: { flexDirection: "row", gap: theme.space.sm },
    previewCard: { flex: 1, minWidth: 0, alignItems: "center", gap: 4, padding: 10 },
    awardText: { gap: 6 },
    awardIcon: {
      width: 48,
      height: 48,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: colors.line,
      backgroundColor: "#c9f5e2",
      alignItems: "center",
      justifyContent: "center",
    },
    combo: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 },
    comboItem: { flexDirection: "row", alignItems: "center", gap: 4 },
    chip: {
      backgroundColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: "hidden",
    },
    leader: {
      flexDirection: "row",
      alignItems: "center",
      gap: theme.space.sm,
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: 12,
      backgroundColor: colors.sun,
    },
    leaderMine: { backgroundColor: colors.border },
    onSun: { color: colors.ink },
    otherChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 2,
      borderColor: colors.line,
      borderRadius: 999,
      paddingLeft: 2,
      paddingRight: 10,
      paddingVertical: 2,
      overflow: "hidden",
    },
    sectionHeading: { color: colors.text, fontFamily: theme.font.heading, fontSize: 22 },
    othersChip: {
      color: colors.text,
      fontFamily: theme.font.mono,
      fontSize: 11,
      borderWidth: 2,
      borderColor: colors.line,
      borderRadius: 999,
      paddingHorizontal: 6,
      overflow: "hidden",
    },
    seeAll: { color: colors.accent, fontFamily: theme.font.mono, fontSize: 12, letterSpacing: 1 },
    unlocked: {
      color: colors.ink,
      fontFamily: theme.font.mono,
      fontSize: 12,
      backgroundColor: "#c9f5e2",
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      overflow: "hidden",
    },
    best: { borderColor: colors.accent, borderWidth: 2 },
    worst: { borderColor: colors.danger, borderWidth: 2 },
    rivalry: { gap: theme.space.sm },
    rivals: { flexDirection: "row", alignItems: "center", gap: theme.space.sm },
    bar: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: colors.border },
    barWin: { backgroundColor: colors.accent },
    barLoss: { backgroundColor: colors.danger },
    board: { gap: theme.space.sm },
    entries: { gap: theme.space.xs, borderTopColor: colors.border, borderTopWidth: 1, paddingTop: theme.space.sm },
    entry: { flexDirection: "row", alignItems: "center", gap: theme.space.sm, minHeight: 44 },
    option: {
      minHeight: 52,
      justifyContent: "center",
      paddingHorizontal: theme.space.md,
      paddingVertical: theme.space.sm,
      borderRadius: theme.radius,
    },
    optionSelected: { backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 1 },
    optionText: { color: colors.text, fontFamily: theme.font.body, fontSize: 17 },
    optionTextSelected: { color: colors.accent },
    small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
    strong: { color: colors.text, fontFamily: theme.font.bold },
    muted: { color: colors.muted },
    caps: { textTransform: "uppercase", letterSpacing: 1 },
    centered: { textAlign: "center" },
    end: { textAlign: "right" },
    tabular: { fontVariant: ["tabular-nums"] },
    up: { color: colors.accent },
    down: { color: colors.danger },
  }),
);
