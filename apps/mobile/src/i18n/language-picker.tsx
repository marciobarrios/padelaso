import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { isLoaded } from "expo-font";
import { useTranslations } from "use-intl";
import { localeNames } from "@padelaso/i18n";
import type { LocalePreference } from "@padelaso/data/contracts";
import { Action, Body, Card } from "../components/ui";
import { theme, themedStyles } from "../theme";
import { languageChoices } from "./catalogs";
import { useLanguageSetting } from "./provider";

/**
 * The language picker in settings (MAR-324): Automático and each complete
 * language, written in its own language. A choice is saved in the account and
 * applies at once. Signed in only; the caller checks.
 */
export function LanguagePicker() {
  const styles = useStyles();
  const t = useTranslations("settings.language");
  const { saved, automatic, choose } = useLanguageSetting();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const options: { value: LocalePreference; label: string }[] = [
    { value: null, label: t("automatic", { language: localeNames[automatic] }) },
    ...languageChoices.map((locale) => ({ value: locale, label: localeNames[locale] })),
  ];
  // Until the saved language loads (or if reading it failed), nothing is
  // checked, but a choice can still be saved.
  async function pick(value: LocalePreference) {
    if (busy || value === saved) return;
    setBusy(true);
    setFailed(false);
    try {
      await choose(value);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.title, !isLoaded(theme.font.body) && { fontFamily: undefined }]}>
        {t("title")}
      </Text>
      <Body muted>{t("deviceHint")}</Body>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("title")} style={styles.group}>
        {options.map(({ value, label }) => {
          const checked = saved === value;
          return (
            <Pressable
              key={value ?? "auto"}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled: busy }}
              accessibilityLanguage={value ?? undefined}
              disabled={busy}
              onPress={() => void pick(value)}
              style={({ pressed }) => [styles.option, checked && styles.checked, pressed && styles.pressed]}
            >
              <View style={[styles.dot, checked && styles.dotChecked]} />
              <Text style={[styles.label, !isLoaded(theme.font.body) && { fontFamily: undefined }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {failed && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.label}>
          {t("saveFailed")}
        </Text>
      )}
      <Action outline label={t("systemSettings")} onPress={() => void Linking.openSettings()} />
    </Card>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  title: { color: colors.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 26, fontWeight: "600" },
  group: { gap: theme.space.sm },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space.md,
    minHeight: 48,
    paddingHorizontal: theme.space.md,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checked: { borderColor: colors.accent },
  pressed: { opacity: 0.75 },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.muted },
  dotChecked: { borderColor: colors.accent, borderWidth: 6 },
  label: { color: colors.text, fontFamily: theme.font.body, fontSize: 17, lineHeight: 26, flexShrink: 1 },
}));
