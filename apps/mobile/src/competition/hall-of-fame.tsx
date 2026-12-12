import { PlayerAvatar } from "../players/player-avatar";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import type { SeasonSnapshot } from "@padelaso/data/queries";
import { SEASON_AWARD_TYPES } from "@padelaso/domain/season-awards";
import { ordinal, seasonShortName } from "@padelaso/domain/season-copy";
import { seasonLabel } from "@padelaso/domain/elo-display";
import {
  AWARD_LABEL,
  buildHallOfFame,
  championLine,
  joinNamesSorted,
  latestVersions,
  seasonPodium,
} from "@padelaso/domain/season-recap";
import { Action, Body, Screen, styles as ui } from "../components/ui";
import { theme } from "../theme";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { styles as awardStyles } from "./season-awards";
import { useHallOfFame } from "./use-group-season";

type NameOf = (playerId: string) => string;

/**
 * «Campeones y salón de la fama» (MAR-236 §4.8), as on the web: trophy counts
 * per player and every closed season's champions, by year, from the finalized
 * snapshots (MAR-240). Only what people won; never a «worst» list.
 */
export function HallOfFameScreen({ id }: { id: string }) {
  const { state, refreshing, refresh, retry } = useHallOfFame(id);
  const t = useTranslations("native.season");
  const common = useTranslations("common");
  const seasonsCopy = useTranslations("seasons");
  const m = useMessage();
  if (state.status === "loading")
    return (
      <Screen>
        <Body>{t("loading")}</Body>
      </Screen>
    );
  if (state.status === "missing")
    return (
      <Screen>
        <Body>{t("missingGroup")}</Body>
      </Screen>
    );
  if (state.status === "failed")
    return (
      <Screen>
        <Body>{t("historyFailed")}</Body>
        <Action label={common("retry")} onPress={retry} />
      </Screen>
    );
  const { data } = state;
  const players = new Map(data.players.map((player) => [player.id, player]));
  const nameOf = (playerId: string) => players.get(playerId)?.name ?? common("deletedPlayer");
  // A quarter nobody played has nothing to show, and the season screen can't open it.
  const seasons = latestVersions(data.snapshots).filter((snapshot) => snapshot.standings.standings.length > 0);
  const current = data.seasons.seasons.find((season) => season.status === "active");

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={theme.color.accent}
          colors={[theme.color.accent]}
        />
      }
    >
      {state.stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{t("stale")}</Body>
        </View>
      )}
      {!data.seasons.seasonsEnabled ? (
        <View style={styles.note}>
          <Body>{seasonsCopy("disabledNotice")}</Body>
        </View>
      ) : seasons.length === 0 ? (
        <View style={styles.note}>
          <Body>
            {t("noneClosed")}
            {current && ` ${t("firstChampion", { season: m(seasonShortName(current)) })}`}
          </Body>
        </View>
      ) : (
        <>
          <HallOfFame seasons={seasons} nameOf={nameOf} playerOf={(playerId) => players.get(playerId)} />
          <ChampionsBySeason groupId={data.group.id} seasons={seasons} nameOf={nameOf} />
        </>
      )}
    </Screen>
  );
}

function HallOfFame({
  seasons,
  nameOf,
  playerOf,
}: {
  seasons: SeasonSnapshot[];
  nameOf: NameOf;
  playerOf: (playerId: string) => { emoji: string; mascot?: string | null } | undefined;
}) {
  const locale = useLocale();
  const entries = buildHallOfFame(seasons, nameOf, locale);
  const t = useTranslations("native.season");
  const awards = useTranslations("awards");
  const m = useMessage();
  return (
    <View style={styles.section}>
      <View>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {awards("hallOfFame")}
        </Text>
        <Text style={[awardStyles.small, awardStyles.muted]}>
          {t("closedCount", { count: seasons.length })}
        </Text>
      </View>
      {entries.length === 0 ? (
        <View style={styles.note}>
          <Body>{awards("noTrophiesYet")}</Body>
        </View>
      ) : (
        entries.map((entry) => {
          const name = nameOf(entry.playerId);
          const totals = [
            entry.titles > 0 ? t("titles", { count: entry.titles }) : null,
            t("trophies", { count: entry.trophies }),
          ]
            .filter(Boolean)
            .join(" · ");
          const types = SEASON_AWARD_TYPES.filter((type) => entry.counts[type]);
          return (
            <View
              key={entry.playerId}
              accessible
              accessibilityLabel={`${name}. ${totals}. ${types
                .map((type) => t("awardTimes", { award: m(AWARD_LABEL[type].name), count: entry.counts[type] ?? 0 }))
                .join(", ")}`}
              style={[ui.card, styles.entry]}
            >
              <PlayerAvatar player={playerOf(entry.playerId)} size={22} />
              <View style={styles.entryBody}>
                <View style={awardStyles.awardTitleRow}>
                  <Text style={styles.name}>{name}</Text>
                  <Text style={[awardStyles.small, awardStyles.muted, awardStyles.tabular]}>
                    {entry.titles > 0 ? `🏆 ${totals}` : totals}
                  </Text>
                </View>
                <View style={styles.chips}>
                  {types.map((type) => (
                    <Text key={type} style={[awardStyles.chip, awardStyles.chipFilled, awardStyles.tabular]}>
                      {AWARD_LABEL[type].icon} {m(AWARD_LABEL[type].name)} ×{entry.counts[type]}
                    </Text>
                  ))}
                </View>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

function ChampionsBySeason({ groupId, seasons, nameOf }: { groupId: string; seasons: SeasonSnapshot[]; nameOf: NameOf }) {
  const t = useTranslations("native.season");
  const awards = useTranslations("awards");
  const locale = useLocale();
  const m = useMessage();
  const years = [...new Set(seasons.map((snapshot) => snapshot.season.slice(0, 4)))];
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {awards("championsBySeason")}
      </Text>
      {years.map((year) => (
        <View key={year} style={styles.section}>
          <Text accessibilityRole="header" style={[awardStyles.small, awardStyles.muted, awardStyles.caps]}>
            {year}
          </Text>
          {seasons
            .filter((snapshot) => snapshot.season.startsWith(year))
            .map((snapshot) => {
              const name = m(seasonLabel(snapshot.season));
              const line = m(championLine(snapshot.champions, "closed", nameOf, locale));
              const others = seasonPodium(snapshot.standings.standings, snapshot.awards, nameOf, locale)
                .filter((place) => place.rank > 1 && place.points !== null)
                .map((place) => `${m(ordinal(place.rank))} ${m(joinNamesSorted(place.playerIds, nameOf, locale))}`)
                .join(" · ");
              const corrected = snapshot.version > 1;
              return (
                <Pressable
                  key={snapshot.season}
                  accessibilityRole="button"
                  accessibilityLabel={[name, corrected ? t("corrected") : null, line, others, t("openSeason")]
                    .filter(Boolean)
                    .join(". ")}
                  // Back to the group's season screen, on that season.
                  onPress={() =>
                    router.dismissTo({ pathname: "/groups/[id]", params: { id: groupId, temporada: snapshot.season } })
                  }
                  style={({ pressed }) => [ui.card, styles.season, pressed && ui.pressed]}
                >
                  <View style={styles.seasonHeader}>
                    <Text style={styles.seasonName}>{name}</Text>
                    <View style={styles.chips}>
                      {corrected && <Text style={[awardStyles.chip, awardStyles.chipDashed]}>{t("corrected")}</Text>}
                      <Text style={awardStyles.muted}>›</Text>
                    </View>
                  </View>
                  <Text style={styles.line}>{snapshot.champions.length > 0 ? `🏆 ${line}` : line}</Text>
                  {others.length > 0 && <Text style={[awardStyles.small, awardStyles.muted]}>{others}</Text>}
                </Pressable>
              );
            })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  note: { backgroundColor: theme.color.surface, borderRadius: theme.radius, padding: theme.space.md },
  section: { gap: theme.space.sm },
  sectionTitle: { color: theme.color.text, fontFamily: theme.font.heading, fontSize: 20, lineHeight: 28 },
  entry: { flexDirection: "row", alignItems: "center", gap: theme.space.md - 4, padding: theme.space.md - 4 },
  entryBody: { flex: 1, minWidth: 0, gap: theme.space.xs },
  name: { flexShrink: 1, color: theme.color.text, fontFamily: theme.font.body, fontSize: 16, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.space.xs },
  season: { gap: theme.space.xs },
  seasonHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm },
  seasonName: { flexShrink: 1, color: theme.color.text, fontFamily: theme.font.heading, fontSize: 16 },
  line: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
});
