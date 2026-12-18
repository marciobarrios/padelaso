import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { inviteShareText } from "@padelaso/domain/invites";
import { Ball } from "../../../components/ball";
import { Cover } from "../../../components/cover";
import { Action, Body, Heading, TextLink } from "../../../components/ui";
import { supabase } from "../../../auth/client";
import { InviteActions, inviteUrl } from "../../../groups/invite-actions";
import { useMessage } from "../../../i18n/message";
import { themedStyles } from "../../../theme";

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
  const styles = useStyles();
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
  const skip = <TextLink label={t("notNow")} onPress={openGroup} />;

  if (load.kind === "failed") {
    return (
      <Cover>
        <Body>{native("invite.stepFailed")}</Body>
        <Action
          label={common("retry")}
          onPress={() => {
            setLoad({ kind: "loading" });
            setAttempt((value) => value + 1);
          }}
        />
        {skip}
      </Cover>
    );
  }

  if (load.kind !== "ready") {
    return (
      <Cover>
        <Body>{native("invite.loading")}</Body>
      </Cover>
    );
  }

  const { group } = load;
  const url = inviteUrl(group.inviteCode);
  const text = m(inviteShareText(group));

  return (
    <Cover>
      <View style={styles.tile}>
        <Ball size={76} mono={styles.ink.color} />
      </View>
      <View style={styles.copy}>
        <Heading>{t("title")}</Heading>
        <Body muted>{t("intro")}</Body>
      </View>
      <InviteActions
        whatsAppLabel={t("whatsapp")}
        shareTitle={t("shareTitle", { name: group.name })}
        link={() => Promise.resolve({ url, text })}
      />
      {skip}
    </Cover>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    tile: {
      alignSelf: "center",
      marginBottom: 12,
      padding: 16,
      borderRadius: 26,
      borderWidth: 3,
      borderColor: colors.ink,
      backgroundColor: colors.sun,
      boxShadow: colors.shadow,
      transform: [{ rotate: "-6deg" }],
    },
    ink: { color: colors.ink },
    copy: { gap: 8 },
  }),
);
