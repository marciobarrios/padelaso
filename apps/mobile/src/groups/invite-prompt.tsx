import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { getGroupMembership, type GroupSummary } from "@padelaso/data/queries";
import { inviteShareText } from "@padelaso/domain/invites";
import { secureStoreOptions, storageKey, supabase } from "../auth/client";
import { Card, useStyles as useUIStyles } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";
import { InviteActions, inviteUrl } from "./invite-actions";

// Hidden for good once dismissed, per group, on this phone (the web keeps it per browser).
const keyFor = (groupId: string) => `${storageKey}.invite-prompt-dismissed.${groupId}`;

/**
 * Inicio's «Invita a tu grupo» card, as on the web: shown while nobody else has
 * joined the group, until dismissed. Hidden until the keychain and the members
 * have been read, so it never flashes.
 */
export function InvitePrompt({ group, revision }: { group: GroupSummary; /** A new value reads the members again. */ revision: number }) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("groups.invite");
  const m = useMessage();
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    void SecureStore.getItemAsync(keyFor(group.id), secureStoreOptions)
      // An unreadable keychain shows the prompt: it can still be dismissed.
      .catch(() => null)
      .then(async (stored) => {
        if (stored === "1" || !active) return;
        const membership = await getGroupMembership(client, group.id);
        // Only alone in the group: once someone joins, it has done its job.
        if (active) setInviteCode(membership?.members.length === 1 ? membership.group.inviteCode : null);
      })
      // Without the members it stays hidden: Inicio shows the rest.
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [group.id, revision]);

  if (!inviteCode || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    void SecureStore.setItemAsync(keyFor(group.id), "1", secureStoreOptions).catch(() => {});
  };

  return (
    <Card>
      <View style={styles.top}>
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>
            {t("title")}
          </Text>
          <Text style={[ui.body, ui.muted, styles.prompt]}>{t("prompt")}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("dismiss")}
          onPress={dismiss}
          style={({ pressed }) => [styles.close, pressed && ui.pressed]}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M18 6 6 18M6 6l12 12" stroke={colors.text} strokeWidth={2.5} strokeLinecap="round" />
          </Svg>
        </Pressable>
      </View>
      <InviteActions
        whatsAppLabel={t("whatsapp")}
        shareTitle={t("shareTitle", { name: group.name })}
        link={() => Promise.resolve({ url: inviteUrl(inviteCode), text: m(inviteShareText(group)) })}
      />
    </Card>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    top: { flexDirection: "row", alignItems: "flex-start", gap: theme.space.sm },
    copy: { flex: 1, gap: theme.space.xs },
    title: { color: colors.text, fontFamily: theme.font.heading, fontSize: 22, lineHeight: 28 },
    prompt: { fontSize: 14, lineHeight: 20 },
    close: { width: 44, height: 44, marginTop: -8, marginRight: -8, alignItems: "center", justifyContent: "center" },
  }),
);
