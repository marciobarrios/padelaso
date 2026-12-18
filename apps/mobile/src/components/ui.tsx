import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Ball } from "./ball";
import { isLoaded } from "expo-font";
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputProps,
  type RefreshControlProps,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import type { GroupLoadState } from "../competition/group-load";
import { theme, themedStyles, useColors } from "../theme";
import { Icon, type IconName } from "./icon";

export const ScreenScroll = createContext<((compact: boolean) => void) | null>(null);
/** True on a detail screen drawn above the tab bar, which keeps the bottom safe area. */
export const TabBarBelow = createContext(false);

/** Scrolls the screen so a view inside it sits at the top, as an in-page link does on the web. */
const ScrollIntoView = createContext<((target: HostInstance | null) => void) | null>(null);
export const useScrollIntoView = () => useContext(ScrollIntoView);

/** Extends the stack header over the intro on screens outside the group tabs. */
export function CoverHeading({
  title,
  subtitle,
  dropBall,
}: {
  title: string;
  subtitle?: string;
  dropBall?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.cover, dropBall && styles.signInCover]}>
      <Ball size={92} drop={dropBall} />
      <Text accessibilityRole="header" style={styles.coverTitle}>{title}</Text>
      {subtitle && <Text style={styles.coverCopy}>{subtitle}</Text>}
    </View>
  );
}

export function Screen({
  children,
  refreshControl,
  footer,
}: {
  children: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  /** A bar pinned under the scrolling content, above the keyboard, like the web's sticky bottom bar. */
  footer?: ReactNode;
}) {
  const styles = useStyles();
  const collapse = useContext(ScreenScroll);
  const tabBarBelow = useContext(TabBarBelow);
  const insets = useSafeAreaInsets();
  const keepsBottom = !collapse && !tabBarBelow;
  // The keyboard's position is on screen, the avoider's within the screen under the header.
  const [headerOffset, setHeaderOffset] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const frame = useRef<HostInstance>(null);
  const offset = useRef(0);
  // Both positions are on screen, so the target's place in the list is its distance from the
  // list's top plus how far the list has scrolled.
  const scrollIntoView = useCallback((target: HostInstance | null) => {
    target?.measureInWindow((_x, targetY) =>
      frame.current?.measureInWindow((_fx, frameY) =>
        scroll.current?.scrollTo({ y: Math.max(0, offset.current + targetY - frameY - theme.space.md), animated: true }),
      ),
    );
  }, []);
  // With a footer the avoider shrinks the list instead of iOS insetting it, so a field the
  // keyboard pushed out of the shorter list is scrolled back into it.
  const hasFooter = !!footer;
  useEffect(() => {
    if (!hasFooter) return;
    const shown = Keyboard.addListener("keyboardDidShow", () => {
      const input = TextInput.State.currentlyFocusedInput();
      input?.measureInWindow((_x, inputY, _w, inputHeight) =>
        frame.current?.measureInWindow((_fx, frameY, _fw, frameHeight) => {
          if (inputY < frameY || inputY + inputHeight > frameY + frameHeight) scrollIntoView(input);
        }),
      );
    });
    return () => shown.remove();
  }, [hasFooter, scrollIntoView]);
  return (
    <SafeAreaView style={styles.fill} edges={keepsBottom && !footer ? ["left", "right", "bottom"] : ["left", "right"]}>
      <KeyboardAvoidingView
        style={styles.fill}
        // Android too: edge to edge, its window no longer shrinks for the keyboard.
        behavior="padding"
        keyboardVerticalOffset={headerOffset}
        enabled={!!footer}
        onLayout={(event) => {
          const { y } = event.nativeEvent.layout;
          if (footer) frame.current?.measureInWindow((_x, top) => setHeaderOffset(top - y));
        }}
      >
        <View ref={frame} collapsable={false} style={styles.fill}>
          <ScrollIntoView.Provider value={scrollIntoView}>
            <ScrollView
              ref={scroll}
              onScroll={(event) => {
                offset.current = event.nativeEvent.contentOffset.y;
                collapse?.(event.nativeEvent.contentOffset.y > 12);
              }}
              scrollEventThrottle={32}
              contentContainerStyle={styles.content}
              refreshControl={refreshControl}
              // A tap on a button submits even while the keyboard is open.
              keyboardShouldPersistTaps="handled"
              // iOS scrolls a focused field and the button under it above the keyboard; with a
              // footer the avoider already lifts the whole screen.
              automaticallyAdjustKeyboardInsets={!footer}
            >
              {children}
            </ScrollView>
          </ScrollIntoView.Provider>
        </View>
        {footer && (
          // The bar's own colour runs under the home indicator.
          <View style={[styles.footer, keepsBottom && { paddingBottom: Math.max(theme.space.md, insets.bottom) }]}>
            {footer}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Never hold back content. Only the loading message waits. */
export function LoadingStatus({ label }: { label: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <><Ball /><Body muted>{label}</Body></> : null;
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
        <LoadingStatus label={loading} />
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
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("native.season");
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={colors.accent}
          colors={[colors.accent]}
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
  const styles = useStyles();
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
  const styles = useStyles();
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
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
}
/** A settings-style section, as on the web: its title above, then its box (or, with `bare`, what it holds as is). */
export function Section({ title, children, bare = false }: { title: string; children: ReactNode; bare?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.sectionTitle, !isLoaded(theme.font.heading) && { fontFamily: undefined }]}
      >
        {title}
      </Text>
      {bare ? children : <Card>{children}</Card>}
    </View>
  );
}
export function Action({
  label,
  onPress,
  disabled = false,
  outline = false,
  destructive = false,
  icon,
  short = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** A secondary action inside a card, like the web's outline button. */
  outline?: boolean;
  /** An action that deletes something for good, like the web's destructive button. */
  destructive?: boolean;
  /** A line icon before the label, as the web's buttons carry. */
  icon?: IconName;
  /** 44 points tall, like the web's `min-h-11` buttons. */
  short?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        icon && styles.withIcon,
        short && styles.short,
        outline && styles.outline,
        destructive && styles.destructive,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {icon && <Icon name={icon} size={16} strokeWidth={2.5} color={destructive ? colors.danger : outline ? colors.text : colors.ink} />}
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
  const styles = useStyles();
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
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Body muted>{label}</Body>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, !isLoaded(theme.font.body) && { fontFamily: undefined }]}
        {...input}
      />
    </View>
  );
}
/** A form error, announced when it appears. */
export function ErrorText({ children }: { children: ReactNode }) {
  const styles = useStyles();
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
export const useStyles = themedStyles((colors) => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  content: {
    paddingHorizontal: theme.space.md,
    paddingVertical: 22,
    gap: 20,
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  cover: { alignItems: "center", padding: 28, gap: 16, marginTop: -22, marginHorizontal: -16, backgroundColor: colors.court, borderBottomWidth: colors.headerRule, borderColor: colors.line },
  // The 92-point sign-in ball rebounds 48 points on its first impact.
  signInCover: { paddingTop: 50 },
  coverTitle: { fontFamily: theme.font.heading, fontSize: 38, letterSpacing: -1, color: "white", textAlign: "center" },
  coverCopy: { fontFamily: theme.font.body, fontSize: 17, color: "white", textAlign: "center" },
  heading: {
    color: colors.text,
    fontFamily: theme.font.heading,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: -0.75,
  },
  body: {
    color: colors.text,
    fontFamily: theme.font.body,
    fontSize: 16,
    lineHeight: 22,
  },
  muted: { color: colors.muted },
  error: { color: colors.danger },
  field: { gap: theme.space.sm },
  input: {
    color: colors.text,
    fontFamily: theme.font.body,
    fontSize: 17,
    minHeight: 48,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    borderColor: colors.line,
    borderWidth: 2,
    borderRadius: theme.control,
    backgroundColor: colors.surface,
  },
  section: { gap: 12 },
  sectionTitle: { paddingHorizontal: 4, color: colors.text, fontFamily: theme.font.heading, fontSize: 22, lineHeight: 28 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: 3,
    boxShadow: colors.shadow,
    borderRadius: theme.radius,
    padding: theme.space.md,
    gap: theme.space.md,
  },
  action: {
    backgroundColor: colors.sun,
    borderWidth: 3,
    borderColor: colors.ink,
    boxShadow: colors.shadow,
    borderRadius: theme.control,
    paddingVertical: 12,
    paddingHorizontal: theme.space.md,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: {
    color: colors.ink,
    fontFamily: theme.font.bold,
    fontSize: 17,
    textAlign: "center",
  },
  withIcon: { flexDirection: "row", gap: 6 },
  short: { minHeight: 44, paddingVertical: 8 },
  outline: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 2 },
  outlineText: { color: colors.text },
  destructive: { backgroundColor: colors.dangerTint, borderColor: colors.danger, borderWidth: 2, boxShadow: "none" },
  destructiveText: { color: colors.danger },
  note: { backgroundColor: colors.surface, borderRadius: theme.radius, padding: theme.space.md },
  footer: {
    gap: 12,
    padding: theme.space.md,
    borderTopWidth: 3,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.7, boxShadow: "none" },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "center" },
  linkText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 16 },
}));
