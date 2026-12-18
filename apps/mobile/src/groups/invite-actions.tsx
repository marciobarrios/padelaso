import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Share } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useTranslations } from "use-intl";
import { invitePath, whatsAppShareUrl } from "@padelaso/domain/invites";
import { Action, ErrorText } from "../components/ui";
import { appSchemes } from "../config/public-settings";
import { settings, webOrigin } from "../config/settings";
import { InviteQrSheet } from "./invite-qr-sheet";
import { useMounted } from "./use-mounted";

/**
 * The invite link people tap: the web app's `/join/CODE` (with a personal
 * invite's `?p=TOKEN`), which opens this app when it's installed. Development
 * and test builds have no web app, so they share their own scheme's link.
 */
export function inviteUrl(code: string, playerToken?: string | null): string {
  if (webOrigin) return `${webOrigin}${invitePath(code, playerToken)}`;
  const scheme = appSchemes[settings.status === "invalid" ? "development" : settings.environment];
  return `${scheme}:/${invitePath(code, playerToken)}`;
}

/** The link to send and the message that goes with it. */
export interface InviteLink {
  url: string;
  text: string;
}

/**
 * Send an invite link by WhatsApp, copy it, show it as a QR code, or share it
 * from the system sheet. `link` may have to ask the server first (a personal invite's token),
 * so it runs on tap; `failed` is what to say when it can't.
 */
export function InviteActions({
  whatsAppLabel,
  group,
  link,
  qrHint,
  failed,
  outline = false,
}: {
  whatsAppLabel: string;
  group: { name: string; emoji: string };
  link: () => Promise<InviteLink>;
  /** What to say under the QR code, when it isn't for the whole group. */
  qrHint?: string;
  failed?: string;
  /** The WhatsApp button as a secondary action too, as on a player's card. */
  outline?: boolean;
}) {
  const t = useTranslations("groups.invite");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useMounted();

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  async function withLink(send: (link: InviteLink) => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    let resolved: InviteLink;
    try {
      resolved = await link();
    } catch {
      if (mounted.current) {
        setError(true);
        setBusy(false);
      }
      return;
    }
    // Left the screen while the link was made: don't open WhatsApp or the sheet on the next one.
    if (!mounted.current) return;
    setBusy(false);
    await send(resolved).catch(() => {});
  }

  const openWhatsApp = ({ url, text }: InviteLink) => Linking.openURL(whatsAppShareUrl(text, url));

  async function copyLink({ url }: InviteLink) {
    await Clipboard.setStringAsync(url);
    if (!mounted.current) return;
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(t("linkCopied"));
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  async function showQr({ url }: InviteLink) {
    setQrUrl(url);
    setQrOpen(true);
  }

  const shareTitle = t("shareTitle", { name: group.name });
  // iOS shares the link as its own item; Android shares one message.
  const share = ({ url, text }: InviteLink) =>
    Share.share(
      Platform.OS === "ios"
        ? { title: shareTitle, message: text, url }
        : { title: shareTitle, message: `${text} ${url}` },
    );

  return (
    <>
      <Action label={whatsAppLabel} outline={outline} disabled={busy} onPress={() => void withLink(openWhatsApp)} />
      <Action
        label={copied ? t("linkCopied") : t("copyLink")}
        outline
        disabled={busy}
        onPress={() => void withLink(copyLink)}
      />
      <Action label={t("showQr")} outline disabled={busy} onPress={() => void withLink(showQr)} />
      <Action label={t("moreOptions")} outline disabled={busy} onPress={() => void withLink(share)} />
      {error && failed && <ErrorText>{failed}</ErrorText>}
      <InviteQrSheet
        visible={qrOpen}
        group={group}
        url={qrUrl}
        hint={qrHint ?? t("qrHint")}
        onClose={() => setQrOpen(false)}
      />
    </>
  );
}
