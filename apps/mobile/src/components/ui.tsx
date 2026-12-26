import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { Ball } from "./ball";
import { isLoaded } from "expo-font";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputProps,
  type TextProps,
  type RefreshControlProps,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router, Stack, useLocalSearchParams, usePathname } from "expo-router";
import { useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import type { GroupLoadState } from "../competition/group-load";
import { theme, themedStyles, useColors } from "../theme";
import { Icon, type IconName } from "./icon";

/** A tab screen's header: the screen's scroll view shows it above the content, so it scrolls away. */
export const TabHeader = createContext<ReactNode>(null);
/** True on a detail screen drawn above the tab bar, which keeps the bottom safe area. */
export const TabBarBelow = createContext(false);

/**
 * Scrolls the screen so a view inside it sits at the top, as an in-page link does on the web.
 * With `onlyIfHidden`, a view already in full view stays where it is.
 */
const ScrollIntoView = createContext<((target: HostInstance | null, onlyIfHidden?: boolean) => void) | null>(null);
export const useScrollIntoView = () => useContext(ScrollIntoView);
/**
 * Scrolls a view to the top as soon as the screen opens, and keeps it there while what's around it
 * loads or changes size, until the user touches or scrolls the list. Returns how to stop.
 */
const KeepAtTop = createContext<((target: HostInstance | null) => () => void) | null>(null);
export const useKeepAtTop = () => useContext(KeepAtTop);

/** True on the blue cover (`Cover`), where text is white and centred. Cards on it go back to false. */
export const OnCover = createContext(false);

function watchKeyboard(changed: () => void) {
  const events = [Keyboard.addListener("keyboardDidShow", changed), Keyboard.addListener("keyboardDidHide", changed)];
  return () => events.forEach((event) => event.remove());
}
/**
 * Where the open keyboard starts on screen, on Android: edge to edge, its window no longer shrinks
 * for the keyboard. Unlike `KeyboardAvoidingView`, it also sees a keyboard that was already open
 * when the screen appeared, as in a form's second step. Always null on iOS.
 */
const useAndroidKeyboardTop = () =>
  useSyncExternalStore(watchKeyboard, () =>
    Platform.OS === "android" ? (Keyboard.metrics()?.screenY ?? null) : null,
  );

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
  const header = useContext(TabHeader);
  const tabBarBelow = useContext(TabBarBelow);
  const insets = useSafeAreaInsets();
  const keepsBottom = !header && !tabBarBelow;
  // The keyboard's position is on screen, the avoider's within the screen under the header.
  const [headerOffset, setHeaderOffset] = useState(0);
  // Android: padding shrinks the list, which then scrolls to the focused field by itself.
  const keyboardTop = useAndroidKeyboardTop();
  const [bottomEdge, setBottomEdge] = useState(0);
  const covered = keyboardTop === null ? 0 : Math.max(0, bottomEdge - keyboardTop);
  const scroll = useRef<ScrollViewInstance>(null);
  const frame = useRef<HostInstance>(null);
  const offset = useRef(0);
  // Both positions are on screen, so the target's place in the list is its distance from the
  // list's top plus how far the list has scrolled.
  const scrollIntoView = useCallback((target: HostInstance | null, onlyIfHidden = false) => {
    target?.measureInWindow((_x, targetY, _w, targetHeight) =>
      frame.current?.measureInWindow((_fx, frameY, _fw, frameHeight) => {
        if (onlyIfHidden && targetY >= frameY && targetY + targetHeight <= frameY + frameHeight) return;
        scroll.current?.scrollTo({ y: Math.max(0, offset.current + targetY - frameY - theme.space.md), animated: true });
      }),
    );
  }, []);
  const kept = useRef<HostInstance>(null);
  // Where the list was put to keep it there: a move to anywhere else is the user's.
  const placed = useRef<number[]>([]);
  // Measured from the content's top, which moves with it, so a scroll in progress doesn't matter.
  const scrollToKept = useCallback(() => {
    const target = kept.current;
    target?.measureInWindow((_x, targetY) =>
      scroll.current?.getInnerViewRef()?.measureInWindow((_cx, contentY) => {
        if (kept.current !== target) return;
        const y = Math.max(0, targetY - contentY - theme.space.md);
        placed.current.push(y);
        scroll.current?.scrollTo({ y, animated: false });
      }),
    );
  }, []);
  const keepAtTop = useCallback((target: HostInstance | null) => {
    kept.current = target;
    placed.current = [];
    scrollToKept();
    return () => {
      if (kept.current === target) kept.current = null;
    };
  }, [scrollToKept]);
  // With a footer the avoider shrinks the list instead of iOS insetting it, so a field the
  // keyboard pushed out of the shorter list is scrolled back into it.
  const hasFooter = !!footer;
  useEffect(() => {
    if (!hasFooter) return;
    const shown = Keyboard.addListener("keyboardDidShow", () =>
      scrollIntoView(TextInput.State.currentlyFocusedInput() ?? null, true),
    );
    return () => shown.remove();
  }, [hasFooter, scrollIntoView]);
  return (
    <SafeAreaView style={styles.fill} edges={keepsBottom && !footer ? ["left", "right", "bottom"] : ["left", "right"]}>
      <KeyboardAvoidingView
        // iOS pads the screen here; Android, with `covered`.
        style={[styles.fill, { paddingBottom: covered }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={headerOffset}
        enabled={hasFooter}
        onLayout={(event) => {
          const { y, height } = event.nativeEvent.layout;
          if (!hasFooter && Platform.OS === "ios") return;
          frame.current?.measureInWindow((_x, top) => {
            setHeaderOffset(top - y);
            setBottomEdge(top + height);
          });
        }}
      >
        <View ref={frame} collapsable={false} style={styles.fill}>
          <ScrollIntoView.Provider value={scrollIntoView}>
            <KeepAtTop.Provider value={keepAtTop}>
              <ScrollView
                ref={scroll}
                onContentSizeChange={scrollToKept}
                onTouchStart={() => {
                  kept.current = null;
                }}
                onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                  const moved = Math.abs(contentOffset.y - offset.current) > 1;
                  offset.current = contentOffset.y;
                  // A screen reader scrolls without touching. The list can't go past its end, so a
                  // place beyond it counts as the end.
                  const end = Math.max(0, contentSize.height - layoutMeasurement.height);
                  if (moved && !placed.current.some((y) => Math.abs(Math.min(y, end) - contentOffset.y) <= 1)) kept.current = null;
                }}
                scrollEventThrottle={32}
                contentContainerStyle={header ? styles.grow : styles.content}
                refreshControl={refreshControl}
                // A tap on a button submits even while the keyboard is open.
                keyboardShouldPersistTaps="handled"
                // iOS scrolls a focused field and the button under it above the keyboard; with a
                // footer the avoider already lifts the whole screen.
                automaticallyAdjustKeyboardInsets={!footer}
              >
                {header ? (
                  <>
                    {header}
                    <View style={styles.content}>
                      <TabHeader.Provider value={null}>{children}</TabHeader.Provider>
                    </View>
                  </>
                ) : (
                  children
                )}
              </ScrollView>
            </KeepAtTop.Provider>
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

/** «Volver a mi cuenta», under a message that leaves nothing else to do: the way out when a link opened the screen. */
export function BackToAccount({
  onPress = () => router.dismissTo("/"),
  outline = false,
}: {
  onPress?: () => void;
  outline?: boolean;
}) {
  const t = useTranslations("native.app");
  return <Action outline={outline} label={t("backToAccount")} onPress={onPress} />;
}

/**
 * The ways out of a screen this account can't see. When a link opened it
 * (`linkedHref`), «Usar otra cuenta» comes first: it signs out and opens the
 * same link after signing in again (MAR-663).
 */
export function NoAccessActions({ onBack }: { onBack?: () => void }) {
  const t = useTranslations("cards.landing");
  const { controller, state } = useAuth();
  const { linked, temporada } = useLocalSearchParams<{ linked?: string; temporada?: string }>();
  const pathname = usePathname();
  return (
    <>
      {linked && (
        <Action
          label={t("useAnotherAccount")}
          disabled={state.busy}
          onPress={() => void controller?.switchAccount(temporada ? `${pathname}?temporada=${temporada}` : pathname)}
        />
      )}
      <BackToAccount outline={!!linked} onPress={onBack} />
    </>
  );
}

/** The group is gone, or the user isn't in it. */
export function MissingGroup() {
  const t = useTranslations("native.season");
  return (
    <>
      {/* A tab hides it while it loads, under its own header. */}
      <Stack.Screen options={{ headerShown: true }} />
      <Body>{t("missingGroup")}</Body>
      <NoAccessActions />
    </>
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
  const common = useTranslations("common");
  if (state.status === "ready") return null;
  return (
    <Screen>
      {state.status === "loading" ? (
        <LoadingStatus label={loading} />
      ) : state.status === "missing" ? (
        <MissingGroup />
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
  // Only a pull shows the spinner. A refresh on the way back to a screen starts before it's in the window:
  // React Native moves the content down, iOS ignores the start, and nothing moves it back (MAR-714).
  const [pulled, setPulled] = useState(false);
  if (pulled && !refreshing) setPulled(false);
  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={pulled && refreshing}
          onRefresh={() => {
            setPulled(true);
            refresh();
          }}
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
export function Heading({ children }: { children: string }) {
  const styles = useStyles();
  const onCover = useContext(OnCover);
  return (
    <WholeWords
      accessibilityRole="header"
      label={children}
      style={[
        styles.heading,
        onCover && styles.coverHeading,
        !isLoaded(theme.font.heading) && { fontFamily: undefined },
      ]}
    />
  );
}
export function Body({
  children,
  muted = false,
}: {
  children: ReactNode;
  muted?: boolean;
}) {
  return <Text style={useBodyStyle(muted)}>{children}</Text>;
}
/** `Body` for a text with long words, which stay whole at the large text sizes. */
export function WholeBody({ muted = false, ...text }: { label: string; muted?: boolean; children?: ReactNode }) {
  return <WholeWords {...text} accessibilityLabel={text.label} style={useBodyStyle(muted)} />;
}
function useBodyStyle(muted: boolean) {
  const styles = useStyles();
  const onCover = useContext(OnCover);
  return [
    styles.body,
    !isLoaded(theme.font.body) && { fontFamily: undefined },
    muted && styles.muted,
    onCover && (muted ? styles.coverMuted : styles.coverBody),
  ];
}
export function Card({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <OnCover.Provider value={false}>
      <View style={styles.card}>{children}</View>
    </OnCover.Provider>
  );
}
/** A settings-style section, as on the web: its title above, then its box (or, with `bare`, what it holds as is). */
export function Section({ title, children, bare = false }: { title: string; children: ReactNode; bare?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <WholeWords
        accessibilityRole="header"
        label={title}
        style={[styles.sectionTitle, !isLoaded(theme.font.heading) && { fontFamily: undefined }]}
      />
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
  inRow = false,
  maxScale,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** A secondary action inside a card, like the web's outline button. */
  outline?: boolean;
  /** An action that deletes something for good, like the web's destructive button; with `outline`, an outline button with red text. */
  destructive?: boolean;
  /** A line icon before the label, as the web's buttons carry. */
  icon?: IconName;
  /** 44 points tall, like the web's `min-h-11` buttons. */
  short?: boolean;
  /**
   * Beside another action: as tall as it, and the longer label gets more of the row.
   * With `flexWrap: "wrap"` on the row, they stack when the labels don't fit on one line each.
   */
  inRow?: boolean;
  /** The most its text grows, so buttons side by side keep the same size. */
  maxScale?: number;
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
        inRow && styles.inRow,
        outline && styles.outline,
        destructive && !outline && styles.destructive,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      {icon && <Icon name={icon} size={16} strokeWidth={2.5} color={destructive ? colors.danger : outline ? colors.text : colors.ink} />}
      <WholeWords
        label={label}
        maxScale={maxScale}
        style={[
          styles.actionText,
          icon && styles.withIconText,
          outline && styles.outlineText,
          destructive && styles.destructiveText,
          !isLoaded(theme.font.body) && { fontFamily: undefined },
        ]}
      />
    </Pressable>
  );
}
/** Whether a text's lines, from `onTextLayout`, break inside a word. A line between words ends in the space, in a hyphen, or in a zero-width space, which marks where an email may wrap. */
export const breaksWord = (lines: readonly { text: string }[]) =>
  lines.slice(0, -1).some((line) => !/[\s\u200b-]$/.test(line.text));
/**
 * True at iOS's accessibility text sizes on a phone: what sits side by side at the default size
 * goes one under the other, or its words would break.
 */
export function useStacked() {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale < 240;
}
type WholeWordsProps = Omit<TextProps, "children" | "onTextLayout" | "maxFontSizeMultiplier"> & {
  label: string;
  /** What to draw for the label, when parts of it have their own style. */
  children?: ReactNode;
  /** The most the text grows, when that's less than the phone's text size. */
  maxScale?: number;
};
/** A text, such as a button's or a heading. It shrinks, never below its default size, while one of its words is too long for a line and breaks. */
export function WholeWords({ maxScale = Infinity, ...text }: WholeWordsProps) {
  const { fontScale, width } = useWindowDimensions();
  const largest = Math.min(fontScale, maxScale);
  // Starts again at full size when any of these changes.
  return <ShrinkingText key={`${text.label} ${largest} ${width}`} {...text} fontScale={largest} />;
}
function ShrinkingText({ label, children = label, fontScale, ...text }: Omit<WholeWordsProps, "maxScale"> & { fontScale: number }) {
  const [scale, setScale] = useState(fontScale);
  return (
    <Text
      // A new text at each step: Android's first steps can leave the drawn size as it was, and an
      // unchanged text doesn't report its lines again.
      key={scale}
      {...text}
      maxFontSizeMultiplier={Math.max(1, scale)}
      onTextLayout={
        scale > 1
          ? ({ nativeEvent: { lines } }) => {
              if (breaksWord(lines)) setScale(scale * 0.9);
            }
          : undefined
      }
    >
      {children}
    </Text>
  );
}
/** A centred text link, like the group screen's ways in to its other screens; white and underlined on the cover. */
export function TextLink({
  label,
  hint,
  disabled = false,
  onPress,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const onCover = useContext(OnCover);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.link, (pressed || disabled) && styles.pressed]}
    >
      <Text style={[styles.linkText, onCover && styles.coverLink, !isLoaded(theme.font.body) && { fontFamily: undefined }]}>{label}</Text>
    </Pressable>
  );
}
/** A labelled text input; the label is also what screen readers announce. */
export function Field({
  label,
  onChangeText,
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
  const field = useRef<HostInstance>(null);
  const scrollIntoView = useScrollIntoView();
  return (
    <View ref={field} collapsable={false} style={styles.field}>
      <Body muted>{label}</Body>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, !isLoaded(theme.font.body) && { fontFamily: undefined }]}
        {...input}
        onChangeText={(value) => {
          onChangeText?.(value);
          // Scrolled away, as after an error at the submit button, iOS leaves it out of view.
          scrollIntoView?.(field.current, true);
        }}
      />
    </View>
  );
}
/** A form error, announced when it appears. */
export function ErrorText({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const onCover = useContext(OnCover);
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.body, styles.error, onCover && styles.coverError, !isLoaded(theme.font.body) && { fontFamily: undefined }]}
    >
      {children}
    </Text>
  );
}
export const useStyles = themedStyles((colors) => StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  grow: { flexGrow: 1 },
  content: {
    paddingHorizontal: theme.space.md,
    paddingVertical: 22,
    gap: 20,
    flexGrow: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  coverHeading: { color: "white", fontSize: 38, lineHeight: 42, letterSpacing: -1, textAlign: "center" },
  coverBody: { color: "white", textAlign: "center" },
  coverMuted: { color: "#e6ecff", fontSize: 14, lineHeight: 20, textAlign: "center" },
  coverLink: { color: "white", textDecorationLine: "underline" },
  coverError: { color: colors.ink, textAlign: "center", backgroundColor: "#ffd0e6", borderRadius: 12, padding: 12, overflow: "hidden" },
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
  withIconText: { flexShrink: 1 },
  short: { minHeight: 44, paddingVertical: 8 },
  inRow: { flexGrow: 1, flexShrink: 1, paddingHorizontal: theme.space.sm },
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
