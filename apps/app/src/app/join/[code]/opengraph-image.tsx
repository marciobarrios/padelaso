import type { ReactElement } from "react";
import { ImageResponse } from "next/og";
import * as Sentry from "@sentry/nextjs";
import { memberCountLabel, normalizeInviteCode } from "@padelaso/domain/invites";
import { getRequestLocale } from "@/i18n/request-locale";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { fontCodePoints, keepTextCovered } from "@/cards/glyphs";
import { readCardFont } from "@/cards/theme";
import { readInvitePreview } from "./_lib/invite-preview";

// WhatsApp drops previews whose image is over ~300KB; a flat 1200×630 PNG
// stays far below that.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Invitación a un grupo de Padelaso";

// The app's dark theme (--background, --primary, --muted-foreground).
const BACKGROUND = "#11120e";
const SURFACE = "#1c1e17";
const PRIMARY = "#7ccf00";
const MUTED = "#a1a39a";

// The group name in Geist Bold, as in the app. If the file can't be read the
// preview still renders, in the default font, and Sentry hears about it.
const geistBold = await readCardFont("Geist-Bold.ttf").catch((error: unknown) => {
  Sentry.captureException(error, { tags: { operation: "invite-preview-font" } });
  return null;
});

// Text the font lacks would be sent to Google Fonts: see glyphs.ts. The default
// font can't be read from here, so without Geist only Latin-1 is kept.
const covered = geistBold
  ? fontCodePoints(new Uint8Array(geistBold).buffer)
  : new Set(Array.from({ length: 0x100 }, (_, point) => point).filter((p) => p >= 0x20 && (p < 0x7f || p > 0xa0) && p !== 0xad));

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const code = normalizeInviteCode((await params).code);
  // The language of the request that fetches the image, as for the page's
  // title. Chat apps usually send none, so most previews stay in Spanish.
  const [lookup, locale] = await Promise.all([
    code ? readInvitePreview(code) : null,
    getRequestLocale(),
  ]);
  const preview = typeof lookup === "string" ? null : lookup;
  const [t, write] = await Promise.all([getTranslator(locale), getMessageWriter(locale)]);

  return new ImageResponse(
    keepTextCovered(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: BACKGROUND,
          color: "#f5f5f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 64 }}>
          <div
            style={{
              width: 240,
              height: 240,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 56,
              background: SURFACE,
              border: `4px solid ${PRIMARY}`,
              fontSize: 140,
            }}
          >
            {preview?.emoji ?? "🎾"}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
            <div style={{ fontSize: 40, color: MUTED }}>
              {preview ? t("join.invited") : t("join.image.invalid")}
            </div>
            <div
              style={{
                fontSize: 80,
                fontFamily: "Geist",
                lineHeight: 1.1,
                lineClamp: 2,
                display: "block",
              }}
            >
              {preview?.name ?? t("join.image.requestNewLink")}
            </div>
            {preview && (
              <div style={{ fontSize: 40, color: PRIMARY }}>
                {write(memberCountLabel(preview.memberCount))}
              </div>
            )}
          </div>
        </div>
        <div
          style={{
            position: "absolute",
            left: 80,
            bottom: 56,
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 32,
            color: MUTED,
          }}
        >
          <span>🏸</span>
          <span style={{ color: "#f5f5f0", fontFamily: "Geist" }}>Padelaso</span>
          <span>{t("join.image.tagline")}</span>
        </div>
      </div>,
      covered,
    ) as ReactElement,
    {
      ...size,
      fonts: geistBold ? [{ name: "Geist", data: geistBold, weight: 700, style: "normal" }] : undefined,
    },
  );
}
