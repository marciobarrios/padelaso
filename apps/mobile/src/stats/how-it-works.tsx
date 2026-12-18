import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../components/icon";
import { Sheet } from "../components/sheet";
import { useStyles as useUIStyles } from "../components/ui";
import { theme, themedStyles, useColors } from "../theme";

/** «¿Cómo funciona?», as the web's sheet: season points, the Elo level and which number to look at. */
export function HowItWorks({
  label,
  text,
  color,
}: {
  /** What screen readers say for the button. */
  label: string;
  /** Words before the ⓘ, such as «desempate»; only the ⓘ without them. */
  text?: string;
  color?: string;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const t = useTranslations("stats.howItWorks");
  const seasons = useTranslations("seasons");
  const elo = useTranslations("elo");
  const tint = color ?? colors.muted;
  const rows = [
    { name: t("points"), measures: t("pointsMeasures"), resets: t("pointsResets") },
    { name: t("elo"), measures: t("eloMeasures"), resets: t("eloResets") },
    { name: t("winRate"), measures: t("winRateMeasures"), resets: t("winRateResets") },
  ];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        hitSlop={text ? { top: 8, bottom: 8 } : undefined}
        style={({ pressed }) => [text ? styles.tag : styles.button, pressed && ui.pressed]}
      >
        {text && <Text style={[styles.tagText, { color: tint }]}>{text}</Text>}
        <Icon name="info" color={tint} size={text ? 12 : 16} />
      </Pressable>
      <Sheet visible={open} title={t("title")} onClose={() => setOpen(false)}>
        <View style={styles.sheet}>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>{t("points")}</Text>
            <Text style={styles.text}>{elo("pointsExplainer")}</Text>
            <Text style={styles.text}>{seasons("tiebreakExplainer")}</Text>
            <Text style={[styles.text, styles.muted]}>{seasons("highlightsDontCount")}</Text>
          </View>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>{t("elo")}</Text>
            <Text style={styles.text}>{elo("explainer")}</Text>
            <Text style={styles.text}>{elo("calibration")}</Text>
            <Text style={[styles.text, styles.muted]}>{elo("factorHelp")}</Text>
          </View>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>{t("compare")}</Text>
            <Text style={styles.text}>{elo("compare")}</Text>
            <View>
              <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Text style={styles.cell} />
                <Text style={[styles.cell, styles.muted]}>{t("measures")}</Text>
                <Text style={[styles.cell, styles.muted]}>{t("resets")}</Text>
              </View>
              {rows.map((row) => (
                <View
                  key={row.name}
                  accessible
                  accessibilityLabel={`${row.name}. ${t("measures")}: ${row.measures}. ${t("resets")}: ${row.resets}`}
                  style={[styles.row, styles.rule]}
                >
                  <Text style={[styles.cell, styles.strong]}>{row.name}</Text>
                  <Text style={styles.cell}>{row.measures}</Text>
                  <Text style={styles.cell}>{row.resets}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </Sheet>
    </>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    tag: { alignSelf: "flex-start", minHeight: 28, flexDirection: "row", alignItems: "center", gap: 4 },
    tagText: { fontFamily: theme.font.body, fontSize: 12 },
    sheet: { gap: theme.space.lg },
    section: { gap: theme.space.sm },
    title: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20 },
    text: { color: colors.text, fontFamily: theme.font.body, fontSize: 15, lineHeight: 22 },
    row: { flexDirection: "row", gap: 8, paddingVertical: 6 },
    rule: { borderTopWidth: 1, borderTopColor: colors.border },
    cell: { flex: 1, color: colors.text, fontFamily: theme.font.body, fontSize: 12, lineHeight: 17 },
    strong: { fontFamily: theme.font.semibold },
    muted: { color: colors.muted },
  }),
);
