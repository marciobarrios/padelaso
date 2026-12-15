"use client";

import { useTranslations } from "next-intl";
import { ShareCardButton } from "@/components/cards/share-card";

/**
 * The finished match's image card (MAR-477), shared through the share sheet
 * (MAR-481) in 9:16 or 1:1, with a link back to the match.
 */
export function MatchShareImage({ groupId, matchId }: { groupId: string; matchId: string }) {
  const t = useTranslations("matches.shareCard");
  return (
    <section>
      <h2 className="mb-3 px-1 text-2xl">{t("title")}</h2>
      <ShareCardButton
        card="match"
        groupId={groupId}
        params={{ match: matchId }}
        link={{ kind: "match", groupId, matchId }}
      />
    </section>
  );
}
