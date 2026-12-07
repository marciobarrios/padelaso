import { NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase-admin";
import { MatchSet } from "@padelaso/domain/types";
import { shortcutFailure } from "../_language";
import { requireActiveMatch } from "../_token";

interface ScoreRequestBody {
  team?: 1 | 2;
  delta?: number;
  newSet?: boolean;
}

export async function POST(request: NextRequest) {
  const auth = await requireActiveMatch(request);
  if (auth instanceof Response) return auth;
  const { matchId, language } = auth;

  let body: ScoreRequestBody;
  try {
    body = (await request.json()) as ScoreRequestBody;
  } catch {
    return shortcutFailure(language, 400, "Body must be JSON", "unreadableBody");
  }

  const team = body.team;
  const delta = body.delta ?? 1;
  if (team !== 1 && team !== 2) {
    return shortcutFailure(language, 400, "team must be 1 or 2", "invalidTeam");
  }
  if (!Number.isFinite(delta) || delta < -10 || delta > 10) {
    return shortcutFailure(language, 400, "delta must be between -10 and 10", "invalidDelta");
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("increment_match_score", {
    p_match_id: matchId,
    p_team: team,
    p_delta: delta,
    p_new_set: body.newSet ?? false,
  });
  if (error?.code === "22003") {
    return shortcutFailure(language, 400, error.message, "scoreTooHigh");
  }
  if (error) {
    const status = error.code === "P0002" ? 404 : 500;
    return shortcutFailure(
      language,
      status,
      error.message,
      status === 404 ? "scoreMatchNotFound" : "scoreFailed"
    );
  }

  const updatedSets = data as MatchSet[];
  const last = updatedSets[updatedSets.length - 1];

  const score = `${last.team1Score}-${last.team2Score}`;
  const spoken = score;

  return Response.json({
    ok: true,
    match: { id: matchId },
    sets: updatedSets,
    score,
    setsSpoken: updatedSets
      .map((s) => `${s.team1Score}-${s.team2Score}`)
      .join(", "),
    spoken,
  });
}
