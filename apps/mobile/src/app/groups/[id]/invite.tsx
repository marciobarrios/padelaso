import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Share, StyleSheet, Text } from "react-native";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { invitePath, inviteShareText, whatsAppShareUrl } from "@padelaso/domain/invites";
import { Action, Body, Heading, Screen } from "../../../components/ui";
import { supabase } from "../../../auth/client";
import { appSchemes } from "../../../config/public-settings";
import { settings, webOrigin } from "../../../config/settings";
import { useMessage } from "../../../i18n/message";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

interface InviteGroup {
  name: string;
  emoji: string;
  inviteCode: string;
}

type Load = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; group: InviteGroup };

/**
 * The invite link people tap: the web app's `/join/CODE`, which opens this app
 * when it's installed. Development and test builds have no web app, so they
 * share their own scheme's link.
 */
function inviteUrl(code: string): string {
  if (webOrigin) return `${webOrigin}${invitePath(code)}`;
  const scheme = appSchemes[settings.status === "invalid" ? "development" : settings.environment];
  return `${scheme}:/${invitePath(code)}`;
}

/**
 * The step right after creating a group, as on the web: send the invite link
 * by WhatsApp, copy it or share it, or skip to the group.
 */
export default function InviteStepScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTranslations("groups.invite");
  const common = useTranslations("common");
  const native = useTranslations("native");
  const m = useMessage();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!supabase || !id) return;
    const abort = new AbortController();
    // RLS returns the group only to its members.
    void supabase
      .from("groups")
      .select("name,emoji,invite_code")
      .eq("id", id)
      .abortSignal(abort.signal)
      .maybeSingle()
      .then(({ data, error }) => {
        if (abort.signal.aborted) return;
        if (error) setLoad({ kind: "failed" });
        // Not a group of theirs: the group screen says so.
        else if (!data) router.replace(`/groups/${id}`);
        else setLoad({ kind: "ready", group: { name: data.name, emoji: data.emoji, inviteCode: data.invite_code } });
      });
    return () => abort.abort();
  }, [id, attempt]);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const openGroup = () => router.replace(`/groups/${id}`);
  const skip = <Action label={t("notNow")} outline onPress={openGroup} />;

  if (load.kind === "failed") {
    return (
      <Screen>
        <Body>{native("invite.stepFailed")}</Body>
        <Action
          label={common("retry")}
          onPress={() => {
            setLoad({ kind: "loading" });
            setAttempt((value) => value + 1);
          }}
        />
        {skip}
      </Screen>
    );
  }

  if (load.kind !== "ready") {
    return (
      <Screen>
        <Body>{native("invite.loading")}</Body>
      </Screen>
    );
  }

  const { group } = load;
  const url = inviteUrl(group.inviteCode);
  const text = m(inviteShareText(group));

  async function copyLink() {
    await Clipboard.setStringAsync(url);
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(t("linkCopied"));
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  // iOS shares the link as its own item; Android shares one message.
  const shareContent =
    Platform.OS === "ios"
      ? { title: t("shareTitle", { name: group.name }), message: text, url }
      : { title: t("shareTitle", { name: group.name }), message: `${text} ${url}` };

  return (
    <Screen>
      <Text style={styles.emoji} accessible={false}>
        {group.emoji}
      </Text>
      <Heading>{group.name}</Heading>
      <Body muted>{t("intro")}</Body>
      <Action
        label={t("whatsapp")}
        onPress={() => void Linking.openURL(whatsAppShareUrl(text, url)).catch(() => {})}
      />
      <Action label={copied ? t("linkCopied") : t("copyLink")} outline onPress={() => void copyLink()} />
      <Action label={t("moreOptions")} outline onPress={() => void Share.share(shareContent).catch(() => {})} />
      {skip}
    </Screen>
  );
}

const styles = StyleSheet.create({
  emoji: { fontSize: 64, lineHeight: 76 },
});
