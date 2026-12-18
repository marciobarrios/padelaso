import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, LayoutAnimation, Pressable, StyleSheet, Text, View } from "react-native";
import { router, Stack, useFocusEffect, useNavigation, type NativeStackNavigationProp } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import { rememberGroup } from "../groups/active-group";
import { GroupPicker } from "../groups/group-picker";
import { theme, themedStyles, useColors } from "../theme";
import { HeaderAction } from "./header-action";
import { ScreenScroll, TabBarBelow } from "./ui";

const icons = {
  home: "M3 10 12 3l9 7v11h-7v-7h-4v7H3Z",
  players: "M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M9 10a4 4 0 1 0 0-8 4 4 0 1 0 0 8M16 3a4 4 0 0 1 0 7m2 4q4 1 4 7",
  newMatch: "M12 4v16M4 12h16",
  stats: "M3 21h18M6 17v-6m6 6V3m6 14V8",
  settings:
    "M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M12 16a4 4 0 1 0 0-8 4 4 0 1 0 0 8",
};
export type Tab = Exclude<keyof typeof icons, "newMatch">;

/** Keep the stack for links, forms and details. Tab destinations share the same chrome. */
export function TabFrame({
  tab,
  id,
  name,
  emoji,
  summary,
  stats,
  action,
  children,
}: {
  tab: Tab;
  id: string;
  name?: string;
  emoji?: string;
  summary?: string;
  /** Under the summary while the header is full size: Inicio's boxes. */
  stats?: ReactNode;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  const styles = useStyles();
  const t = useTranslations();
  const insets = useSafeAreaInsets();
  const { compact, set: setCompact } = useCollapse();
  // Stats goes on in blue under the header: the dark-mode rule waits until the page scrolls (its name means it has loaded).
  const joined = tab === "stats" && Boolean(name) && !compact;
  const [picking, setPicking] = useState(false);
  // A link can open another screen while the sheet is up: it closes with its tab.
  useFocusEffect(useCallback(() => () => setPicking(false), []));
  const chooseGroup = () => setPicking(true);
  const switchGroup = useSwitchGroup(tab);
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, joined && styles.joined, { paddingTop: insets.top + 10 }]}>
        <View style={styles.row}>
          {tab === "home" ? (
            <Pressable
              onPress={chooseGroup}
              accessibilityRole="button"
              accessibilityLabel={name}
              style={({ pressed }) => [
                styles.titleWrap,
                styles.row,
                pressed && styles.pressed,
              ]}
            >
              <Text style={compact ? styles.compactEmoji : styles.emoji}>{emoji}</Text>
              <Text numberOfLines={1} style={[styles.title, styles.name, compact && styles.compact]}>
                {name}
              </Text>
              <View style={[styles.switch, compact && styles.switchCompact]}>
                <Svg width={compact ? 16 : 20} height={compact ? 16 : 20} viewBox="0 0 24 24">
                  <Path d="m6 9 6 6 6-6" fill="none" stroke="white" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </View>
            </Pressable>
          ) : (
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[styles.title, styles.titleWrap, compact && styles.compact]}
            >
              {t(`nav.${tab}`)}
            </Text>
          )}
          {tab !== "home" && name && !compact && (
            <Pressable
              onPress={chooseGroup}
              accessibilityRole="button"
              style={({ pressed }) => [styles.pill, styles.row, pressed && styles.pressed]}
            >
              <Text style={styles.pillText} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.chevron}>▾</Text>
            </Pressable>
          )}
          {action && <HeaderAction label={action.label} onPress={action.onPress} />}
        </View>
        {summary && !compact && <Text style={styles.meta}>{summary}</Text>}
        {!compact && stats}
      </View>
      <ScreenScroll.Provider value={setCompact}>{children}</ScreenScroll.Provider>
      <TabBar tab={tab} id={id} atRoot />
      <GroupPicker visible={picking} activeId={id} onClose={() => setPicking(false)} onPick={switchGroup} />
    </View>
  );
}

/**
 * The app's tab bar. Tab screens draw it under their header; detail screens a
 * tab leads to (a match, a player, Campeones) keep it too, with that tab marked,
 * as on the web. Forms and the scorer go without it.
 */
export function TabBar({ tab, id, atRoot = false }: { tab: Tab | null; id: string; atRoot?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations();
  const insets = useSafeAreaInsets();
  const targets = {
    home: () => router.navigate("/"),
    players: () => router.navigate(`/groups/${id}/players`),
    newMatch: () => router.push(`/groups/${id}/matches/new`),
    stats: () => router.navigate(`/groups/${id}`),
    settings: () => router.navigate({ pathname: "/settings", params: { group: id } }),
  };
  return (
    <>
      <View accessibilityRole="tablist" style={[styles.nav, { paddingBottom: Math.max(10, insets.bottom) }]}>
        {(["home", "players", "newMatch", "stats", "settings"] as const).map((key) => {
          const add = key === "newMatch";
          const selected = key === tab;
          const label = add ? t("matches.newMatch") : t(`nav.${key}`);
          return (
            <Pressable
              key={key}
              accessibilityRole={add ? "button" : "tab"}
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              // On a detail screen the marked tab still leads back to its first screen.
              onPress={selected && atRoot ? undefined : targets[key]}
              style={({ pressed }) => [styles.tab, add && styles.addTab, selected && styles.selected, pressed && styles.pressed]}
            >
              <View style={add && styles.add}>
                <Svg width={add ? 30 : 23} height={add ? 30 : 23} viewBox="0 0 24 24">
                  <Path
                    d={icons[key]}
                    fill="none"
                    stroke={add ? "white" : selected ? colors.ink : colors.muted}
                    strokeWidth={add ? 3 : 2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </View>
              {!add && (
                <Text style={[styles.label, selected && styles.active]} maxFontSizeMultiplier={1.4}>
                  {label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** A detail screen with the tab bar under it. */
export function WithTabBar({ tab, id, children }: { tab: Tab | null; id: string | undefined; children: ReactNode }) {
  const styles = useStyles();
  if (!id) return children;
  return (
    <View style={styles.fill}>
      <TabBarBelow.Provider value>{children}</TabBarBelow.Provider>
      <TabBar tab={tab} id={id} />
    </View>
  );
}

/**
 * Makes another group the active one and stays on this tab, as the web does.
 * Inicio follows the remembered group by itself; the other tabs take it from
 * their route. The old group's screens under this one go, so back never returns to them.
 */
function useSwitchGroup(tab: Tab) {
  const userId = useAuth().state.session?.user.id;
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  return (groupId: string) => {
    if (userId) rememberGroup(userId, groupId);
    if (tab === "home") return;
    const state = navigation.getState();
    const current = state.routes[state.index];
    if (!current) return;
    // A link can have opened another screen first, so Inicio may not be in the stack yet.
    const home = state.routes.find((route) => route.name === "index") ?? { name: "index", key: `index-${current.key}` };
    const routes = [home, { ...current, params: tab === "settings" ? { group: groupId } : { id: groupId } }];
    navigation.reset({ ...state, index: 1, routes });
  };
}

/**
 * Whether the tab header is collapsed. It shrinks in place over 260 ms, as on
 * the web, unless the system asks for reduced motion.
 */
function useCollapse() {
  const [compact, setCompact] = useState(false);
  const current = useRef(false);
  const reduceMotion = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      reduceMotion.current = reduce;
    });
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => {
      reduceMotion.current = reduce;
    });
    return () => subscription.remove();
  }, []);
  const set = useCallback((next: boolean) => {
    if (next === current.current) return;
    current.current = next;
    if (!reduceMotion.current)
      LayoutAnimation.configureNext({
        duration: 260,
        update: { type: LayoutAnimation.Types.easeInEaseOut },
        delete: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity, duration: 180 },
      });
    setCompact(next);
  }, []);
  return { compact, set };
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    header: {
      paddingHorizontal: 16,
      paddingBottom: 14,
      backgroundColor: colors.court,
      borderBottomWidth: colors.headerRule,
      borderBottomColor: colors.line,
    },
    joined: { borderBottomColor: colors.court },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    titleWrap: { flex: 1, minWidth: 0 },
    title: { color: "white", fontFamily: theme.font.heading, fontSize: 36, letterSpacing: -1 },
    // Collapsed on scroll: the title stays on the left and shrinks, as on the web.
    compact: { fontSize: 22 },
    meta: { color: "#e6ecff", fontFamily: theme.font.mono, fontSize: 12, marginTop: 4 },
    pill: {
      maxWidth: "42%",
      backgroundColor: "#ffffff33",
      borderRadius: 24,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    name: { flexShrink: 1 },
    emoji: { fontSize: 30 },
    compactEmoji: { fontSize: 19 },
    chevron: { color: "white", fontSize: 16 },
    // Inicio's group switch, as in the designs: an outlined circle at the header's right edge.
    switch: {
      width: 44,
      height: 44,
      marginLeft: "auto",
      borderRadius: 22,
      borderWidth: 2.5,
      borderColor: "#ffffff99",
      alignItems: "center",
      justifyContent: "center",
    },
    switchCompact: { width: 32, height: 32, borderRadius: 16 },
    pillText: { flexShrink: 1, color: "white", fontFamily: theme.font.bold, fontSize: 15 },
    nav: {
      paddingHorizontal: 6,
      paddingTop: 8,
      flexDirection: "row",
      backgroundColor: colors.surface,
      borderTopColor: colors.line,
      borderTopWidth: 3,
    },
    tab: { flex: 1, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 4 },
    selected: { backgroundColor: colors.sun, borderRadius: 16 },
    label: { fontFamily: theme.font.bold, fontSize: 12, textAlign: "center", color: colors.muted },
    active: { color: colors.ink },
    // The new-match button sits at the bar's top, rising above it, as in the designs.
    addTab: { justifyContent: "flex-start" },
    add: {
      width: 64,
      height: 64,
      marginTop: -20,
      backgroundColor: colors.court,
      borderRadius: 19,
      transform: [{ rotate: "-4deg" }],
      boxShadow: colors.shadow,
      borderWidth: 3,
      borderColor: colors.line,
      alignItems: "center",
      justifyContent: "center",
    },
    pressed: { opacity: 0.65 },
  }),
);
