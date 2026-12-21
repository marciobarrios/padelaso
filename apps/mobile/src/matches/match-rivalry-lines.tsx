import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { listAllGroupMatches, type PlayerSummary } from "@padelaso/data/queries";
import { pickRivalryMoments, rivalryLine, rivalryMomentForMatch, RIVALRY_MOMENT_EMOJI } from "@padelaso/domain/stats";
import type { Match, PlayerId } from "@padelaso/domain/types";
import { supabase } from "../auth/client";
import { useAuth } from "../auth/provider";
import { useStyles as useUIStyles, WholeWords } from "../components/ui";
import { useMessage } from "../i18n/message";
import { theme, useColors } from "../theme";

/** At most this many lines, as on the web, so the match detail doesn't fill up. */
const MAX_LINES = 2;

/**
 * Match detail: what the match did to the players' named rivalries (MAR-485,
 * MAR-568), «¡Venganza!», «Nueva bestia negra»… The signed-in user's own first,
 * said to them. Nothing for a live or drawn match, or when no named rivalry
 * changed. The group's other matches are read again whenever `revision`
 * changes; until the first read succeeds, nothing shows.
 */
export function MatchRivalryLines({
  match,
  players,
  revision,
}: {
  match: Match;
  /** The group's players. Players missing from it (deleted) are never named. */
  players: ReadonlyMap<string, PlayerSummary>;
  /** Changes whenever the match screen reads the match again. */
  revision: number;
}) {
  const common = useTranslations("common");
  const colors = useColors();
  const ui = useUIStyles();
  const m = useMessage();
  const userId = useAuth().state.session?.user.id;
  const [matches, setMatches] = useState<{ groupId: string; list: Match[] } | null>(null);
  const finished = match.finishedAt !== null;

  useEffect(() => {
    if (!supabase || !finished) return;
    let current = true;
    // A failed read keeps the last list: the current match always replaces its own copy in it.
    listAllGroupMatches(supabase, match.groupId).then(
      (list) => current && setMatches({ groupId: match.groupId, list }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [match.groupId, finished, revision]);

  const viewerPlayerId = useMemo(
    () => (userId ? ([...players.values()].find((player) => player.userId === userId)?.id ?? null) : null),
    [players, userId],
  );
  const moments = useMemo(
    () =>
      matches && matches.groupId === match.groupId
        ? pickRivalryMoments(rivalryMomentForMatch(match, matches.list, [...players.values()]), viewerPlayerId, MAX_LINES)
        : [],
    [match, matches, players, viewerPlayerId],
  );
  if (moments.length === 0) return null;
  const name = (id: PlayerId) => players.get(id)?.name ?? common("deletedPlayer");

  return (
    // The score card's last row: these lines are about this result.
    <View style={[styles.lines, { borderColor: colors.border }]}>
        {moments.map((moment) => (
          <View key={`${moment.playerId}-${moment.rivalId}`} style={styles.line}>
            <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.emoji}>
              {RIVALRY_MOMENT_EMOJI[moment.code]}
            </Text>
            <View style={styles.text}>
              <WholeWords label={m(rivalryLine(moment, viewerPlayerId, name))} style={ui.body} />
            </View>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lines: { gap: theme.space.xs, borderTopWidth: 2, borderStyle: "dashed", paddingHorizontal: 16, paddingVertical: 10 },
  line: { flexDirection: "row", gap: theme.space.sm },
  emoji: { fontSize: 16, lineHeight: 22 },
  text: { flex: 1 },
});
