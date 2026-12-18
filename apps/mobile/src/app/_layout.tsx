import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { useEffect } from "react";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Ball } from "../components/ball";
import { Platform, View } from "react-native";
import { Body, useStyles } from "../components/ui";
import { theme, useColors } from "../theme";
import { useTranslations } from "use-intl";
import { AppearanceProvider } from "../appearance";
import { AuthProvider, useAuth } from "../auth/provider";
import { reachedPendingLink } from "../auth/links";
import { settings } from "../config/settings";
import { LocaleProvider } from "../i18n/provider";
import { useStoredScoreQueues } from "../live/scorer";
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
  const { controller, state } = useAuth();
  useStoredScoreQueues(state.session?.user.id, state.status);
  const t = useTranslations("native");
  const common = useTranslations("common");
  const groups = useTranslations("groups");
  const nav = useTranslations("nav");
  // A group or match link is done once its screen shows, so the account screen stops opening it.
  const pathname = usePathname();
  const { temporada } = useGlobalSearchParams<{ temporada?: string }>();
  const reached = reachedPendingLink(state.pending, pathname, temporada, state.status === "ready") ? state.pending : null;
  useEffect(() => {
    if (reached) void controller?.dismissPending(reached);
  }, [reached, controller]);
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
  // A font load failure uses the platform font so navigation remains usable.
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        key={`${state.session?.user.id ?? "signed-out"}:${state.revision}`}
        screenOptions={{
          headerStyle: { backgroundColor: colors.court },
          headerTintColor: "white",
          headerTitleAlign: "left",
          headerBackButtonDisplayMode: "minimal",
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
          headerTitleStyle: {
            fontFamily: loaded ? theme.font.heading : undefined,
            fontSize: 30,
          },
        }}
      >
        <Stack.Protected
          guard={state.status === "ready" || settings.status === "sample"}
        >
          <Stack.Screen name="index" options={{ title: common("appName") }} />
          <Stack.Screen name="matches/[id]" options={{ title: t("titles.match") }} />
          {/* One screen per group: the Hall of Fame's dismissTo returns only to the same group. */}
          <Stack.Screen
            name="groups/[id]/index"
            dangerouslySingular={(_name, params) => (typeof params.id === "string" ? params.id : undefined)}
            options={{ title: t("titles.group") }}
          />
          <Stack.Screen name="groups/[id]/hall-of-fame" options={{ title: t("titles.champions") }} />
          <Stack.Screen name="groups/[id]/elo" options={{ title: t("titles.elo") }} />
          <Stack.Screen name="groups/[id]/invite" options={{ title: groups("invite.title"), headerShown: false }} />
          <Stack.Screen name="groups/[id]/settings" options={{ title: groups("settings") }} />
          {/* One list per group: a deleted match's dismissTo returns only to its own group's list (MAR-452). */}
          <Stack.Screen
            name="groups/[id]/matches/index"
            dangerouslySingular={(_name, params) => (typeof params.id === "string" ? params.id : undefined)}
            options={{ title: t("titles.matches") }}
          />
          <Stack.Screen name="groups/[id]/matches/new" options={{ title: t("titles.newMatch") }} />
          <Stack.Screen name="groups/[id]/matches/[matchId]/edit" options={{ title: t("titles.editMatch") }} />
          <Stack.Screen name="groups/[id]/players/index" options={{ title: t("titles.players") }} />
          <Stack.Screen name="groups/[id]/players/new" options={{ title: t("titles.newPlayer") }} />
          <Stack.Screen name="groups/[id]/players/[playerId]/index" options={{ title: t("titles.player") }} />
          <Stack.Screen name="groups/[id]/players/[playerId]/edit" options={{ title: t("titles.editPlayer") }} />
          <Stack.Screen name="groups/new" options={{ title: t("titles.createGroup") }} />
          <Stack.Screen name="groups/join" options={{ title: t("titles.joinGroup") }} />
          {/* No swipe back: the screen's own way out also clears the link. */}
          <Stack.Screen name="join/[code]" options={{ title: t("titles.invite"), headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="settings" options={{ title: nav("settings") }} />
          <Stack.Screen name="live" options={{ title: t("titles.scorer") }} />
        </Stack.Protected>
        <Stack.Protected guard={state.status !== "ready"}>
          <Stack.Screen
            name="sign-in"
            options={{ title: t("titles.signIn"), headerShown: false }}
          />
        </Stack.Protected>
        <Stack.Screen name="auth/callback" options={{ title: t("titles.authCallback") }} />
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
      </Stack>
      <WriteFailureNotice />
    </SafeAreaProvider>
  );
}
