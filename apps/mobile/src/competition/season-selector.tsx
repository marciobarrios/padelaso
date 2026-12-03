import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { seasonName, seasonPickerLabel, seasonStatusLabel } from "@padelaso/domain/season-copy";
import {
  seasonPickerSteps,
  type GroupSeason,
  type SeasonOption,
} from "@padelaso/domain/season-lifecycle";
import { Heading } from "../components/ui";
import { theme } from "../theme";
import { useTranslations } from "use-intl";
import { useMessage } from "../i18n/message";

const ios = Platform.OS === "ios";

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
  const common = useTranslations("common");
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

      {/* iOS presents a native page sheet; Android ignores presentationStyle, so it gets a bottom sheet over a dimmed backdrop. */}
      <Modal
        visible={open}
        animationType="slide"
        {...(ios ? { presentationStyle: "pageSheet" } : { transparent: true, statusBarTranslucent: true, navigationBarTranslucent: true })}
        onRequestClose={() => setOpen(false)}
      >
        <SafeAreaProvider>
          <View style={ios ? styles.fill : styles.backdrop}>
            {!ios && (
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setOpen(false)}
                accessible={false}
                importantForAccessibility="no"
              />
            )}
            <SafeAreaView
              style={[styles.sheet, !ios && styles.bottomSheet]}
              edges={ios ? ["top", "bottom", "left", "right"] : ["bottom", "left", "right"]}
            >
              <View style={styles.sheetHeader}>
                <View style={styles.sheetTitle}>
                  <Heading>{t("history")}</Heading>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOpen(false)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.close, pressed && styles.pressed]}
                >
                  <Text style={styles.closeText}>{common("close")}</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.list}>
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
              </ScrollView>
            </SafeAreaView>
          </View>
        </SafeAreaProvider>
      </Modal>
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
  fill: { flex: 1 },
  sheet: { flex: 1, backgroundColor: theme.color.background },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  bottomSheet: {
    flex: 0,
    maxHeight: "85%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderColor: theme.color.border,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.space.sm,
    padding: theme.space.lg,
    paddingBottom: theme.space.md,
  },
  sheetTitle: { flex: 1, minWidth: 0 },
  close: { minHeight: 44, justifyContent: "center", paddingHorizontal: theme.space.sm },
  closeText: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 17, fontWeight: "600" },
  list: { paddingHorizontal: theme.space.md, paddingBottom: theme.space.lg, gap: theme.space.xs },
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
