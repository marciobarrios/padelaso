import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { seasonName, seasonPickerLabel, seasonStatusLabel } from "@padelaso/domain/season-copy";
import { seasonPickerSteps, type GroupSeason, type SeasonOption } from "@padelaso/domain/season-lifecycle";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { SentenceToken } from "../stats/sentence";
import { theme, themedStyles, useColors } from "../theme";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";
import { HallOfFameLink } from "./season-awards";

export function SeasonStatusChip({ season }: { season: GroupSeason }) {
  const styles = useStyles();
  const t = useTranslations("seasons.picker");
  const m = useMessage();
  return (
    <View style={styles.chips}>
      <Text style={[styles.chip, season.status === "active" ? styles.chipActive : styles.chipMuted]}>
        {m(seasonStatusLabel(season.status))}
      </Text>
      {season.backfilledAt && <Text style={[styles.chip, styles.chipOutline]}>{t("retroactive")}</Text>}
    </View>
  );
}

/**
 * The Stats sentence's season (MAR-236 §4.1): its sheet lists every quarter
 * newest first, then the whole history and the champions.
 */
export function SeasonSelector({
  groupId,
  options,
  selectedId,
  onSelect,
  children,
}: {
  groupId: string;
  options: SeasonOption[];
  selectedId?: string;
  onSelect: (seasonId: string) => void;
  /** The sentence's words for the choice. */
  children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const stats = useTranslations("stats");
  const t = useTranslations("seasons.picker");
  const m = useMessage();
  const { selected } = seasonPickerSteps(options, selectedId);
  const choose = (seasonId: string) => {
    setOpen(false);
    onSelect(seasonId);
  };

  return (
    <>
      <SentenceToken
        tilt="right"
        label={selected ? m(seasonPickerLabel(selected)) : stats("period.all")}
        onPress={() => setOpen(true)}
      >
        {children}
      </SentenceToken>
      <Sheet visible={open} title={stats("period.title")} onClose={() => setOpen(false)}>
        {options.map(({ season, selectable }) => {
          const current = season.id === selectedId;
          return selectable ? (
            <Pressable
              key={season.id}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
              onPress={() => choose(season.id)}
              style={({ pressed }) => [styles.option, current && styles.optionSelected, pressed && styles.pressed]}
            >
              <Text style={[styles.optionText, current && styles.selectedText]}>{m(seasonName(season))}</Text>
              <SeasonStatusChip season={season} />
            </Pressable>
          ) : (
            <View
              key={season.id}
              accessible
              accessibilityLabel={`${m(seasonName(season))}. ${t("noMatches")}`}
              style={[styles.option, styles.optionEmpty]}
            >
              <Text style={[styles.optionText, styles.muted]}>{m(seasonName(season))}</Text>
              <Text style={[styles.small, styles.muted]}>{t("noMatches")}</Text>
            </View>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !selected }}
          style={({ pressed }) => [styles.option, !selected && styles.optionSelected, pressed && styles.pressed]}
          onPress={() => choose("all")}
        >
          <Text style={[styles.optionText, !selected && styles.selectedText]}>{stats("period.all")}</Text>
        </Pressable>
        <View style={styles.history}>
          <HallOfFameLink groupId={groupId} onOpen={() => setOpen(false)} />
        </View>
      </Sheet>
    </>
  );
}

/** The season box's arrows: step through selectable seasons without opening the picker. */
export function SeasonSteps({
  options,
  selectedId,
  onSelect,
}: {
  options: SeasonOption[];
  selectedId: string;
  onSelect: (seasonId: string) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("seasons.picker");
  const { selected, older, newer } = seasonPickerSteps(options, selectedId);
  if (!selected || (!older && !newer)) return null;
  return (
    <View style={styles.steps}>
      <Arrow label={t("older")} icon="chevronLeft" target={older} onSelect={onSelect} />
      <Arrow label={t("newer")} icon="chevronRight" target={newer} onSelect={onSelect} />
    </View>
  );
}

function Arrow({
  label,
  icon,
  target,
  onSelect,
}: {
  label: string;
  icon: "chevronLeft" | "chevronRight";
  target: GroupSeason | undefined;
  onSelect: (seasonId: string) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !target }}
      disabled={!target}
      onPress={() => target && onSelect(target.id)}
      style={({ pressed }) => [styles.arrow, pressed && styles.pressed, !target && styles.disabled]}
    >
      <Icon name={icon} color={colors.text} size={18} />
    </Pressable>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    steps: { flexDirection: "row", gap: theme.space.xs },
    arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.75 },
    option: {
      minHeight: 48,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      alignContent: "center",
      justifyContent: "space-between",
      gap: theme.space.sm,
      paddingHorizontal: 12,
      paddingVertical: theme.space.sm,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: colors.border,
    },
    optionEmpty: { borderColor: "transparent" },
    optionSelected: { backgroundColor: colors.sun, borderColor: colors.ink },
    optionText: { color: colors.text, fontFamily: theme.font.bold, fontSize: 15 },
    selectedText: { color: colors.ink },
    history: { marginTop: theme.space.sm, paddingTop: theme.space.sm, borderTopWidth: 1, borderTopColor: colors.border },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.space.xs },
    chip: {
      fontFamily: theme.font.semibold,
      fontSize: 12,
      lineHeight: 16,
      borderRadius: 999,
      overflow: "hidden",
      paddingHorizontal: theme.space.sm,
      paddingVertical: 2,
    },
    chipActive: { color: colors.accent, backgroundColor: colors.tint },
    chipMuted: { color: colors.text, backgroundColor: colors.border },
    chipOutline: { color: colors.muted, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
    small: { fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
    muted: { color: colors.muted },
  }),
);
