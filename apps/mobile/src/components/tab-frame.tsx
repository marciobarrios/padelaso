import { useCallback, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { router, Stack, useFocusEffect, useNavigation, type NativeStackNavigationProp } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useAuth } from "../auth/provider";
import { isSampleGroup } from "@padelaso/domain/groups";
import { rememberGroup } from "../groups/active-group";
import { GroupPicker } from "../groups/group-picker";
import { stopExploring } from "../groups/sample-group";
import { theme, themedStyles, useColors } from "../theme";
import { HeaderAction } from "./header-action";
import { Action, TabBarBelow, TabHeader, WholeWords } from "./ui";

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
  name: groupName,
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
  /** Under the summary: Inicio's boxes. */
  stats?: ReactNode;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  const styles = useStyles();
  const t = useTranslations();
  const insets = useSafeAreaInsets();
  // The sample isn't one of their groups: its name is translated, and the header doesn't offer to switch or add.
  const sample = isSampleGroup(id);
  const name = sample && groupName !== undefined ? t("groups.sample.name") : groupName;
  // The title and the group's name only have room side by side up to the default text size.
  const wrap = useWindowDimensions().fontScale > 1;
  // Stats goes on in blue under the header, so dark mode's rule moves below that part (its name means it has loaded).
  const joined = tab === "stats" && Boolean(name);
  const [picking, setPicking] = useState(false);
  // A link can open another screen while the sheet is up: it closes with its tab.
  useFocusEffect(useCallback(() => () => setPicking(false), []));
  const chooseGroup = () => setPicking(true);
  const switchGroup = useSwitchGroup(tab);
  // The header scrolls away with the screen: the tab bar already says where you are.
  const header = (
    <View style={[styles.header, joined && styles.joined]}>
      <View style={[styles.row, wrap && styles.wrap]}>
        {tab === "home" && sample ? (
          <View accessible accessibilityRole="header" accessibilityLabel={name} style={[styles.titleWrap, styles.row]}>
            <Text style={styles.emoji}>{emoji}</Text>
            <WholeWords label={name ?? ""} numberOfLines={wrap ? undefined : 1} style={[styles.title, styles.name]} />
          </View>
        ) : tab === "home" ? (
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
            <Text style={styles.emoji}>{emoji}</Text>
            <WholeWords label={name ?? ""} numberOfLines={wrap ? undefined : 1} style={[styles.title, styles.name]} />
            <View style={styles.switch}>
              <Svg width={20} height={20} viewBox="0 0 24 24">
                <Path d="m6 9 6 6 6-6" fill="none" stroke="white" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </View>
          </Pressable>
        ) : (
          <WholeWords
            accessibilityRole="header"
            label={t(`nav.${tab}`)}
            numberOfLines={wrap ? undefined : 1}
            style={[styles.title, name ? styles.tabTitle : styles.titleWrap, wrap && styles.ownLine]}
          />
        )}
        {((tab !== "home" && name) || (action && !sample)) && (
          <View style={[styles.row, styles.beside]}>
            {tab !== "home" && name && sample && (
              <View style={[styles.pill, styles.row]}>
                <WholeWords label={name} numberOfLines={wrap ? undefined : 1} style={styles.pillText} />
              </View>
            )}
            {tab !== "home" && name && !sample && (
              <Pressable
                onPress={chooseGroup}
                accessibilityRole="button"
                style={({ pressed }) => [styles.pill, styles.row, pressed && styles.pressed]}
              >
                <WholeWords label={name} numberOfLines={wrap ? undefined : 1} style={styles.pillText} />
                <Text style={styles.chevron}>▾</Text>
              </Pressable>
            )}
            {action && !sample && <HeaderAction label={action.label} onPress={action.onPress} />}
          </View>
        )}
      </View>
      {summary && <Text style={styles.meta}>{summary}</Text>}
      {stats}
    </View>
  );
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Keeps the screen from scrolling under the status bar. */}
      <View style={[styles.statusBar, { height: insets.top }]} />
      <TabHeader.Provider value={header}>{children}</TabHeader.Provider>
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
  const sample = isSampleGroup(id);
  const leave = () => {
    stopExploring();
    // On Inicio, it changes under them.
    if (tab !== "home" || !atRoot) router.dismissTo("/");
  };
  const targets = {
    // Goes back to the Inicio already loaded; navigate would open another one on top.
    home: () => router.dismissTo("/"),
    players: () => router.navigate(`/groups/${id}/players`),
    newMatch: () => router.push(`/groups/${id}/matches/new`),
    stats: () => router.navigate(`/groups/${id}`),
    settings: () => router.navigate({ pathname: "/settings", params: { group: id } }),
  };
  return (
    <>
      {sample && (
        <View style={styles.sample}>
          <Action short inRow icon="plus" maxScale={1.4} label={t("groups.sample.create")} onPress={() => router.push("/groups/new")} />
          <Action short inRow outline maxScale={1.4} label={t("groups.sample.leave")} onPress={leave} />
        </View>
      )}
      <View accessibilityRole="tablist" style={[styles.nav, sample && styles.navUnder, { paddingBottom: Math.max(10, insets.bottom) }]}>
        {(["home", "players", "newMatch", "stats", "settings"] as const).map((key) => {
          if (key === "newMatch" && sample) return null;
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
                <Text
                  style={[styles.label, selected && styles.active]}
                  maxFontSizeMultiplier={1.4}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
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

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.background },
    statusBar: { backgroundColor: colors.court },
    header: {
      paddingTop: 10,
      paddingHorizontal: 16,
      paddingBottom: 14,
      backgroundColor: colors.court,
      borderBottomWidth: colors.headerRule,
      borderBottomColor: colors.line,
    },
    joined: { borderBottomColor: colors.court },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    titleWrap: { flex: 1, minWidth: 0 },
    // Next to the group pill, the title keeps its width and the pill truncates first.
    tabTitle: { flexGrow: 1, flexShrink: 0, maxWidth: "70%" },
    // What doesn't fit beside the title goes under it.
    wrap: { flexWrap: "wrap" },
    ownLine: { maxWidth: "100%" },
    beside: { flexShrink: 1, minWidth: 0 },
    title: { color: "white", fontFamily: theme.font.heading, fontSize: 36, letterSpacing: -1 },
    meta: { color: "#e6ecff", fontFamily: theme.font.mono, fontSize: 12, marginTop: 4 },
    pill: {
      flexShrink: 1,
      minWidth: 0,
      backgroundColor: "#ffffff33",
      borderRadius: 24,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    name: { flexShrink: 1 },
    emoji: { fontSize: 30 },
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
    pillText: { flexShrink: 1, color: "white", fontFamily: theme.font.bold, fontSize: 15 },
    nav: {
      paddingHorizontal: 6,
      paddingTop: 8,
      flexDirection: "row",
      backgroundColor: colors.surface,
      borderTopColor: colors.line,
      borderTopWidth: 3,
    },
    // The sample's way out and on, always in view above the tabs.
    sample: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 6,
      backgroundColor: colors.surface,
      borderTopColor: colors.line,
      borderTopWidth: 3,
    },
    navUnder: { borderTopWidth: 0 },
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
