import type { ReactNode } from "react";
import { Platform, Pressable, Share, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { router } from "expo-router";
import type { StoredSeasonAward } from "@padelaso/data/queries";
import { isSampleGroup } from "@padelaso/domain/groups";
import { getSeasonAwardState, type SeasonAwardType } from "@padelaso/domain/season-awards";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import type { Message } from "@padelaso/domain/message";
import { ordinal, seasonName, seasonShortName, seasonStatusLabel } from "@padelaso/domain/season-copy";
import {
  AWARD_LABEL,
  PODIUM_MEDALS,
  awardEvidenceText,
  awardGroups,
  awardProgressLines,
  championLine,
  joinNamesSorted,
  seasonPodium,
  vacantAwardText,
  seasonSharePath,
  vacantPlaceNote,
} from "@padelaso/domain/season-recap";
import { seasonKeyOf, type SeasonStanding } from "@padelaso/domain/seasons";
import { Action, useStyles as useUIStyles } from "../components/ui";
import { webOrigin } from "../config/settings";
import { StatsHeading } from "../stats/shared";
import { theme, themedStyles } from "../theme";
import { useLocale, useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";

type NameOf = (playerId: string) => string;

/**
 * The podium and champion line (MAR-236 §4.4, §4.7), as on the web: closing
 * seasons show a provisional podium with no champion wording; closed ones the
 * final result from the snapshot and a recap line.
 */
export function SeasonPodiumCard({
  season,
  standings,
  awards,
  nameOf,
  recap,
  notes,
  share,
}: {
  season: GroupSeason;
  standings: readonly SeasonStanding[];
  awards: readonly StoredSeasonAward[];
  nameOf: NameOf;
  /** «52 partidos · 9 jugadores», for a closed season. */
  recap?: Message;
  /** Retroactive and corrected labels. */
  notes?: Message[];
  /** «Compartir resumen», for a closed season. */
  share?: ReactNode;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.season");
  const copy = useTranslations("awards");
  const locale = useLocale();
  const m = useMessage();
  const final = season.status === "closed";
  const champions = awards.filter((award) => award.award === "champion").map((award) => award.playerId);
  const places = seasonPodium(standings, awards, nameOf, locale);
  const title = final ? copy("podium.final") : copy("podium.provisional");
  const line = m(championLine(champions, season.status, nameOf, locale));
  return (
    <View style={ui.card}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {title}
        </Text>
        {recap && <Text style={[styles.small, styles.muted, styles.tabular]}>{m(recap)}</Text>}
      </View>
      <Text style={[styles.champion, !final && styles.championProvisional]}>
        {final && champions.length > 0 ? `🏆 ${line}` : line}
      </Text>
      {places.length > 0 && (
        <View style={styles.places}>
          {places.map((place) => {
            const vacant = place.points === null;
            const who = vacant
              ? final
                ? copy("vacantPlace.final")
                : copy("vacantPlace.provisional")
              : m(joinNamesSorted(place.playerIds, nameOf, locale));
            return (
              <View
                key={place.rank}
                accessible
                accessibilityLabel={
                  vacant
                    ? t("spokenPlace", { place: m(ordinal(place.rank)), who })
                    : t("spokenPlacePoints", { place: m(ordinal(place.rank)), who, points: place.points ?? 0 })
                }
                style={styles.place}
              >
                <Text style={styles.medal}>{PODIUM_MEDALS[place.rank - 1]}</Text>
                <Text style={styles.placeRank}>{m(ordinal(place.rank))}</Text>
                <Text style={[styles.placeName, vacant && styles.muted]} numberOfLines={2}>
                  {who}
                </Text>
                {!vacant && <Text style={[styles.small, styles.muted, styles.tabular]}>{t("points", { points: place.points ?? 0 })}</Text>}
              </View>
            );
          })}
        </View>
      )}
      {places.some((place) => place.points === null) && (
        <Text style={[styles.small, styles.muted]}>{m(vacantPlaceNote(final))}</Text>
      )}
      {notes?.map(m).map((note) => (
        <Text key={note} style={[styles.small, styles.muted]}>
          {note}
        </Text>
      ))}
      {share}
    </View>
  );
}

/**
 * «Compartir resumen», as on the web: the season's share link, which opens in
 * the app when installed and otherwise on the web, for the group's members only. Null when this build has no web app to link to.
 */
export function ShareSeasonButton({ groupId, season }: { groupId: string; season: GroupSeason }) {
  const t = useTranslations("native.season");
  const copy = useTranslations("awards");
  const m = useMessage();
  if (!webOrigin || isSampleGroup(groupId)) return null;
  const url = `${webOrigin}${seasonSharePath(groupId, seasonKeyOf(season))}`;
  const title = t("shareTitle", { season: m(seasonName(season)) });
  const text = t("shareText", { title, status: m(seasonStatusLabel(season.status)).toLowerCase() });
  // iOS shares the link as its own item; Android shares one message.
  const content = Platform.OS === "ios" ? { title, message: text, url } : { title, message: `${text}\n${url}` };
  return <Action outline label={copy("share")} onPress={() => void Share.share(content).catch(() => {})} />;
}

/**
 * The season's awards (MAR-236 §4.9): «Logros» while the season is live
 * («en juego»), «Trofeos» once it is closed (with the season label). Every
 * award is listed: a held one is a card, one nobody holds is a dashed
 * placeholder that says why.
 */
export function SeasonAwardsSection({
  season,
  awards,
  hasChallenge,
  nameOf,
  today,
  correctedNotes,
  correctedWeekNotes,
  retroactiveNote,
}: {
  season: GroupSeason;
  awards: readonly StoredSeasonAward[];
  /** Whether the season has a group challenge (MAR-778), so its award shows even before it's met. */
  hasChallenge: boolean;
  nameOf: NameOf;
  /** The group's local date (YYYY-MM-DD), for unbeaten weeks. */
  today: string;
  correctedNotes: ReadonlyMap<SeasonAwardType, Message>;
  correctedWeekNotes: ReadonlyMap<string, Message>;
  retroactiveNote: Message | null;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const t = useTranslations("native.match");
  const copy = useTranslations("awards");
  const locale = useLocale();
  const m = useMessage();
  const final = season.status === "closed";
  // Champion and podium are on the podium card.
  const groups = awardGroups(awards, nameOf, locale, hasChallenge).filter((group) => group.award !== "champion" && group.award !== "podium");
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <StatsHeading>{final ? copy("title.final") : copy("title.live")}</StatsHeading>
        {!final && <Text style={[styles.chip, styles.chipDashed]}>{copy("liveChip")}</Text>}
      </View>
      {!final && <Text style={[styles.small, styles.muted]}>{copy("liveExplainer")}</Text>}
      {groups.map(({ award, holders }) => {
        const label = AWARD_LABEL[award];
        // Unbeaten weeks are dated one by one, beside each week; the card keeps
        // the note only for a corrected week nobody holds now.
        const cardNote =
          award === "unbeaten_week"
            ? [...correctedWeekNotes.keys()].some((week) => !holders.some((h) => h.award.weekStart === week))
              ? correctedNotes.get(award)
              : undefined
            : correctedNotes.get(award);
        return (
          <View key={award} style={[ui.card, styles.award, holders.length === 0 && styles.awardVacant]}>
            <View style={[styles.icon, holders.length === 0 && styles.iconVacant]}>
              <Text style={styles.iconText} maxFontSizeMultiplier={1.5}>
                {label.icon}
              </Text>
            </View>
            <View style={styles.awardBody}>
              <View style={styles.awardTitleRow}>
                <Text accessibilityRole="header" style={styles.awardName}>
                  {m(label.name)}
                </Text>
                {final && <Text style={[styles.chip, styles.chipFilled]}>{m(seasonShortName(season))}</Text>}
              </View>
              {holders.length === 0 ? (
                <Text style={[styles.small, styles.muted]}>{m(vacantAwardText(award, final))}</Text>
              ) : (
                holders.map((holder) => {
                  const weekDone =
                    getSeasonAwardState(holder.award, { season: seasonKeyOf(season), status: season.status }, today) ===
                    "final";
                  const matchId = holder.award.award === "giant_killer" ? holder.award.evidence.matchId : null;
                  const weekNote =
                    award === "unbeaten_week" && holder.award.weekStart
                      ? correctedWeekNotes.get(holder.award.weekStart)
                      : undefined;
                  return (
                    <View key={`${holder.playerIds.join(":")}:${holder.award.weekStart ?? ""}`} style={styles.holder}>
                      <View style={styles.awardTitleRow}>
                        <Text style={styles.holderName}>
                          {!final && award !== "unbeaten_week" && (
                            <Text style={styles.muted}>{copy("holderNow")} </Text>
                          )}
                          {m(joinNamesSorted(holder.playerIds, nameOf, locale))}
                        </Text>
                        {!final && award === "unbeaten_week" && (
                          <Text style={[styles.chip, weekDone ? styles.chipFilled : styles.chipDashed]}>
                            {weekDone ? copy("weekState.final") : copy("weekState.live")}
                          </Text>
                        )}
                      </View>
                      <Text style={[styles.small, styles.muted, styles.tabular]}>
                        {m(awardEvidenceText(holder.award, nameOf, locale))}
                      </Text>
                      {matchId && (
                        <Pressable
                          accessibilityRole="link"
                          onPress={() => router.push(`/matches/${matchId}`)}
                          hitSlop={4}
                          style={({ pressed }) => [styles.link, pressed && ui.pressed]}
                        >
                          <Text style={styles.linkText}>{t("open")}</Text>
                        </Pressable>
                      )}
                      {weekNote && <Text style={[styles.small, styles.muted]}>{m(weekNote)}</Text>}
                    </View>
                  );
                })
              )}
              {retroactiveNote && holders.length > 0 && (
                <Text style={[styles.small, styles.muted]}>{m(retroactiveNote)}</Text>
              )}
              {cardNote && <Text style={[styles.small, styles.muted]}>{m(cardNote)}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** The viewer's way to the trophies with a match minimum («Tú», spec §4.2). */
export function MyAwardProgress({
  standing,
  style,
}: {
  standing: Pick<SeasonStanding, "matches">;
  style?: StyleProp<TextStyle>;
}) {
  const styles = useStyles();
  const t = useTranslations("native.season");
  const m = useMessage();
  const lines = awardProgressLines(standing);
  if (lines.length === 0) return null;
  return (
    <View accessible accessibilityLabel={`${t("awardProgress")}. ${lines.map((line) => m(line.text)).join(". ")}`}>
      {lines.map((line) => (
        <Text key={line.award} style={[styles.small, styles.muted, style]}>
          {AWARD_LABEL[line.award].icon} {m(line.text)}
        </Text>
      ))}
    </View>
  );
}

/** «Campeones y salón de la fama». */
export function HallOfFameLink({
  groupId,
  onOpen,
}: {
  groupId: string;
  /** Before leaving, e.g. to close the sheet the link is in. */
  onOpen?: () => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const copy = useTranslations("awards");
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => {
        onOpen?.();
        router.push({ pathname: "/groups/[id]/hall-of-fame", params: { id: groupId } });
      }}
      style={({ pressed }) => [styles.link, styles.centered, pressed && ui.pressed]}
    >
      <Text style={styles.linkText}>{copy("historyLink")}</Text>
    </Pressable>
  );
}

export const useStyles = themedStyles((colors) => StyleSheet.create({
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: theme.space.sm,
  },
  cardTitle: { color: colors.text, fontFamily: theme.font.heading, fontSize: 17, lineHeight: 24 },
  champion: {
    color: colors.text,
    fontFamily: theme.font.heading,
    fontSize: 20,
    lineHeight: 28,
    textAlign: "center",
  },
  championProvisional: { fontFamily: theme.font.body, fontSize: 17 },
  places: { gap: theme.space.sm },
  place: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.sm,
    borderRadius: theme.radius,
    backgroundColor: colors.background,
    paddingHorizontal: theme.space.md - 4,
    paddingVertical: theme.space.sm,
  },
  medal: { fontSize: 17 },
  placeRank: {
    minWidth: 32,
    color: colors.text,
    fontFamily: theme.font.heading,
    fontSize: 15,
    fontVariant: ["tabular-nums"],
  },
  placeName: { flex: 1, color: colors.text, fontFamily: theme.font.body, fontSize: 15 },
  section: { gap: theme.space.sm },
  sectionHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.space.sm },
  caps: { textTransform: "uppercase", letterSpacing: 1 },
  award: { flexDirection: "row", gap: theme.space.md - 4, padding: theme.space.md - 4 },
  awardVacant: { borderWidth: 2.5, borderStyle: "dashed", borderColor: colors.border, boxShadow: "none" },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sun,
  },
  iconVacant: { backgroundColor: colors.border, opacity: 0.6 },
  iconText: { fontSize: 18 },
  awardBody: { flex: 1, minWidth: 0, gap: theme.space.xs },
  awardTitleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.space.sm },
  awardName: { color: colors.text, fontFamily: theme.font.bold, fontSize: 15 },
  holder: { gap: 2 },
  holderName: { color: colors.text, fontFamily: theme.font.body, fontSize: 15 },
  chip: {
    fontFamily: theme.font.bold,
    fontSize: 12,
    lineHeight: 16,
    borderRadius: 999,
    overflow: "hidden",
    paddingHorizontal: theme.space.sm,
    paddingVertical: 1,
  },
  chipFilled: { color: colors.accent, backgroundColor: colors.tint },
  chipDashed: { color: colors.muted, borderColor: colors.border, borderWidth: 1, borderStyle: "dashed" },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  centered: { alignSelf: "center" },
  linkText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 15 },
  small: { color: colors.text, fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: colors.muted },
  tabular: { fontVariant: ["tabular-nums"] },
}));
