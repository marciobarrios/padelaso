import { mapMatch } from "@padelaso/data/mappers";
import { listGroupPlayers } from "@padelaso/data/queries";
import type { Match } from "@padelaso/domain/types";
import { supabase } from "../auth/client";

/** The match, or null when it doesn't exist or RLS hides it. */
export async function readMatch(id: string, signal?: AbortSignal): Promise<Match | null> {
  if (!supabase) return null;
  let query = supabase.from("matches").select("*").eq("id", id);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data ? mapMatch(data) : null;
}

/** The match and its group's players, for the teams' names; null as readMatch. */
export async function readMatchDetail(id: string, signal: AbortSignal) {
  const match = await readMatch(id, signal);
  if (!match || !supabase) return null;
  const players = await listGroupPlayers(supabase, match.groupId);
  return { match, players: new Map(players.map((player) => [player.id, player])) };
}
