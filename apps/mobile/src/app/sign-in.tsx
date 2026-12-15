import { router } from "expo-router";
import { Action, Body, CoverHeading, Screen } from "../components/ui";
import { AccountActions } from "../auth/account-actions";
import { useAuth } from "../auth/provider";
import { PasswordSignIn } from "../auth/password-sign-in";
import { passwordSignIn, settings } from "../config/settings";
import { useTranslations } from "use-intl";

export default function SignInScreen() {
  const { state, controller } = useAuth();
  const t = useTranslations("native");
  return (
    <Screen>
      <CoverHeading title={t("auth.title")} dropBall />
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
    </Screen>
  );
}
