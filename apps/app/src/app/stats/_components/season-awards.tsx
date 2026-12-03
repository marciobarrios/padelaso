"use client";

import Link from "next/link";
import { useState } from "react";
import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { StoredSeasonAward } from "@padelaso/data/queries";
import { getSeasonAwardState, type SeasonAwardType } from "@padelaso/domain/season-awards";
import type { GroupSeason } from "@padelaso/domain/season-lifecycle";
import { ordinal, seasonName, seasonShortName, SEASON_STATUS_LABEL } from "@padelaso/domain/season-copy";
import {
  AWARD_LABEL,
  PODIUM_MEDALS,
  RECAP_COPY,
  awardEvidenceText,
  awardGroups,
  awardProgressLines,
  championLine,
  joinNamesSorted,
  seasonSharePath,
  seasonPodium,
  vacantAwardText,
  vacantPlaceNote,
} from "@padelaso/domain/season-recap";
import { seasonKeyOf, type SeasonStanding } from "@padelaso/domain/seasons";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type NameOf = (playerId: string) => string;

/**
 * The podium and champion line (MAR-236 §4.4, §4.7). Closing seasons show a
 * provisional podium with no champion wording; closed ones the final result
 * from the snapshot, a recap line and the share button.
 */
export function SeasonPodiumCard({
  season,
  standings,
  awards,
  nameOf,
  recap,
  notes,
  share,
}: {
  season: GroupSeason;
  standings: readonly SeasonStanding[];
  awards: readonly StoredSeasonAward[];
  nameOf: NameOf;
  /** «52 partidos · 9 jugadores», for a closed season. */
  recap?: string;
  /** Retroactive and corrected labels. */
  notes?: string[];
  share?: React.ReactNode;
}) {
  const t = useTranslations("seasons");
  const final = season.status === "closed";
  const champions = awards.filter((award) => award.award === "champion").map((award) => award.playerId);
  const places = seasonPodium(standings, awards, nameOf);
  const title = final ? RECAP_COPY.podium.final : RECAP_COPY.podium.provisional;
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="font-heading text-base font-bold">{title}</h3>
          {recap && <p className="text-xs text-muted-foreground tabular-nums">{recap}</p>}
        </div>
        <p className={cn("text-center font-heading text-lg font-bold", !final && "text-base font-medium")}>
          {final && champions.length > 0 && <span aria-hidden="true">🏆 </span>}
          {championLine(champions, season.status, nameOf)}
        </p>
        {places.length > 0 && (
          <ol className="grid gap-2" aria-label={final ? t("podium") : title}>
            {places.map((place) => (
              <li key={place.rank} className="flex items-center gap-2 rounded-2xl bg-muted/40 px-3 py-2 text-sm">
                <span aria-hidden="true">{PODIUM_MEDALS[place.rank - 1]}</span>
                <span className="w-8 font-heading font-bold tabular-nums">{ordinal(place.rank)}</span>
                <span className={cn("min-w-0 flex-1 truncate", place.points === null && "text-muted-foreground")}>
                  {place.points === null
                    ? final ? RECAP_COPY.vacantPlace.final : RECAP_COPY.vacantPlace.provisional
                    : joinNamesSorted(place.playerIds, nameOf)}
                </span>
                {place.points !== null && (
                  <span className="text-xs text-muted-foreground tabular-nums">{place.points} {t("pointsUnit")}</span>
                )}
              </li>
            ))}
          </ol>
        )}
        {places.some((place) => place.points === null) && (
          <p className="text-xs text-muted-foreground">{vacantPlaceNote(final)}</p>
        )}
        {notes?.map((note) => (
          <p key={note} className="text-xs text-muted-foreground">{note}</p>
        ))}
        {share}
      </CardContent>
    </Card>
  );
}

/**
 * The season's awards (MAR-236 §4.9): «Logros» while the season is live
 * (outlined, «En juego»), «Trofeos» once it is closed (filled, with the
 * season label). Every award is listed; one nobody holds says why.
 */
export function SeasonAwardsSection({
  season,
  awards,
  nameOf,
  today,
  correctedNotes,
  correctedWeekNotes,
  retroactiveNote,
}: {
  season: GroupSeason;
  awards: readonly StoredSeasonAward[];
  nameOf: NameOf;
  /** The group's local date (YYYY-MM-DD), for unbeaten weeks. */
  today: string;
  /** «Corregido el …» for each award type a correction changed. */
  correctedNotes?: ReadonlyMap<SeasonAwardType, string>;
  /** «Corregido el …» for each corrected unbeaten week, by its Monday. */
  correctedWeekNotes?: ReadonlyMap<string, string>;
  /** A backfilled season's trophies say so, each (spec §4.5). */
  retroactiveNote?: string | null;
}) {
  const t = useTranslations("seasons");
  const final = season.status === "closed";
  // Champion and podium are on the podium card.
  const groups = awardGroups(awards, nameOf).filter((group) => group.award !== "champion" && group.award !== "podium");
  const titleId = `season-awards-${season.id}`;
  return (
    <section aria-labelledby={titleId} className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 id={titleId} className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
          {final ? RECAP_COPY.awards.final : RECAP_COPY.awards.live}
        </h3>
        {!final && (
          <span className="rounded-full border border-dashed border-border px-2 py-0.5 text-xs text-muted-foreground">
            {RECAP_COPY.liveChip}
          </span>
        )}
      </div>
      {!final && <p className="text-xs text-muted-foreground">{RECAP_COPY.liveExplainer}</p>}
      <ul className="space-y-2">
        {groups.map(({ award, holders }) => {
          const label = AWARD_LABEL[award];
          // Unbeaten weeks are dated one by one, beside each week; the card
          // keeps the note only for a corrected week nobody holds now.
          const weekNote = (week: string | null) => (award === "unbeaten_week" && week ? correctedWeekNotes?.get(week) : undefined);
          const cardNote =
            award === "unbeaten_week"
              ? [...(correctedWeekNotes?.keys() ?? [])].some((week) => !holders.some((h) => h.award.weekStart === week))
                && correctedNotes?.get(award)
              : correctedNotes?.get(award);
          return (
            <li key={award}>
              <Card className={cn(!final && "border border-dashed border-border bg-transparent shadow-none ring-0")}>
                <CardContent className="flex gap-3 p-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-full text-lg",
                      final ? "bg-primary/15" : "border border-dashed border-border",
                    )}
                  >
                    {label.icon}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h4 className="text-sm font-semibold">{label.name}</h4>
                      {final && (
                        <span className="rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                          {seasonShortName(season)}
                        </span>
                      )}
                    </div>
                    {holders.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{vacantAwardText(award, final)}</p>
                    ) : (
                      <ul className="space-y-1">
                        {holders.map((holder) => {
                          const weekDone =
                            getSeasonAwardState(holder.award, { season: seasonKeyOf(season), status: season.status }, today) === "final";
                          const matchId = holder.award.award === "giant_killer" ? holder.award.evidence.matchId : null;
                          return (
                            <li key={`${holder.playerIds.join(":")}:${holder.award.weekStart ?? ""}`} className="text-sm">
                              <span className="font-medium">
                                {!final && award !== "unbeaten_week" && (
                                  <span className="text-muted-foreground">{RECAP_COPY.holderNow} </span>
                                )}
                                {joinNamesSorted(holder.playerIds, nameOf)}
                              </span>
                              {!final && award === "unbeaten_week" && (
                                <span
                                  className={cn(
                                    "ml-1.5 rounded-full px-1.5 text-[10px] font-semibold",
                                    weekDone
                                      ? "bg-primary/15 text-primary"
                                      : "border border-dashed border-border text-muted-foreground",
                                  )}
                                >
                                  {weekDone ? RECAP_COPY.weekState.final : RECAP_COPY.weekState.live}
                                </span>
                              )}
                              <span className="block text-xs text-muted-foreground tabular-nums">
                                {awardEvidenceText(holder.award, nameOf)}
                                {matchId && (
                                  <>
                                    {" · "}
                                    <Link
                                      href={`/matches/${matchId}`}
                                      className="font-medium text-primary underline-offset-4 hover:underline"
                                    >
                                      {t("viewMatch")}
                                    </Link>
                                  </>
                                )}
                              </span>
                              {weekNote(holder.award.weekStart) && (
                                <span className="block text-xs text-muted-foreground">{weekNote(holder.award.weekStart)}</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {retroactiveNote && holders.length > 0 && (
                      <p className="text-xs text-muted-foreground">{retroactiveNote}</p>
                    )}
                    {cardNote && <p className="text-xs text-muted-foreground">{cardNote}</p>}
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The viewer's way to the trophies with a match minimum («Tú», spec §4.2). */
export function MyAwardProgress({ standing }: { standing: Pick<SeasonStanding, "matches"> }) {
  const t = useTranslations("seasons");
  const lines = awardProgressLines(standing);
  if (lines.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 text-xs text-muted-foreground" aria-label={t("awardProgress")}>
      {lines.map((line) => (
        <li key={line.award}>
          <span aria-hidden="true">{AWARD_LABEL[line.award].icon} </span>
          {line.text}
        </li>
      ))}
    </ul>
  );
}

/** «Campeones y salón de la fama». Spreads its props, so a drawer can close on it (asChild). */
export function HallOfFameLink({ className, ...props }: Omit<React.ComponentProps<typeof Link>, "href">) {
  return (
    <Link
      {...props}
      href="/stats/temporadas"
      className={cn(
        "flex min-h-11 items-center justify-center text-sm font-medium text-primary underline-offset-4 hover:underline",
        className,
      )}
    >
      {RECAP_COPY.historyLink}
    </Link>
  );
}

/**
 * Shares a link to the season's recap. The link and text carry no names or
 * results: only members of the group can open it (spec §10: no images).
 */
export function ShareSeasonButton({ groupId, season }: { groupId: string; season: GroupSeason }) {
  const t = useTranslations("seasons.share");
  const [status, setStatus] = useState<string | null>(null);
  async function share() {
    const url = `${window.location.origin}${seasonSharePath(groupId, seasonKeyOf(season))}`;
    const title = t("title", { season: seasonName(season) });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: t("text", { title, status: SEASON_STATUS_LABEL[season.status].toLowerCase() }), url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus(RECAP_COPY.shareCopied);
    } catch {
      setStatus(t("copyLink", { url }));
    }
  }
  return (
    <div className="space-y-1">
      <Button variant="outline" className="min-h-11 w-full" onClick={share}>
        <Share2 className="size-4" aria-hidden="true" />
        {RECAP_COPY.share}
      </Button>
      <p role="status" className="text-center text-xs text-muted-foreground">{status}</p>
    </div>
  );
}
