import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getGroupSeasonAwards,
  getGroupSeasonSnapshots,
  getGroupSeasonStandings,
  getGroupSeasons,
  getSeasonChallenges,
  type SeasonSnapshot,
  type StoredSeasonAward,
} from "@padelaso/data/queries";
import type { SeasonChallenge } from "@padelaso/domain/season-challenge";
import type { GroupSeasons } from "@padelaso/domain/season-lifecycle";
import type { SeasonStandingsTable } from "@padelaso/domain/seasons";
import type { GroupId } from "@padelaso/domain/types";

export interface Competition {
  groupId: GroupId;
  seasons: GroupSeasons;
  /** Quarters with at least one standing, oldest first. */
  standings: SeasonStandingsTable[];
  /** Each quarter's live awards (logros until it closes), oldest first. */
  awards: { season: string; awards: StoredSeasonAward[] }[];
  /** Every version of every closed season's snapshot, oldest first (MAR-240). */
  snapshots: SeasonSnapshot[];
  /** Each season's shared goal (MAR-778), oldest first; empty when they couldn't be read. */
  challenges: SeasonChallenge[];
}

/** Read by the server for Home and by the browser everywhere. Brings the seasons up to date first, which is safe to repeat. */
export async function loadCompetition(client: SupabaseClient, groupId: GroupId): Promise<Competition> {
  const [[seasons, snapshots, [challenges, awards]], standings] = await Promise.all([
    // Reading the seasons snapshots any season that just closed, so the
    // snapshots are read after it.
    getGroupSeasons(client, groupId).then(
      async (seasons) =>
        [
          seasons,
          ...(await Promise.all([
            getGroupSeasonSnapshots(client, groupId),
            // Never worth failing the season for. The first read stores the
            // season's goal, which can grant its award, so the awards are read after it.
            getSeasonChallenges(client, seasons)
              .catch((error: unknown) => {
                Sentry.captureException(error, { tags: { operation: "season-challenge" } });
                return [];
              })
              .then(async (challenges) => [challenges, await getGroupSeasonAwards(client, groupId)] as const),
          ])),
        ] as const,
    ),
    getGroupSeasonStandings(client, groupId),
  ]);
  return { groupId, seasons, standings, awards, snapshots, challenges };
}
