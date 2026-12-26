"use client";

import { useTranslations } from "next-intl";
import type { RatingEvent } from "@padelaso/domain/elo";
import { getMatchRatingSummary } from "@padelaso/domain/elo-display";
import { matchStory } from "@padelaso/domain/match-story";
import type { Match, MatchEvent, MatchVote, Player, PlayerId } from "@padelaso/domain/types";
import { Card, CardContent } from "@/components/ui/card";
import { useMessage } from "@/i18n/message";

/** Match detail: the match told in a few sentences (MAR-557). Nothing for a live match or one without a score. */
export function MatchStory({
  match,
  events,
  votes,
  ratingEvents = [],
  playerMap,
}: {
  match: Match;
  events: readonly MatchEvent[];
  votes: readonly MatchVote[];
  /** The group's rating history, once read. */
  ratingEvents?: readonly RatingEvent[];
  playerMap: ReadonlyMap<PlayerId, Player>;
}) {
  const t = useTranslations("matches.story");
  const common = useTranslations("common");
  const m = useMessage();
  const story = matchStory({
    match,
    events,
    votes,
    rating: getMatchRatingSummary(ratingEvents, match.id),
    players: playerMap,
    deletedLabel: common("deletedPlayer"),
  });
  if (story.length === 0) return null;
  return (
    <section aria-labelledby="match-story-title">
      <h2 id="match-story-title" className="mb-3 px-1 text-2xl">{t("title")}</h2>
      <Card>
        <CardContent className="p-4">
          <p className="text-[15px] leading-relaxed">{story.map(m).join(" ")}</p>
        </CardContent>
      </Card>
    </section>
  );
}
