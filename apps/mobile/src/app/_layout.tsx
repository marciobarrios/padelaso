import { Stack } from "expo-router";
import { useEffect } from "react";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Ball } from "../components/ball";
import { Platform, useWindowDimensions, View } from "react-native";
import { Body, useStyles } from "../components/ui";
import { theme, useColors } from "../theme";
import { useTranslations } from "use-intl";
import { AppearanceProvider } from "../appearance";
import { AuthProvider, useAuth } from "../auth/provider";
import { settings } from "../config/settings";
import { stopExploringForOthers } from "../groups/sample-group";
import { LocaleProvider } from "../i18n/provider";
import { useStoredScoreQueues } from "../live/scorer";
import { PhoneNotifications } from "../notifications/phone-notifications";
import { WriteFailureNotice } from "../writes/write-failure-notice";

export { RootRouteError as ErrorBoundary } from "../components/route-error";

export default function RootLayout() {
  useEffect(() => {
    if (__DEV__ && Platform.OS === "ios") {
      // On iOS 27 the floating dev-menu window can cover the app and OAuth
      // sheets while collapsed. Keep the menu available via Cmd+D or shake.
      void import("expo-dev-client").then(({ setToolsButtonVisible }) => {
        setToolsButtonVisible(false);
      });
    }
  }, []);

  return (
    <AppearanceProvider>
      <AuthProvider>
        <LocaleProvider>
          <Navigation />
        </LocaleProvider>
      </AuthProvider>
    </AppearanceProvider>
  );
}

function Navigation() {
  const styles = useStyles();
  const colors = useColors();
  const { fontScale, width } = useWindowDimensions();
  const { state } = useAuth();
  const userId = state.session?.user.id;
  useStoredScoreQueues(userId, state.status);
  // A session that couldn't be checked, as offline, isn't signing out.
  const settled = state.status === "ready" || state.status === "signedOut";
  useEffect(() => {
    if (settled) stopExploringForOthers(userId);
  }, [settled, userId]);
  const t = useTranslations("native");
  const common = useTranslations("common");
  const groups = useTranslations("groups");
  const nav = useTranslations("nav");
  const who = useTranslations("join.who");
  const upcoming = useTranslations("matches.upcoming");
  const [loaded, error] = useFonts({
    BricolageBody: require("../../assets/fonts/BricolageBody.ttf"),
    BricolageSemibold: require("../../assets/fonts/BricolageSemibold.ttf"),
    BricolageBold: require("../../assets/fonts/BricolageBold.ttf"),
    BricolageDisplay: require("../../assets/fonts/BricolageDisplay.ttf"),
    JetBrainsMono: require("../../assets/fonts/JetBrainsMono.ttf"),
  });
  if ((!loaded && !error) || state.status === "loading") {
    return (
      <SafeAreaProvider>
        <View
          style={[
            styles.fill,
            {
              justifyContent: "center",
              alignItems: "center",
              gap: theme.space.md,
            },
          ]}
          accessibilityRole="progressbar"
          accessibilityLabel={t("app.loading")}
        >
          <Ball />
          <Body>{t("app.loading")}</Body>
        </View>
      </SafeAreaProvider>
    );
  }
  const headerTitleStyle = {
    fontFamily: loaded ? theme.font.heading : undefined,
    // iOS keeps it as is. Android grows it to 38 dp at 2×, its largest text size; a phone set
    // above that would keep growing it and cut «Nuevo partido», so it stays at 38 dp there.
    fontSize: Platform.OS === "android" && fontScale > 2 ? 38 / fontScale : 30,
  };
  /**
   * A screen's title. Android would cut a long one, such as «Configuració del grup», at its largest text
   * sizes, so there it stays at about its default 30 dp. (Up to 1.5×, Android doesn't grow it.) A letter
   * is about 0.42 of the text size wide, and 88 dp go to the back button and the margins.
   */
  const titled = (title: string) => ({
    title,
    ...(Platform.OS === "android" &&
      fontScale > 1.5 &&
      title.length * 38 * 0.42 > width - 88 && {
        // Up to 2×, Android grows small text more than large: it draws 18 at 28 dp at 1.8× and at 30 dp at 2×.
        headerTitleStyle: { ...headerTitleStyle, fontSize: fontScale > 2 ? 30 / fontScale : 18 },
      }),
  });
  const open = state.status === "ready" || settings.status === "sample";
  // A font load failure uses the platform font so navigation remains usable.
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        key={`${userId ?? "signed-out"}:${state.revision}`}
        screenOptions={{
          headerStyle: { backgroundColor: colors.court },
          headerTintColor: "white",
          headerTitleAlign: "left",
          headerBackButtonDisplayMode: "minimal",
          headerShadowVisible: false,
          // In iOS release builds each screen sets the status bar and ignores <StatusBar>, so in light mode it
          // turned black over the blue header. The development client reads only <StatusBar> (MAR-829).
          statusBarStyle: "light",
          contentStyle: { backgroundColor: colors.background },
          headerTitleStyle,
          // Signed out, the app starts on the closed account screen and goes on to sign-in: make that step look like
          // the sign-in screen's background, not an empty screen with a header (MAR-636).
          ...(!open && {
            headerShown: false,
            animation: "none" as const,
            contentStyle: { backgroundColor: colors.court },
          }),
        }}
      >
        <Stack.Protected
          guard={open}
        >
          <Stack.Screen name="index" options={titled(common("appName"))} />
          <Stack.Screen name="matches/[id]" options={titled(t("titles.match"))} />
          {/* One screen per group: the Hall of Fame's dismissTo returns only to the same group. */}
          <Stack.Screen
            name="groups/[id]/index"
            dangerouslySingular={(_name, params) => (typeof params.id === "string" ? params.id : undefined)}
            options={titled(t("titles.group"))}
          />
          <Stack.Screen name="groups/[id]/hall-of-fame" options={titled(t("titles.champions"))} />
          <Stack.Screen name="groups/[id]/elo" options={titled(t("titles.elo"))} />
          <Stack.Screen name="groups/[id]/invite" options={{ ...titled(groups("invite.title")), headerShown: false }} />
          <Stack.Screen name="groups/[id]/who-are-you" options={titled(who("title"))} />
          <Stack.Screen name="groups/[id]/settings" options={titled(groups("settings"))} />
          {/* One list per group: a deleted match's dismissTo returns only to its own group's list (MAR-452). */}
          <Stack.Screen
            name="groups/[id]/matches/index"
            dangerouslySingular={(_name, params) => (typeof params.id === "string" ? params.id : undefined)}
            options={titled(t("titles.matches"))}
          />
          <Stack.Screen name="groups/[id]/matches/new" options={titled(t("titles.newMatch"))} />
          <Stack.Screen name="groups/[id]/schedule" options={titled(upcoming("propose"))} />
          <Stack.Screen name="groups/[id]/matches/[matchId]/edit" options={titled(t("titles.editMatch"))} />
          <Stack.Screen name="groups/[id]/players/index" options={titled(t("titles.players"))} />
          <Stack.Screen name="groups/[id]/players/new" options={titled(t("titles.newPlayer"))} />
          {/* Back only from the screen's edge: iOS 26's swipe from anywhere takes a slide across the player card. */}
          <Stack.Screen
            name="groups/[id]/players/[playerId]/index"
            options={{ ...titled(t("titles.player")), fullScreenGestureEnabled: false }}
          />
          <Stack.Screen name="groups/[id]/players/[playerId]/edit" options={titled(t("titles.editPlayer"))} />
          <Stack.Screen name="groups/new" options={titled(t("titles.createGroup"))} />
          <Stack.Screen name="groups/join" options={titled(t("titles.joinGroup"))} />
          {/* No swipe back: the screen's own way out also clears the link. */}
          <Stack.Screen name="join/[code]" options={{ ...titled(t("titles.invite")), headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="partido/[code]/[matchId]" options={{ ...titled(t("titles.invite")), headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="scheduled/[matchId]" options={{ ...titled(t("titles.match")), headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="settings" options={titled(nav("settings"))} />
          <Stack.Screen name="live" options={titled(t("titles.scorer"))} />
        </Stack.Protected>
        <Stack.Protected guard={state.status !== "ready"}>
          <Stack.Screen
            name="sign-in"
            options={{ ...titled(t("titles.signIn")), headerShown: false }}
          />
        </Stack.Protected>
        <Stack.Screen name="auth/callback" options={{ ...titled(t("titles.authCallback")), headerShown: true }} />
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
      </Stack>
      <PhoneNotifications />
      <WriteFailureNotice />
    </SafeAreaProvider>
  );
}
