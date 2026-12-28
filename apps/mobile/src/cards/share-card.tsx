import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useLocale, useTranslations } from "use-intl";
import { recordCardShare, SHARE_FORMATS, type CardShareEvent, type ShareFormat } from "@padelaso/data/cards";
import type { Locale } from "@padelaso/i18n";
import { isSampleGroup } from "@padelaso/domain/groups";
import { shareLinkPath, type ShareTarget } from "@padelaso/domain/share-links";
import { supabase } from "../auth/client";
import { Action, Body, ErrorText, Heading, useStacked } from "../components/ui";
import { serverOrigin, webOrigin } from "../config/settings";
import { theme, themedStyles, useColors } from "../theme";
import { cardImageSource } from "./card-image";

export interface ShareCardProps {
  /** The card's route name, as in `/api/cards/<card>`. */
  card: string;
  groupId: string;
  /** The card's own query parameters (the match, the season, …). */
  params?: Record<string, string>;
  /** What the link that goes with the image opens. */
  link: ShareTarget;
  /** The yellow button, as on a player's page. */
  primary?: boolean;
}

type Loaded = { status: "loading" } | { status: "failed" } | { status: "ready"; file: File };

// Release builds link to the production web app; debug builds to their own server.
const linkOrigin = webOrigin ?? serverOrigin;
export const platform: CardShareEvent["platform"] = Platform.OS === "ios" ? "ios" : "android";
let downloads = 0;

export function remove(file: File) {
  try {
    file.delete();
  } catch {
    // The cache folder is the system's to clear.
  }
}

/** The card's PNG as a file in the cache, fetched with the signed-in person's session. */
export async function downloadCard(props: Pick<ShareCardProps, "card" | "groupId" | "params">, format: ShareFormat, locale: Locale): Promise<File> {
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
 * image. The share sheets take a file or text, not both (React Native's
 * `Share` can, on iOS, but never answers when a picked app is cancelled), so
 * the link goes to the clipboard first, to paste as the caption. «Copiar
 * enlace» copies it on its own.
 */
export function ShareCardButton({ primary = false, ...props }: ShareCardProps) {
  const t = useTranslations("cards.share");
  const [open, setOpen] = useState(false);
  // A build with no web app has nothing to draw the card.
  if (!serverOrigin) return null;
  // Its link would ask whoever opens it to join a group nobody can join.
  if (isSampleGroup(props.groupId)) return null;
  return (
    <>
      <Action outline={!primary} short icon="image" label={t("button")} onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        {/* Mounted only while open; a different card starts afresh. */}
        {open && (
          <ShareSheet
            key={JSON.stringify([props.card, props.groupId, props.params ?? {}])}
            {...props}
            onClose={() => setOpen(false)}
          />
        )}
      </Modal>
    </>
  );
}

function ShareSheet({ onClose, ...props }: ShareCardProps & { onClose: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const t = useTranslations("cards.share");
  const locale = useLocale() as Locale;
  const stacked = useStacked();
  const [request] = useState(() => props);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [images, setImages] = useState<Partial<Record<ShareFormat, Loaded>>>({});
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const files = useRef<File[]>([]);
  const mounted = useRef(true);
  const image = images[format];
  const { card, groupId } = request;
  // The link follows the caller; only the image request is fixed for the sheet.
  const linkUrl = linkOrigin ? `${linkOrigin}${shareLinkPath(props.link)}` : null;

  useEffect(() => {
    if (images[format]) return;
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the size as loading as its download starts
    setImages((loaded) => ({ ...loaded, [format]: { status: "loading" } }));
    downloadCard(request, format, locale).then(
      (file) => {
        // Downloads that land after the sheet closed go straight away.
        if (!mounted.current) return remove(file);
        files.current.push(file);
        if (current) setImages((loaded) => ({ ...loaded, [format]: { status: "ready", file } }));
      },
      () => {
        if (current) setImages((loaded) => ({ ...loaded, [format]: { status: "failed" } }));
      },
    );
    return () => {
      current = false;
      // A size left before its image arrived loads again when it's picked again.
      setImages((loaded) => (loaded[format]?.status === "loading" ? { ...loaded, [format]: undefined } : loaded));
    };
    // `images` is read only to skip sizes already downloaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, attempt, request, locale]);

  // The PNGs are only for this sheet.
  useEffect(() => {
    mounted.current = true;
    const downloaded = files.current;
    return () => {
      mounted.current = false;
      downloaded.splice(0).forEach(remove);
    };
  }, []);

  const record = (action: CardShareEvent["action"]) => {
    if (supabase) void recordCardShare(supabase, { groupId, card, format, action, platform });
  };

  const share = async (file: File) => {
    setStatus(null);
    setSharing(true);
    try {
      if (linkUrl) {
        await Clipboard.setStringAsync(t("text", { url: linkUrl }));
        setStatus(t("linkCopiedForCaption"));
      }
      // Resolves when the share sheet closes; it doesn't say whether the person sent it.
      await Sharing.shareAsync(file.uri, { mimeType: "image/png", UTI: "public.png", dialogTitle: t("title") });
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

  // Its message and «Reintentar» don't fit the card's shape at the largest text sizes.
  const shapeless = stacked && image?.status === "failed";

  const content = (
    <>
      <View style={[styles.header, stacked && styles.stackedHeader]}>
        <View style={styles.title}>
          <Heading>{t("title")}</Heading>
        </View>
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12} style={[styles.close, stacked && styles.stackedClose]}>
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
            {/* Up to here «Estado 9:16» fits its half of the row. */}
            <Text maxFontSizeMultiplier={2} style={[styles.formatText, format === option && styles.formatTextChosen]}>
              {t(`formats.${option}`)}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.previewArea, stacked && (shapeless ? styles.shapeless : styles.previewAreaStacked)]}>
        <View style={[styles.preview, !shapeless && (format === "story" ? styles.previewStory : styles.previewSquare)]}>
          {ready ? (
            <Image
              source={{ uri: ready.file.uri }}
              style={styles.image}
              resizeMode="contain"
              accessibilityLabel={t("previewAlt")}
            />
          ) : image?.status === "failed" ? (
            <View style={[styles.centered, shapeless && styles.shapeless]}>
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
              <ActivityIndicator color={colors.accent} />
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
    </>
  );

  return (
    <SafeAreaView style={styles.sheet} edges={["top", "left", "right", "bottom"]}>
      {/* At the largest text sizes it all takes more than the screen. */}
      {stacked ? <ScrollView contentContainerStyle={styles.scrolled}>{content}</ScrollView> : content}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((colors) => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.background, padding: theme.space.md, gap: theme.space.md },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.md },
  // «Cerrar» goes above the title, still on the right, as in `Sheet`.
  stackedHeader: { flexDirection: "column-reverse", alignItems: "stretch", gap: 0 },
  title: { flexShrink: 1 },
  stackedClose: { alignSelf: "flex-end" },
  close: { minHeight: 44, justifyContent: "center" },
  closeText: { color: colors.accent, fontFamily: theme.font.body, fontSize: 16 },
  formats: {
    flexDirection: "row",
    gap: theme.space.xs,
    padding: theme.space.xs,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  format: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  formatChosen: { backgroundColor: colors.text },
  formatText: { color: colors.muted, fontFamily: theme.font.bold, fontSize: 15 },
  formatTextChosen: { color: colors.background },
  previewArea: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" },
  scrolled: { gap: theme.space.md },
  previewAreaStacked: { flex: 0, height: 420 },
  shapeless: { flex: 0 },
  preview: {
    maxHeight: "100%",
    maxWidth: "100%",
    overflow: "hidden",
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  // The story fills the height, the square the width; each keeps its shape.
  previewStory: { height: "100%", aspectRatio: 9 / 16 },
  previewSquare: { width: "100%", aspectRatio: 1 },
  image: { width: "100%", height: "100%" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: theme.space.sm, padding: theme.space.md },
  actions: { gap: theme.space.sm },
  status: { minHeight: 18, textAlign: "center", color: colors.muted, fontFamily: theme.font.body, fontSize: 13 },
}));
