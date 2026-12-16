import { readFile } from "node:fs/promises";
import { join } from "node:path";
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

  // A 400px crop of the app's felt ball (apps/mobile/assets/adaptive-icon-foreground.png).
  const ball = await readFile(join(process.cwd(), "assets/share-ball.png"), "base64");
  // Static cuts of the landing's Bricolage Grotesque: the image renderer reads
  // neither WOFF2 nor variable fonts.
  const [extraBold, medium] = await Promise.all([
    readFile(join(process.cwd(), "assets/bricolage-800.ttf")),
    readFile(join(process.cwd(), "assets/bricolage-500.ttf")),
  ]);
  const navy = "#14163a";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "72px 78px",
        background: "#2f57f5",
        color: "#fff",
        fontFamily: "Bricolage",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 38, fontWeight: 800 }}>
          <img src={`data:image/png;base64,${ball}`} width={56} height={56} alt="" />
          Padelaso
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10, fontSize: 92, lineHeight: 1, letterSpacing: -3.5, fontWeight: 800 }}>
          <span>{t("shareTitleLine1")}</span>
          <span
            style={{
              padding: "0 22px 8px",
              borderRadius: 999,
              background: "#ffe14d",
              color: navy,
              transform: "rotate(-3deg)",
              boxShadow: `6px 6px 0 ${navy}`,
            }}
          >
            {t("shareTitleLine2")}
          </span>
        </div>
        <div style={{ fontSize: 30, fontWeight: 500, color: "#e6ecff" }}>{t("shareTagline")}</div>
      </div>
      <img
        src={`data:image/png;base64,${ball}`}
        width={300}
        height={300}
        alt=""
        style={{ transform: "rotate(-12deg)" }}
      />
    </div>,
    {
      ...size,
      fonts: [
        { name: "Bricolage", data: extraBold, weight: 800, style: "normal" },
        { name: "Bricolage", data: medium, weight: 500, style: "normal" },
      ],
    },
  );
}
