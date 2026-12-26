import type { ReactElement } from "react";
import { CARD_FORMATS } from "@padelaso/data/cards";
import { CardFrame, CardPanel, display, oneLine } from "@/cards/components";
import { drawImage } from "@/cards/emoji";
import { keepTextCovered } from "@/cards/glyphs";
import { CARD_COLORS, cardFonts, cardLayout } from "@/cards/theme";
import { matchDay, matchTime } from "@/i18n/config";
import { getRequestLocale } from "@/i18n/request-locale";
import { getFormatter, getTranslator } from "@/i18n/translator";
import { readMatchInvite } from "./_lib/match-invite";

export const size = CARD_FORMATS.og;
export const contentType = "image/png";
export const alt = "Padelaso";

/**
 * The card a scheduled match's link shows in WhatsApp (MAR-798): when, where
 * and the spots left when it was sent, in the group's time zone. Chat apps
 * fetch it signed out, so a member's own request gets no card.
 */
export default async function Image({ params }: { params: Promise<{ code: string; matchId: string }> }) {
  const { code, matchId } = await params;
  const invite = await readMatchInvite(code, matchId);
  if (invite.kind !== "invite") return new Response(null, { status: 404 });

  const locale = await getRequestLocale();
  const [t, { fonts, covered }] = await Promise.all([getTranslator(locale), cardFonts()]);
  const format = getFormatter(locale);
  const { group, place, courtNumber, spotsLeft, state } = invite.match;
  const startsAt = new Date(invite.match.startsAt);
  const day = format.dateTime(startsAt, { ...matchDay, timeZone: group.timezone });
  const time = format.dateTime(startsAt, { ...matchTime, timeZone: group.timezone });
  const where = [place, courtNumber && t("matches.card.court", { number: courtNumber })].filter(Boolean).join(" · ");
  const status = state !== "open"
    ? t(`join.match.${state}`)
    : spotsLeft > 0 ? t("matches.upcoming.spotsLeft", { count: spotsLeft }) : t("matches.upcoming.full");
  const layout = cardLayout("og");
  const { text } = layout;

  return drawImage(
    keepTextCovered(
      <CardFrame layout={layout} group={group}>
        <CardPanel layout={layout} style={{ flex: 1, padding: 40, gap: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 32 }}>
            <div style={{ ...display, fontSize: text.hero, lineHeight: 1.1, flex: 1, minWidth: 0 }}>
              {day.charAt(0).toLocaleUpperCase(locale) + day.slice(1)}
            </div>
            <div
              style={{
                ...display,
                flexShrink: 0,
                padding: "8px 32px",
                borderRadius: 999,
                background: CARD_COLORS.gold,
                fontSize: text.hero,
              }}
            >
              {time}
            </div>
          </div>
          {where && <div style={{ ...oneLine, fontSize: text.title, color: CARD_COLORS.muted }}>{where}</div>}
          <div style={{ fontSize: text.title, fontWeight: 800, color: CARD_COLORS.primary }}>{status}</div>
        </CardPanel>
      </CardFrame>,
      covered,
    ) as ReactElement,
    { ...size, fonts },
  );
}
