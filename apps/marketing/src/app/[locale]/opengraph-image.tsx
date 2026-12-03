import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { hasLocale } from "next-intl";
import { resolveLocale } from "@/i18n/metadata";
import { routing } from "@/i18n/routing";

const size = { width: 1200, height: 630 };

type Params = { locale: string };

/**
 * One share image per language, at `/es/opengraph-image/share` and
 * `/en/opengraph-image/share`. While collecting routes the build calls this
 * without params (only the ids matter then), so it falls back to Spanish.
 */
export async function generateImageMetadata({ params }: { params: Params | Promise<Params> }) {
  const { locale } = await params;
  const t = await getTranslations({
    locale: hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
    namespace: "site",
  });
  return [{ id: "share", alt: t("title"), size, contentType: "image/png" }];
}

export default async function OpenGraphImage({ params }: { params: Promise<Params> }) {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "site" });

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "72px 78px",
        background: "#f6efde",
        color: "#14291f",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 34, fontWeight: 800 }}>
          <span style={{ color: "#ff6b35", fontSize: 44 }}>●</span> Padelaso
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 78,
            lineHeight: 0.92,
            letterSpacing: -5,
            fontWeight: 900,
          }}
        >
          <span>{t("shareTitleLine1")}</span>
          <span>{t("shareTitleLine2")}</span>
        </div>
        <div style={{ fontSize: 26, color: "#3f5148" }}>{t("shareTagline")}</div>
      </div>
      <div style={{ width: 290, height: 290, borderRadius: 999, background: "#d7ff54", border: "4px solid #14291f", boxShadow: "20px 20px 0 #95e3c1", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 120 }}>🎾</div>
    </div>,
    size,
  );
}
