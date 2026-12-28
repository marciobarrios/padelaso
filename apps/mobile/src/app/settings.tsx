import { useState, type ReactNode } from "react";
import { AppearancePicker } from "../components/appearance-picker";
import { Ball } from "../components/ball";
import { TabFrame } from "../components/tab-frame";
import { useLocalSearchParams } from "expo-router";
import { Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { watchSpike } from "../../modules/watch-spike";
import { Action, Body, Card, Screen, Section, WholeBody } from "../components/ui";
import { serverOrigin, settings } from "../config/settings";
import { useTranslations } from "use-intl";
import { isSampleGroup } from "@padelaso/domain/groups";
import { useAuth } from "../auth/provider";
import { AccountActions } from "../auth/account-actions";
import { DeleteAccount } from "../auth/delete-account";
import { languageChoices } from "../i18n/catalogs";
import { useGroupRoster } from "../competition/use-group-season";
import { LanguagePicker } from "../i18n/language-picker";
import { NotificationSettings } from "../notifications/notification-settings";
import { theme, themedStyles } from "../theme";

export { RouteError as ErrorBoundary } from "../components/route-error";

export default function SettingsScreen() {
  const { state, controller } = useAuth();
  const [watchError, setWatchError] = useState(false);
  const t = useTranslations("native");
  const common = useTranslations("common");
  const styles = useStyles();
  const { group } = useLocalSearchParams<{group?: string}>();
  const { fontScale } = useWindowDimensions();
  const email = state.session?.user.email ?? t("settings.accountFallback");
  const content = (
    <Screen>
      <AppearancePicker />
      {state.session && languageChoices.length > 1 && <LanguagePicker />}
      {state.session && group && !isSampleGroup(group) && <NotificationSettings key={group} groupId={group} />}
      {state.session && (
        <Section title={t("settings.account")}>
          {/* At the large text sizes, a long email wraps after its «@» or a dot. */}
          <WholeBody label={email}>{fontScale > 1 ? email.replace(/[@.]/g, "$&\u200b") : email}</WholeBody>
          <WholeBody
            muted
            label={t("settings.providers", {
              providers:
                state.session.user.identities
                  ?.map((identity) => identity.provider)
                  .join(", ") ?? "",
            })}
          />
          <WholeBody muted label={t("auth.recovery")} />
          <AccountActions link />
        </Section>
      )}
      {state.session && (
        <Action
          outline
          icon="logOut"
          label={t("settings.signOut")}
          disabled={state.busy}
          onPress={() => {
            void controller?.signOut();
          }}
        />
      )}
      {state.session && serverOrigin && <DeleteAccount serverOrigin={serverOrigin} />}
      {Platform.OS === "ios" && settings.status === "sample" && (
        <Card>
          <Body>{t("settings.watchTitle")}</Body>
          <Body muted>{t("settings.watchHint")}</Body>
          <Action
            label={t("settings.watchAction")}
            onPress={async () => {
              setWatchError(false);
              try {
                if (!watchSpike) throw new Error("Native module unavailable");
                await watchSpike.openSetup();
              } catch {
                setWatchError(true);
              }
            }}
          />
          {watchError && (
            <Body>{t("settings.watchFailed")}</Body>
          )}
        </Card>
      )}
      <View style={styles.footer}>
        <Ball size={28} />
        <Text style={styles.wordmark}>{common("appName")}</Text>
      </View>
    </Screen>
  );
  return group && state.session ? <SettingsFrame group={group}>{content}</SettingsFrame> : content;
}

/** Ajustes keeps the other tabs' group pill, to switch groups from here too. */
function SettingsFrame({ group, children }: { group: string; children: ReactNode }) {
  const { state } = useGroupRoster(group);
  return (
    <TabFrame tab="settings" id={group} name={state.status === "ready" ? state.data.group.name : undefined}>
      {children}
    </TabFrame>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    footer: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: theme.space.md },
    wordmark: { color: colors.text, fontFamily: theme.font.heading, fontSize: 20 },
  }),
);
