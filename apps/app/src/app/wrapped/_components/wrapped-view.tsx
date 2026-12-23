"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { Player } from "@padelaso/domain/types";
import type { GroupWrapped, PlayerWrapped } from "@padelaso/domain/wrapped";
import { groupSlideColor, playerSlideColor } from "@padelaso/domain/wrapped-palette";
import { useMessage } from "@/i18n/message";
import { NotYet, useGroupSlides, usePlayerSlides, type WrappedPeople } from "./wrapped-slides";
import { WrappedShare, type WrappedShareSlide } from "./wrapped-share";
import { WrappedStory, type StorySlide } from "./wrapped-story";
import { wrappedHref, type WrappedStoryScope } from "./wrapped-href";


export interface WrappedViewProps {
  scope: WrappedStoryScope;
  year: number;
  group: { id: string; name: string; emoji: string };
  me: Pick<Player, "id" | "name" | "emoji"> | null;
  players: Pick<Player, "id" | "name" | "emoji">[];
  player: PlayerWrapped | null;
  groupWrapped: GroupWrapped;
  /** When the data was read, for «Datos hasta el …» on the live edition. */
  readAt: string;
}


/** The player's or the group's Wrapped story, with «Compartir» on each slide. */
export function WrappedView(props: WrappedViewProps) {
  const { scope, year, group, me, players, player, groupWrapped, readAt } = props;
  const t = useTranslations("wrapped.story");
  const m = useMessage();
  const format = useFormatter();
  const [sharing, setSharing] = useState(false);
  const people: WrappedPeople = { byId: new Map(players.map((p) => [p.id, p])) };

  const playerSlides = usePlayerSlides(player ?? emptyPlayer(year), me ?? { name: "", emoji: "" }, people);
  const groupSlides = useGroupSlides(groupWrapped, group, people);

  const wrapped = scope === "player" && player ? player : groupWrapped;
  const edition =
    wrapped.edition === "live"
      ? t("editionLive", { edition: m(wrapped.editionLabel), date: format.dateTime(new Date(readAt), { day: "numeric", month: "long" }) })
      : m(wrapped.editionLabel);

  const other: WrappedStoryScope = scope === "player" ? "group" : "player";
  const switchLink = (me || other === "group") && (
    <Link
      href={wrappedHref(other)}
      prefetch={false}
      className="mt-3 flex min-h-11 items-center justify-center rounded-full border-2 border-[var(--story-fg)] px-4 text-base font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--story-fg)]"
    >
      {other === "group" ? t("seeGroup") : t("seePlayer")}
    </Link>
  );

  const share = (current: WrappedShareSlide) => (
    <WrappedShare groupId={group.id} year={year} current={current} onOpenChange={setSharing} />
  );

  let slides: StorySlide[];
  if (scope === "player" && (!player || !me || !player.available)) {
    const sets = player?.slides.find((slide) => slide.id === "sets")?.data;
    slides = [
      {
        key: "player-not-yet",
        color: playerSlideColor("cover"),
        content: <NotYet scope="player" sets={sets && "played" in sets ? sets.played : 0} />,
        footer: switchLink,
      },
    ];
  } else if (scope === "group" && !groupWrapped.available) {
    slides = [{ key: "group-not-yet", color: groupSlideColor("totals"), content: <NotYet scope="group" sets={0} />, footer: switchLink }];
  } else if (scope === "player") {
    slides = playerSlides.map((slide, i) => ({
      ...slide,
      footer: (
        <>
          {share({ scope: "player", slide: slide.id, playerId: me!.id })}
          {i === playerSlides.length - 1 && switchLink}
        </>
      ),
    }));
  } else {
    slides = groupSlides.map((slide, i) => ({
      ...slide,
      footer: (
        <>
          {share({ scope: "group", slide: slide.id })}
          {i === groupSlides.length - 1 && switchLink}
        </>
      ),
    }));
  }

  return (
    <WrappedStory
      key={scope}
      title={scope === "player" ? t("titlePlayer", { year }) : t("titleGroup", { year })}
      edition={edition}
      slides={slides}
      closeHref="/"
      held={sharing}
    />
  );
}

/** Stands in for a missing player Wrapped so the hooks run in the same order. */
const emptyPlayer = (year: number): PlayerWrapped => ({
  year,
  playerId: "",
  edition: "live",
  editionLabel: { key: "wrapped.edition.live" },
  available: false,
  slides: [],
});
