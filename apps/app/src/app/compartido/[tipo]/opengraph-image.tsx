import { ImageResponse } from "next/og";
import { CARD_FORMATS } from "@padelaso/data/cards";
import { SHARE_KIND_EMOJI, shareKindForSegment } from "@padelaso/domain/share-links";
import { CARD_COLORS, CARD_FONT, cardFonts } from "@/cards/theme";
import { getRequestLocale } from "@/i18n/request-locale";
import { getTranslator } from "@/i18n/translator";

// WhatsApp drops previews whose image is over ~300KB; a flat 1200×630 PNG
// stays far below that.
export const size = CARD_FORMATS.og;
export const contentType = "image/png";
export const alt = "Padelaso";

/**
 * The link preview of a shared card (MAR-481). Chat apps fetch it signed
 * out, so it shows only what kind of thing was shared: no group, names or
 * results, whatever the link's query says.
 */
export default async function Image({ params }: { params: Promise<{ tipo: string }> }) {
  const kind = shareKindForSegment((await params).tipo);
  if (!kind) return new Response(null, { status: 404 });
  const [t, { fonts }] = await Promise.all([getTranslator(await getRequestLocale()), cardFonts()]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: CARD_COLORS.background,
          color: CARD_COLORS.text,
          fontFamily: CARD_FONT,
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
              background: CARD_COLORS.surface,
              border: `4px solid ${CARD_COLORS.primary}`,
              fontSize: 140,
            }}
          >
            {SHARE_KIND_EMOJI[kind]}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 72, fontWeight: 700, lineHeight: 1.1 }}>{t(`cards.landing.${kind}.title`)}</div>
            <div style={{ fontSize: 36, color: CARD_COLORS.muted, lineHeight: 1.3 }}>{t("cards.landing.membersOnly")}</div>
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
            color: CARD_COLORS.muted,
          }}
        >
          <span>🎾</span>
          <span style={{ color: CARD_COLORS.text, fontWeight: 700 }}>Padelaso</span>
          <span>{t("join.image.tagline")}</span>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
