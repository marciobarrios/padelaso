import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import type { File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { useLocale, useTranslations } from "use-intl";
import type { Locale } from "@padelaso/i18n";
import { matchCardVersion, recordCardShare } from "@padelaso/data/cards";
import { createMatchInviteLinks, getGroupMembership, type GroupMembership, type PlayerSummary } from "@padelaso/data/queries";
import { matchInviteMessage, matchInviteShareText, whatsAppShareUrl } from "@padelaso/domain/invites";
import type { Match } from "@padelaso/domain/types";
import { secureStoreOptions, storageKey, supabase } from "../auth/client";
import { downloadCard, platform, remove } from "../cards/share-card";
import { Icon } from "../components/icon";
import { Action, Body, Card, ErrorText, useStyles as useUIStyles, WholeWords } from "../components/ui";
import { serverOrigin } from "../config/settings";
import { inviteUrl } from "../groups/invite-actions";
import { useMounted } from "../groups/use-mounted";
import { useMessage } from "../i18n/message";
import { theme, themedStyles, useColors } from "../theme";

// The players this phone stopped asking about, per group (the web keeps them per browser).
const keyFor = (groupId: string) => `${storageKey}.match-invite-dismissed.${groupId}`;

/**
 * «Manda el resultado a tu grupo» (MAR-548), as on the web: the match's image
 * with a join link for each of its players without an account. Dismissing it
 * stops asking about those players; a match with someone new asks again.
 */
export function MatchInvitePrompt({ match, players }: { match: Match; players: ReadonlyMap<string, PlayerSummary> }) {
  const { groupId } = match;
  const pending = [...match.team1, ...match.team2].flatMap((id) => players.get(id) ?? []).filter((player) => !player.userId);
  const invites = pending.length > 0;
  // Null until the keychain and the group have been read, so it never flashes.
  const [loaded, setLoaded] = useState<{ dismissed: string[]; group: GroupMembership["group"] } | null>(null);

  useEffect(() => {
    if (!supabase || !invites) return;
    let active = true;
    Promise.all([
      // An unreadable keychain shows the prompt: it can still be dismissed.
      SecureStore.getItemAsync(keyFor(groupId), secureStoreOptions).catch(() => null),
      getGroupMembership(supabase, groupId),
    ]).then(
      ([stored, membership]) => {
        if (active && membership) setLoaded({ dismissed: stored ? stored.split(",") : [], group: membership.group });
      },
      // Without the group there's no link to send: the match shows the rest.
      () => {},
    );
    return () => {
      active = false;
    };
  }, [groupId, invites]);

  if (!loaded || pending.every(({ id }) => loaded.dismissed.includes(id))) return null;

  const dismiss = () => {
    const dismissed = [...new Set([...loaded.dismissed, ...pending.map(({ id }) => id)])];
    setLoaded({ ...loaded, dismissed });
    void SecureStore.setItemAsync(keyFor(groupId), dismissed.join(","), secureStoreOptions).catch(() => {});
  };

  // A corrected match needs a new image.
  return <PromptCard key={matchCardVersion(match)} group={loaded.group} matchId={match.id} pending={pending} onDismiss={dismiss} />;
}

function PromptCard({
  group,
  matchId,
  pending,
  onDismiss,
}: {
  group: GroupMembership["group"];
  matchId: string;
  pending: PlayerSummary[];
  onDismiss: () => void;
}) {
  const styles = useStyles();
  const ui = useUIStyles();
  const colors = useColors();
  const t = useTranslations("matches.invite");
  const tShare = useTranslations("cards.share");
  const tInvite = useTranslations("groups.invite");
  const m = useMessage();
  const locale = useLocale() as Locale;
  const mounted = useMounted();
  // A build with no web app has nothing to draw the card: it sends the message alone.
  const [image, setImage] = useState<File | "loading" | null>(serverOrigin ? "loading" : null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!serverOrigin) return;
    let file: File | null = null;
    let active = true;
    downloadCard({ card: "match", groupId: group.id, params: { match: matchId } }, "square", locale).then(
      (downloaded) => {
        // A download that lands after the match closed goes straight away.
        if (!active) return remove(downloaded);
        file = downloaded;
        setImage(downloaded);
      },
      () => {
        if (active) setImage(null);
      },
    );
    return () => {
      active = false;
      if (file) remove(file);
    };
  }, [group.id, matchId, locale, attempt]);

  // The share sheets take a file or text, not both (see ShareCardButton): the message
  // goes to the clipboard, to paste as the image's caption.
  const send = async () => {
    if (!supabase || busy || image === "loading") return;
    setBusy(true);
    setFailed(false);
    try {
      const links = await createMatchInviteLinks(supabase, group.inviteCode, pending, inviteUrl);
      if (!mounted.current) return;
      const text = matchInviteMessage(m(matchInviteShareText(group)), links);
      if (image) {
        await Clipboard.setStringAsync(text);
        await Sharing.shareAsync(image.uri, { mimeType: "image/png", UTI: "public.png", dialogTitle: t("title") });
        void recordCardShare(supabase, { groupId: group.id, card: "match", format: "square", action: "share", platform });
      } else {
        await Linking.openURL(whatsAppShareUrl(text));
      }
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <Card>
      <View style={styles.top}>
        <View style={styles.copy}>
          <WholeWords accessibilityRole="header" label={t("title")} style={styles.title} />
          <Text style={[ui.body, ui.muted, styles.prompt]}>{t("prompt", { count: pending.length, player: pending[0].name })}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tInvite("dismiss")}
          onPress={onDismiss}
          style={({ pressed }) => [styles.close, pressed && ui.pressed]}
        >
          <Icon name="x" color={colors.text} size={22} strokeWidth={2.5} />
        </Pressable>
      </View>
      {serverOrigin && (
        <View style={[styles.preview, !image && styles.previewFailed]}>
          {!image ? (
            // The message can still be sent on its own.
            <View style={styles.imageFailed}>
              <WholeWords
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                label={tShare("loadFailed")}
                style={[ui.body, ui.error]}
              />
              <Action
                outline
                label={tShare("retry")}
                onPress={() => {
                  setImage("loading");
                  setAttempt((value) => value + 1);
                }}
              />
            </View>
          ) : image === "loading" ? (
            <ActivityIndicator color={colors.accent} accessibilityLabel={tShare("loading")} />
          ) : (
            <Image source={{ uri: image.uri }} style={styles.image} resizeMode="contain" accessibilityLabel={tShare("previewAlt")} />
          )}
        </View>
      )}
      <Action label={t("send")} disabled={busy || image === "loading"} onPress={() => void send()} />
      {image && <Body muted>{t("pasteHint")}</Body>}
      {failed && <ErrorText>{t("failed")}</ErrorText>}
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
    preview: {
      alignSelf: "center",
      width: 256,
      height: 256,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      borderRadius: theme.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    // The error grows with the text size.
    previewFailed: { height: "auto", minHeight: 256 },
    imageFailed: { gap: theme.space.sm, padding: theme.space.md },
    image: { width: "100%", height: "100%" },
  }),
);
