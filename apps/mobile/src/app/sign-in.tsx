import { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect, useNavigation, type NativeStackNavigationProp } from "expo-router";
import { Ball } from "../components/ball";
import { Cover } from "../components/cover";
import { Action, Body, Heading } from "../components/ui";
import { AccountActions } from "../auth/account-actions";
import { useAuth } from "../auth/provider";
import { PasswordSignIn } from "../auth/password-sign-in";
import { passwordSignIn, settings } from "../config/settings";
import { useTranslations } from "use-intl";

export default function SignInScreen() {
  const { state, controller } = useAuth();
  const t = useTranslations("native");
  const common = useTranslations("common");
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  // Each link opened while signed out stacks another sign-in screen: keep only this one, so back never shows a copy.
  useFocusEffect(
    useCallback(() => {
      const stack = navigation.getState();
      const current = stack.routes[stack.index];
      if (current && stack.index > 0) navigation.reset({ ...stack, index: 0, routes: [current] });
    }, [navigation]),
  );
  return (
    <Cover>
      <Ball size={100} drop />
      <View style={styles.title}>
        <Heading>{common("appName")}</Heading>
        <Body muted>{common("tagline")}</Body>
      </View>
      {settings.status !== "configured" ? (
        <>
          <Body>
            {settings.status === "invalid"
              ? t("settings.backendInvalid")
              : t("auth.sampleOnly")}
          </Body>
          {settings.status === "sample" && (
            <Action
              label={t("auth.exploreSample")}
              onPress={() => router.replace("/")}
            />
          )}
        </>
      ) : state.status === "loading" ? (
        <Body>{t("auth.restoring")}</Body>
      ) : (
        <>
          {state.pending && (
            <Body>{t("auth.linkSaved")}</Body>
          )}
          {state.status === "error" ? (
            <>
              {state.message && <Body>{t(`auth.messages.${state.message}`)}</Body>}
              <Action
                label={t("auth.checkSession")}
                disabled={state.busy}
                onPress={() => {
                  void controller?.validate();
                }}
              />
              <Action
                label={t("auth.signOutDevice")}
                disabled={state.busy}
                onPress={() => {
                  void controller?.signOut();
                }}
              />
            </>
          ) : (
            <>
              <AccountActions />
              {passwordSignIn && <PasswordSignIn />}
            </>
          )}
        </>
      )}
    </Cover>
  );
}

const styles = StyleSheet.create({ title: { gap: 8 } });
