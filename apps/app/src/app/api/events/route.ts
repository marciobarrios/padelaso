import { NextRequest } from "next/server";
import { getMessageWriter, getTranslator } from "@/i18n/translator";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { MatchEventType } from "@padelaso/domain/types";
import type { Locale } from "@padelaso/i18n";
import { shortcutFailure, type SpokenKey } from "../_language";
import { requireActiveMatch } from "../_token";
import { fetchMatchRoster } from "../_match";
import { buildEventOptions, buildPlayerOptions } from "../shortcut/_options";
import { resolveEventQuery } from "./_resolve";

const VALID_EVENT_TYPES = new Set<string>(EVENT_CONFIGS.map((e) => e.type));

const RESOLVE_ERRORS = {
  no_event: "noEvent",
  no_player: "noPlayer",
  ambiguous_event: "ambiguousEvent",
  ambiguous_player: "ambiguousPlayer",
} as const satisfies Record<string, SpokenKey>;

interface EventRequestBody {
  eventOption?: string;
  playerOption?: string;
  playerId?: string;
  type?: MatchEventType;
  query?: string;
}

export async function POST(request: NextRequest) {
  const auth = await requireActiveMatch(request);
  if (auth instanceof Response) return auth;
  const { verified, matchId, language } = auth;

  let body: EventRequestBody;
  try {
    body = (await request.json()) as EventRequestBody;
  } catch {
    return shortcutFailure(language, 400, "Body must be JSON", "invalidBody");
  }

  let { playerId, type } = body;
  const { eventOption, playerOption, query } = body;
  const admin = createAdminSupabaseClient();

  // Voice-driven path: resolve a free-form phrase against the roster + vocabulary.
  if (typeof query === "string" && query.trim() !== "" && (!playerId || !type)) {
    const roster = await fetchMatchRoster(admin, matchId);
    if (!roster) {
      return shortcutFailure(language, 404, "Match not found", "matchNotFound");
    }
    const result = resolveEventQuery(query, roster.players, verified.createdBy);
    if (!result.ok) {
      return shortcutFailure(language, 400, result.error, RESOLVE_ERRORS[result.error], {
        extra: { understood: result.understood },
      });
    }

    const replyLocale = language(); // read while the event saves
    const { data: inserted, error } = await admin
      .from("match_events")
      .insert({
        match_id: matchId,
        player_id: result.playerId,
        type: result.type,
        created_by: verified.createdBy,
      })
      .select("id")
      .single();
    if (error) {
      return shortcutFailure(language, 500, error.message, "saveEventFailed");
    }

    return eventSaved(await replyLocale, {
      matchId,
      id: inserted.id,
      type: result.type,
      playerId: result.playerId,
      playerName: result.playerName,
    });
  }

  // Tap-driven path: resolve the labels shown by the shortcut. Keeping this on
  // the server lets the shortcut display ordered names without exposing or
  // translating internal IDs on the Watch.
  let resolvedRoster: Awaited<ReturnType<typeof fetchMatchRoster>> = null;
  if (
    typeof eventOption === "string" &&
    eventOption !== "" &&
    typeof playerOption === "string" &&
    playerOption !== "" &&
    (!playerId || !type)
  ) {
    resolvedRoster = await fetchMatchRoster(admin, matchId);
    if (!resolvedRoster) {
      return shortcutFailure(language, 404, "Match not found", "matchNotFound");
    }

    type = buildEventOptions()[eventOption];
    playerId = buildPlayerOptions(
      [...resolvedRoster.team1Ids, ...resolvedRoster.team2Ids],
      resolvedRoster.players,
      verified.createdBy
    )[playerOption];

    if (!type) {
      return shortcutFailure(language, 400, `Unknown event option: ${eventOption}`, "unknownEvent");
    }
    if (!playerId) {
      return shortcutFailure(language, 400, `Unknown player option: ${playerOption}`, "playerNotInMatch");
    }
  }

  // Legacy path: explicit playerId + type.
  if (!playerId || !type) {
    return shortcutFailure(
      language,
      400,
      "playerId and type, or eventOption and playerOption, are required",
      "missingEvent"
    );
  }
  if (!VALID_EVENT_TYPES.has(type)) {
    return shortcutFailure(language, 400, `Unknown event type: ${type}`, "unknownEvent");
  }

  const roster = resolvedRoster ?? (await fetchMatchRoster(admin, matchId));
  if (!roster) {
    return shortcutFailure(language, 404, "Match not found", "matchNotFound");
  }
  // The roster, not the team ids: it leaves out deleted players (MAR-257).
  const matchPlayers = new Set(roster.players.map((p) => p.id));
  if (!matchPlayers.has(playerId)) {
    return shortcutFailure(language, 400, "playerId is not part of this match", "playerNotInMatch");
  }

  const replyLocale = language(); // read while the event saves
  const { data: inserted, error } = await admin
    .from("match_events")
    .insert({
      match_id: matchId,
      player_id: playerId,
      type,
      created_by: verified.createdBy,
    })
    .select("id")
    .single();
  if (error) {
    return shortcutFailure(language, 500, error.message, "saveEventFailed");
  }

  return eventSaved(await replyLocale, {
    matchId,
    id: inserted.id,
    type,
    playerId,
    playerName: roster.players.find((p) => p.id === playerId)?.name ?? null,
  });
}

/** The saved event, its label and the sentence Siri reads, in `locale`. */
async function eventSaved(
  locale: Locale,
  saved: { matchId: string; id: string; type: MatchEventType; playerId: string; playerName: string | null }
) {
  const [write, t] = await Promise.all([getMessageWriter(locale), getTranslator(locale)]);
  const playerName = saved.playerName ?? t("shortcut.spoken.somePlayer");
  const eventLabel = write(getEventConfig(saved.type).label);
  return Response.json({
    ok: true,
    match: { id: saved.matchId },
    id: saved.id,
    type: saved.type,
    playerId: saved.playerId,
    playerName,
    eventLabel,
    spoken: t("shortcut.spoken.eventSaved", { event: eventLabel, player: playerName }),
  });
}
