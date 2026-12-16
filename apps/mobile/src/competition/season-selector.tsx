import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { seasonName, seasonPickerLabel, seasonStatusLabel } from "@padelaso/domain/season-copy";
import {
  seasonPickerSteps,
  type GroupSeason,
  type SeasonOption,
} from "@padelaso/domain/season-lifecycle";
import { Sheet } from "../components/sheet";
import { theme } from "../theme";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";

export function SeasonStatusChip({ season }: { season: GroupSeason }) {
  const t = useTranslations("seasons.picker");
  const m = useMessage();
  return (
    <View style={styles.chips}>
      <Text style={[styles.chip, season.status === "active" ? styles.chipActive : styles.chipMuted]}>
        {m(seasonStatusLabel(season.status))}
      </Text>
      {season.backfilledAt && (
        <Text style={[styles.chip, styles.chipOutline]}>{t("retroactive")}</Text>
      )}
    </View>
  );
}

/**
 * Season picker (MAR-236 §4.1): arrows step through selectable seasons and the
 * sheet lists every quarter newest first. `options` is newest first.
 */
export function SeasonSelector({
  options,
  selectedId,
  onSelect,
}: {
  options: SeasonOption[];
  selectedId: string;
  onSelect: (seasonId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("seasons.picker");
  const m = useMessage();
  const { selected, older, newer } = seasonPickerSteps(options, selectedId);
  if (!selected) return null;
  const choose = (seasonId: string) => {
    setOpen(false);
    onSelect(seasonId);
  };

  return (
    <View style={styles.bar}>
      <Arrow label={t("older")} glyph="‹" target={older} onSelect={onSelect} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={m(seasonPickerLabel(selected))}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.current, pressed && styles.pressed]}
      >
        <Text style={styles.currentText}>
          {m(seasonName(selected))} · {m(seasonStatusLabel(selected.status))} ▾
        </Text>
      </Pressable>
      <Arrow label={t("newer")} glyph="›" target={newer} onSelect={onSelect} />

      <Sheet visible={open} title={t("history")} onClose={() => setOpen(false)}>
        {options.map(({ season, selectable }) =>
          selectable ? (
            <Pressable
              key={season.id}
              accessibilityRole="button"
              accessibilityState={{ selected: season.id === selectedId }}
              onPress={() => choose(season.id)}
              style={({ pressed }) => [
                styles.option,
                season.id === selectedId && styles.optionSelected,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.optionText, season.id === selectedId && styles.selectedText]}>
                {m(seasonName(season))}
              </Text>
              <SeasonStatusChip season={season} />
            </Pressable>
          ) : (
            <View
              key={season.id}
              accessible
              accessibilityLabel={`${m(seasonName(season))}. ${t("noMatches")}`}
              style={styles.option}
            >
              <Text style={[styles.optionText, styles.muted]}>{m(seasonName(season))}</Text>
              <Text style={[styles.small, styles.muted]}>{t("noMatches")}</Text>
            </View>
          ),
        )}
      </Sheet>
    </View>
  );
}

function Arrow({
  label,
  glyph,
  target,
  onSelect,
}: {
  label: string;
  glyph: string;
  target: GroupSeason | undefined;
  onSelect: (seasonId: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !target }}
      disabled={!target}
      onPress={() => target && onSelect(target.id)}
      style={({ pressed }) => [styles.arrow, (pressed || !target) && styles.pressed, !target && styles.disabled]}
    >
      {/* An icon: it grows a little with the text size, not enough to crowd the season name. */}
      <Text style={styles.arrowText} maxFontSizeMultiplier={1.5}>
        {glyph}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.xs,
    backgroundColor: theme.color.surface,
    borderRadius: 999,
    paddingHorizontal: theme.space.xs,
  },
  arrow: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 999 },
  arrowText: { color: theme.color.text, fontSize: 28 },
  disabled: { opacity: 0.35 },
  current: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.space.sm,
    borderRadius: 999,
  },
  currentText: {
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
  pressed: { opacity: 0.75 },
  option: {
    minHeight: 52,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    borderRadius: theme.radius,
  },
  optionSelected: { backgroundColor: theme.color.surface, borderColor: theme.color.accent, borderWidth: 1 },
  optionText: { color: theme.color.text, fontFamily: theme.font.body, fontSize: 17, fontWeight: "500" },
  selectedText: { color: theme.color.accent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.space.xs },
  chip: {
    fontFamily: theme.font.body,
    fontSize: 13,
    lineHeight: 18,
    borderRadius: 999,
    overflow: "hidden",
    paddingHorizontal: theme.space.sm,
    paddingVertical: 2,
  },
  chipActive: { color: theme.color.onAccent, backgroundColor: theme.color.accent },
  chipMuted: { color: theme.color.text, backgroundColor: theme.color.border },
  chipOutline: { color: theme.color.muted, borderColor: theme.color.border, borderWidth: 1 },
  small: { fontFamily: theme.font.body, fontSize: 13, lineHeight: 18 },
  muted: { color: theme.color.muted },
});
