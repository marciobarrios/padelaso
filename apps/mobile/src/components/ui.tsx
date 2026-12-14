import type { ReactElement, ReactNode } from "react";
import { isLoaded } from "expo-font";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type RefreshControlProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import type { GroupLoadState } from "../competition/group-load";
import { theme } from "../theme";

export function Screen({
  children,
  refreshControl,
}: {
  children: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  return (
    <SafeAreaView style={styles.fill} edges={["left", "right", "bottom"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={refreshControl}
        // A tap on a button submits even while the keyboard is open.
        keyboardShouldPersistTaps="handled"
        // iOS scrolls a focused field and the button under it above the keyboard.
        automaticallyAdjustKeyboardInsets
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
/**
 * A group screen before its data is ready: the `loading` line, the
 * not-a-member message, or `failed` with «Reintentar». Null once it's ready.
 */
export function GroupNotReady({
  state,
  retry,
  loading,
  failed,
}: {
  state: GroupLoadState<unknown>;
  retry: () => void;
  loading: string;
  failed: string;
}) {
  const t = useTranslations("native.season");
  const common = useTranslations("common");
  if (state.status === "ready") return null;
  return (
    <Screen>
      {state.status === "loading" ? (
        <Body>{loading}</Body>
      ) : state.status === "missing" ? (
        <Body>{t("missingGroup")}</Body>
      ) : (
        <>
          <Body>{failed}</Body>
          <Action label={common("retry")} onPress={retry} />
        </>
      )}
    </Screen>
  );
}
/**
 * A group screen with its data: pull to refresh, and the «couldn't update»
 * note while it still shows the previous load (`stale`).
 */
export function GroupScreen({
  stale,
  refreshing,
  refresh,
  children,
}: {
  stale: boolean;
  refreshing: boolean;
  refresh: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("native.season");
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
      {stale && (
        <View accessibilityRole="alert" style={styles.note}>
          <Body muted>{t("stale")}</Body>
        </View>
      )}
      {children}
    </Screen>
  );
}
export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.heading,
        !isLoaded(theme.font.heading) && { fontFamily: undefined },
      ]}
    >
      {children}
    </Text>
  );
}
export function Body({
  children,
  muted = false,
}: {
  children: ReactNode;
  muted?: boolean;
}) {
  return (
    <Text
      style={[
        styles.body,
        !isLoaded(theme.font.body) && { fontFamily: undefined },
        muted && styles.muted,
      ]}
    >
      {children}
    </Text>
  );
}
export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}
export function Action({
  label,
  onPress,
  disabled = false,
  outline = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** A secondary action inside a card, like the web's outline button. */
  outline?: boolean;
  /** An action that deletes something for good, like the web's destructive button. */
  destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        outline && styles.outline,
        destructive && styles.destructive,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          outline && styles.outlineText,
          destructive && styles.destructiveText,
          !isLoaded(theme.font.body) && { fontFamily: undefined },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
/** A centred text link, like the group screen's ways in to its other screens. */
export function TextLink({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={[styles.linkText, !isLoaded(theme.font.body) && { fontFamily: undefined }]}>{label}</Text>
    </Pressable>
  );
}
/** A labelled text input; the label is also what screen readers announce. */
export function Field({
  label,
  ...input
}: { label: string } & Pick<
  TextInputProps,
  | "value"
  | "onChangeText"
  | "onSubmitEditing"
  | "placeholder"
  | "maxLength"
  | "autoCapitalize"
  | "autoCorrect"
  | "autoFocus"
  | "editable"
  | "returnKeyType"
  | "secureTextEntry"
  | "keyboardType"
  | "autoComplete"
  | "textContentType"
>) {
  return (
    <View style={styles.field}>
      <Body muted>{label}</Body>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.color.muted}
        style={[styles.input, !isLoaded(theme.font.body) && { fontFamily: undefined }]}
        {...input}
      />
    </View>
  );
}
/** A form error, announced when it appears. */
export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.body, styles.error, !isLoaded(theme.font.body) && { fontFamily: undefined }]}
    >
      {children}
    </Text>
  );
}
export const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.color.background },
  content: {
    padding: theme.space.lg,
    gap: theme.space.lg,
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  heading: {
    color: theme.color.text,
    fontFamily: theme.font.heading,
    fontSize: 28,
    lineHeight: 36,
  },
  body: {
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    lineHeight: 26,
  },
  muted: { color: theme.color.muted },
  error: { color: theme.color.danger },
  field: { gap: theme.space.sm },
  input: {
    color: theme.color.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    minHeight: 48,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    borderColor: theme.color.border,
    borderWidth: 1,
    borderRadius: theme.radius,
    backgroundColor: theme.color.surface,
  },
  card: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.border,
    borderWidth: 1,
    borderRadius: theme.radius,
    padding: theme.space.md,
    gap: theme.space.md,
  },
  action: {
    backgroundColor: theme.color.accent,
    borderRadius: theme.radius,
    padding: theme.space.md,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: {
    color: theme.color.onAccent,
    fontFamily: theme.font.body,
    fontSize: 17,
    textAlign: "center",
  },
  outline: { backgroundColor: "transparent", borderColor: theme.color.border, borderWidth: 1 },
  outlineText: { color: theme.color.text },
  destructive: { backgroundColor: "transparent", borderColor: theme.color.danger, borderWidth: 1 },
  destructiveText: { color: theme.color.danger },
  note: { backgroundColor: theme.color.surface, borderRadius: theme.radius, padding: theme.space.md },
  pressed: { opacity: 0.75 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "center" },
  linkText: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 15, fontWeight: "600" },
});
