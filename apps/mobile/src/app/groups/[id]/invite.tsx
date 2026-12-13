import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { inviteShareText } from "@padelaso/domain/invites";
import { Action, Body, Heading, Screen } from "../../../components/ui";
import { supabase } from "../../../auth/client";
import { InviteActions, inviteUrl } from "../../../groups/invite-actions";
import { useMessage } from "../../../i18n/message";

export { RouteError as ErrorBoundary } from "../../../components/route-error";

interface InviteGroup {
  name: string;
  emoji: string;
  inviteCode: string;
}

type Load = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; group: InviteGroup };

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

  return (
    <Screen>
      <Text style={styles.emoji} accessible={false}>
        {group.emoji}
      </Text>
      <Heading>{group.name}</Heading>
      <Body muted>{t("intro")}</Body>
      <InviteActions
        whatsAppLabel={t("whatsapp")}
        shareTitle={t("shareTitle", { name: group.name })}
        link={() => Promise.resolve({ url, text })}
      />
      {skip}
    </Screen>
  );
}

const styles = StyleSheet.create({
  emoji: { fontSize: 64, lineHeight: 76 },
});
