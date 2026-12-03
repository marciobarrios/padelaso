import { NextRequest } from "next/server";
import { messageWriter, spanishTranslator } from "@/i18n/translator";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { EVENT_CONFIGS, getEventConfig } from "@padelaso/domain/events";
import { MatchEventType } from "@padelaso/domain/types";
import { requireActiveMatch } from "../_token";
import { fetchMatchRoster } from "../_match";
import { buildEventOptions, buildPlayerOptions } from "../shortcut/_options";
import { resolveEventQuery } from "./_resolve";

const VALID_EVENT_TYPES = new Set<string>(EVENT_CONFIGS.map((e) => e.type));

type ResolveErrorCode =
  | "no_event"
  | "no_player"
  | "ambiguous_event"
  | "ambiguous_player";

function spokenForResolveError(code: ResolveErrorCode): string {
  switch (code) {
    case "no_event":
      return "No reconocí ningún evento. Repite la frase.";
    case "no_player":
      return "No encontré al jugador en este partido.";
    case "ambiguous_event":
      return "Hay varios eventos posibles, sé más específico.";
    case "ambiguous_player":
      return "Hay varios jugadores posibles, dilo con apellido.";
  }
}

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
  const { verified, matchId } = auth;

  let body: EventRequestBody;
  try {
    body = (await request.json()) as EventRequestBody;
  } catch {
    return Response.json(
      {
        ok: false,
        error: "Body must be JSON",
        spoken: "Cuerpo de la petición no válido.",
      },
      { status: 400 }
    );
  }

  let { playerId, type } = body;
  const { eventOption, playerOption, query } = body;
  const admin = createAdminSupabaseClient();

  // Voice-driven path: resolve a free-form phrase against the roster + vocabulary.
  if (typeof query === "string" && query.trim() !== "" && (!playerId || !type)) {
    const roster = await fetchMatchRoster(admin, matchId);
    if (!roster) {
      return Response.json(
        {
          ok: false,
          error: "Match not found",
          spoken: "Partido no encontrado.",
        },
        { status: 404 }
      );
    }
    const result = resolveEventQuery(query, roster.players, verified.createdBy);
    if (!result.ok) {
      return Response.json(
        {
          ok: false,
          error: result.error,
          understood: result.understood,
          spoken: spokenForResolveError(result.error),
        },
        { status: 400 }
      );
    }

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
      return Response.json(
        {
          ok: false,
          error: error.message,
          spoken: "Error al guardar el evento.",
        },
        { status: 500 }
      );
    }

    return Response.json({
      ok: true,
      match: { id: matchId },
      id: inserted.id,
      type: result.type,
      playerId: result.playerId,
      playerName: result.playerName,
      eventLabel: result.eventLabel,
      spoken: `${result.eventLabel} para ${result.playerName}`,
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
      return Response.json(
        {
          ok: false,
          error: "Match not found",
          spoken: "Partido no encontrado.",
        },
        { status: 404 }
      );
    }

    type = buildEventOptions()[eventOption];
    playerId = buildPlayerOptions(
      [...resolvedRoster.team1Ids, ...resolvedRoster.team2Ids],
      resolvedRoster.players,
      verified.createdBy
    )[playerOption];

    if (!type) {
      return Response.json(
        {
          ok: false,
          error: `Unknown event option: ${eventOption}`,
          spoken: "Tipo de evento desconocido.",
        },
        { status: 400 }
      );
    }
    if (!playerId) {
      return Response.json(
        {
          ok: false,
          error: `Unknown player option: ${playerOption}`,
          spoken: "El jugador no está en este partido.",
        },
        { status: 400 }
      );
    }
  }

  // Legacy path: explicit playerId + type.
  if (!playerId || !type) {
    return Response.json(
      {
        ok: false,
        error:
          "playerId and type, or eventOption and playerOption, are required",
        spoken: "Faltan datos del evento.",
      },
      { status: 400 }
    );
  }
  if (!VALID_EVENT_TYPES.has(type)) {
    return Response.json(
      {
        ok: false,
        error: `Unknown event type: ${type}`,
        spoken: "Tipo de evento desconocido.",
      },
      { status: 400 }
    );
  }

  const roster = resolvedRoster ?? (await fetchMatchRoster(admin, matchId));
  if (!roster) {
    return Response.json(
      {
        ok: false,
        error: "Match not found",
        spoken: "Partido no encontrado.",
      },
      { status: 404 }
    );
  }
  // The roster, not the team ids: it leaves out deleted players (MAR-257).
  const matchPlayers = new Set(roster.players.map((p) => p.id));
  if (!matchPlayers.has(playerId)) {
    return Response.json(
      {
        ok: false,
        error: "playerId is not part of this match",
        spoken: "El jugador no está en este partido.",
      },
      { status: 400 }
    );
  }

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
    return Response.json(
      {
        ok: false,
        error: error.message,
        spoken: "Error al guardar el evento.",
      },
      { status: 500 }
    );
  }

  const playerName =
    roster.players.find((p) => p.id === playerId)?.name ?? "el jugador";
  const eventLabel = messageWriter(spanishTranslator)(getEventConfig(type).label);

  return Response.json({
    ok: true,
    match: { id: matchId },
    id: inserted.id,
    type,
    playerId,
    playerName,
    eventLabel,
    spoken: `${eventLabel} para ${playerName}`,
  });
}
