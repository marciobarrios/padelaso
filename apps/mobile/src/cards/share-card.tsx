import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useLocale, useTranslations } from "use-intl";
import { recordCardShare, SHARE_FORMATS, type CardShareEvent, type ShareFormat } from "@padelaso/data/cards";
import type { Locale } from "@padelaso/i18n";
import { shareLinkPath, type ShareTarget } from "@padelaso/domain/share-links";
import { supabase } from "../auth/client";
import { Action, Body, ErrorText, Heading } from "../components/ui";
import { serverOrigin, webOrigin } from "../config/settings";
import { theme } from "../theme";
import { cardImageSource } from "./card-image";

export interface ShareCardProps {
  /** The card's route name, as in `/api/cards/<card>`. */
  card: string;
  groupId: string;
  /** The card's own query parameters (the match, the season, …). */
  params?: Record<string, string>;
  /** What the link that goes with the image opens. */
  link: ShareTarget;
}

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; file: File };

// Release builds link to the production web app; debug builds to their own server.
const linkOrigin = webOrigin ?? serverOrigin;
const platform: CardShareEvent["platform"] = Platform.OS === "ios" ? "ios" : "android";
let downloads = 0;

/** The card's PNG as a file in the cache, fetched with the signed-in person's session. */
async function downloadCard(props: ShareCardProps, format: ShareFormat, locale: Locale): Promise<File> {
  const token = (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!serverOrigin || !token) throw new Error("No server or session");
  const source = cardImageSource(serverOrigin, token, locale, {
    card: props.card,
    groupId: props.groupId,
    format,
    params: props.params,
  });
  const folder = new Directory(Paths.cache, "cards");
  folder.create({ idempotent: true, intermediates: true });
  // A new name each time, so the preview never shows an older image cached under the same URI.
  const file = new File(folder, `padelaso-${props.card}-${format}-${Date.now()}-${(downloads += 1)}.png`);
  return File.downloadFileAsync(source.uri, file, { headers: source.headers, idempotent: true });
}

/**
 * «Compartir imagen» (MAR-481): a sheet with the card's preview, the 9:16 or
 * 1:1 choice, and «Compartir» to the system share sheet with the PNG as an
 * image. iOS sends the link back along with it; Android's share sheet takes a
 * file or text, not both, so the link goes to the clipboard first to paste as
 * the caption. «Copiar enlace» copies it on its own.
 */
export function ShareCardButton(props: ShareCardProps) {
  const t = useTranslations("cards.share");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [images, setImages] = useState<Partial<Record<ShareFormat, Loaded>>>({});
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const files = useRef<File[]>([]);
  const image = images[format];
  const { card, groupId } = props;
  const paramsKey = JSON.stringify(props.params ?? {});
  const linkUrl = linkOrigin ? `${linkOrigin}${shareLinkPath(props.link)}` : null;

  useEffect(() => {
    if (!open || images[format]) return;
    let current = true;
    setImages((loaded) => ({ ...loaded, [format]: { status: "loading" } }));
    downloadCard({ ...props, params: JSON.parse(paramsKey) as Record<string, string> }, format, locale).then(
      (file) => {
        files.current.push(file);
        if (current) setImages((loaded) => ({ ...loaded, [format]: { status: "ready", file } }));
      },
      () => {
        if (current) setImages((loaded) => ({ ...loaded, [format]: { status: "failed" } }));
      },
    );
    return () => {
      current = false;
    };
    // `images` is read only to skip formats already downloaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, format, card, groupId, paramsKey, locale, attempt]);

  const close = () => {
    setOpen(false);
    setImages({});
    setStatus(null);
    for (const file of files.current.splice(0)) {
      try {
        file.delete();
      } catch {
        // The cache folder is the system's to clear.
      }
    }
  };

  const record = (action: CardShareEvent["action"]) => {
    if (supabase) void recordCardShare(supabase, { groupId, card, format, action, platform });
  };

  const share = async (file: File) => {
    setStatus(null);
    setSharing(true);
    try {
      if (Platform.OS === "ios") {
        const result = await Share.share({
          url: file.uri,
          message: linkUrl ? t("text", { url: linkUrl }) : undefined,
        });
        // Closing the share sheet is not an error.
        if (result.action === Share.sharedAction) record("share");
        return;
      }
      if (linkUrl) {
        await Clipboard.setStringAsync(t("text", { url: linkUrl }));
        setStatus(t("linkCopiedForCaption"));
      }
      // Android doesn't say whether the person sent it or backed out.
      await Sharing.shareAsync(file.uri, { mimeType: "image/png", dialogTitle: t("title") });
      record("share");
    } catch {
      setStatus(t("shareFailed"));
    } finally {
      setSharing(false);
    }
  };

  const copyLink = async () => {
    if (!linkUrl) return;
    try {
      await Clipboard.setStringAsync(linkUrl);
      setStatus(t("linkCopied"));
      record("copy_link");
    } catch {
      setStatus(t("copyFailed", { url: linkUrl }));
    }
  };

  const ready = image?.status === "ready" ? image : null;

  return (
    <>
      <Action outline label={t("button")} onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.sheet} edges={["top", "left", "right", "bottom"]}>
          <View style={styles.header}>
            <Heading>{t("title")}</Heading>
            <Pressable accessibilityRole="button" onPress={close} hitSlop={12} style={styles.close}>
              <Text style={styles.closeText}>{t("close")}</Text>
            </Pressable>
          </View>
          <Body muted>{t("description")}</Body>

          <View accessibilityRole="radiogroup" accessibilityLabel={t("formatLabel")} style={styles.formats}>
            {SHARE_FORMATS.map((option) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: format === option }}
                onPress={() => {
                  setFormat(option);
                  setStatus(null);
                }}
                style={[styles.format, format === option && styles.formatChosen]}
              >
                <Text style={[styles.formatText, format === option && styles.formatTextChosen]}>
                  {t(`formats.${option}`)}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.previewArea}>
            <View style={[styles.preview, { aspectRatio: format === "story" ? 9 / 16 : 1 }]}>
              {ready ? (
                <Image
                  source={{ uri: ready.file.uri }}
                  style={styles.image}
                  resizeMode="contain"
                  accessibilityLabel={t("previewAlt")}
                />
              ) : image?.status === "failed" ? (
                <View style={styles.centered}>
                  <ErrorText>{t("loadFailed")}</ErrorText>
                  <Action
                    outline
                    label={t("retry")}
                    onPress={() => {
                      setImages((loaded) => ({ ...loaded, [format]: undefined }));
                      setAttempt((value) => value + 1);
                    }}
                  />
                </View>
              ) : (
                <View style={styles.centered} accessibilityLabel={t("loading")}>
                  <ActivityIndicator color={theme.color.accent} />
                </View>
              )}
            </View>
          </View>

          <View style={styles.actions}>
            <Action label={t("share")} disabled={!ready || sharing} onPress={() => ready && void share(ready.file)} />
            {linkUrl && <Action outline label={t("copyLink")} onPress={() => void copyLink()} />}
            <Text accessibilityLiveRegion="polite" style={styles.status}>
              {status ?? ""}
            </Text>
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: theme.color.background, padding: theme.space.md, gap: theme.space.md },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.md },
  close: { minHeight: 44, justifyContent: "center" },
  closeText: { color: theme.color.accent, fontFamily: theme.font.body, fontSize: 16 },
  formats: {
    flexDirection: "row",
    gap: theme.space.xs,
    padding: theme.space.xs,
    borderRadius: 999,
    backgroundColor: theme.color.surface,
  },
  format: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  formatChosen: { backgroundColor: theme.color.background },
  formatText: { color: theme.color.muted, fontFamily: theme.font.body, fontSize: 15 },
  formatTextChosen: { color: theme.color.text, fontWeight: "600" },
  previewArea: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" },
  preview: {
    maxHeight: "100%",
    maxWidth: "100%",
    height: "100%",
    overflow: "hidden",
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
  },
  image: { width: "100%", height: "100%" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.space.sm, padding: theme.space.md },
  actions: { gap: theme.space.sm },
  status: { minHeight: 18, textAlign: "center", color: theme.color.muted, fontFamily: theme.font.body, fontSize: 13 },
});
