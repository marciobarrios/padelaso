export type PlayerId = string;
export type MatchId = string;
export type MatchEventId = string;
export type MatchVoteId = string;
export type GroupId = string;

export interface Group {
  id: GroupId;
  name: string;
  emoji: string;
  inviteCode: string;
  createdBy: string;
  createdAt: string | Date;
  /** IANA zone that defines the group's season quarters. */
  timezone?: string;
  /** False when an admin opted out of seasons. */
  seasonsEnabled?: boolean;
}

export interface GroupMember {
  groupId: GroupId;
  userId: string;
  role: "admin" | "member";
  joinedAt: string | Date;
}

export interface Player {
  id: PlayerId;
  name: string;
  emoji: string;
  /** A drawn character worn instead of the emoji, by its id in PLAYER_MASCOTS; null or absent for none. */
  mascot?: string | null;
  userId?: string | null;
  groupId: GroupId;
  createdBy?: string;
  createdAt: string | Date;
}

export interface MatchSet {
  team1Score: number;
  team2Score: number;
}

export interface Match {
  id: MatchId;
  date: string | Date;
  courtNumber?: number | null;
  team1: PlayerId[];
  team2: PlayerId[];
  sets: MatchSet[];
  groupId: GroupId;
  createdBy?: string;
  createdAt: string | Date;
  /** Null while live scoring is in progress; only finished matches count for seasons. */
  finishedAt?: string | Date | null;
  /** When the finished match's teams, score or date were last edited; null if never. */
  resultsCorrectedAt?: string | Date | null;
}

export interface MatchEvent {
  id: MatchEventId;
  matchId: MatchId;
  playerId: PlayerId;
  type: MatchEventType;
  createdBy?: string;
  createdAt: string | Date;
}

/** What event stats need from an event: who did what in which match. */
export type StatsEvent = Pick<MatchEvent, "matchId" | "playerId" | "type">;

export type MatchEventType =
  | "bola_fuera"
  | "por_4_metros"
  | "pelotazo"
  | "bola_perdida"
  | "ace"
  | "vibora"
  | "globo"
  | "bajada_muro"
  | "doble_falta"
  | "caida_epica"
  | "grito_guerra"
  | "raquetazo_cristal"
  | "por_la_puerta"
  | "tomahawk"
  | "tocaste_techo"
  | "por_3_metros"
  | "remate_red"
  | "cano"
  | "dejada_imposible"
  | "cinta"
  | "chiquita"
  | "salvada_top"
  | "raquetazo_companero"
  | "por_debajo_piernas"
  | "remontada"
  | "set_perfecto"
  | "remate"
  | "magic"
  | "bandeja";

export type VoteType = "mvp" | "jugada_del_partido";

export interface MatchVote {
  id: MatchVoteId;
  matchId: MatchId;
  voterPlayerId: PlayerId;
  votedForPlayerId: PlayerId;
  voteType: VoteType;
  createdAt: string | Date;
}

/** What vote stats need from a vote. Never who voted. */
export type StatsVote = Pick<MatchVote, "matchId" | "voteType" | "votedForPlayerId">;

export interface Profile {
  id: string;
  playerId?: string | null;
  displayName?: string;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface ScoreToken {
  token: string;
  currentMatchId: MatchId | null;
  createdAt: string;
  rotatedAt: string | null;
  lastUsedAt: string | null;
}
