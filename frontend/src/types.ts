export const ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"] as const;

export type Role = (typeof ROLES)[number];
export type BranchKey = "plan_a" | "plan_b";

export interface ChampionOption {
  champion: string;
  confidence: number;
  style: string;
}

export interface PlayerPool {
  player: string;
  role: Role;
  champions: ChampionOption[];
}

export interface GameState {
  picks: Record<string, Partial<Record<Role, string>>>;
  bans: Record<string, string[]>;
}

export interface SeriesState {
  synthetic?: boolean;
  teams: [string, string];
  games: GameState[];
  pools: Record<string, Partial<Record<Role, PlayerPool>>>;
}

export interface ValidatePickRequest {
  series: SeriesState;
  game_number: number;
  team: string;
  role: string;
  champion: string;
}

export interface ValidatePickResponse {
  allowed: boolean;
  reason: string | null;
  explanation: string;
}

export interface FearlessBlock {
  champion: string;
  picked_in_game: number;
  picked_by: string;
  role: string;
}

export interface ViabilityTeamResult {
  viable: boolean;
  options: Record<Role, string[]>;
  assignments: Partial<Record<Role, string>>;
  first_blocking_reason: string | null;
  role_conflict: string | null;
}

export interface ViabilityGameResult {
  teams: Record<string, ViabilityTeamResult>;
  fearless_blocks: FearlessBlock[];
}

export interface PoolScore {
  champion: string;
  confidence: number;
  score: number;
}

export interface BranchEvaluation {
  name: string;
  games: Record<"4" | "5", ViabilityGameResult>;
  first_blocking_reason: string | null;
  first_blocking_location: {
    game: number;
    team: string;
    reason: string | null;
  } | null;
  pool_scores: Record<string, Partial<Record<Role, PoolScore[]>>>;
}

export interface EvaluateResponse {
  plan_a: BranchEvaluation;
  plan_b: BranchEvaluation;
}

export interface HistoryItem {
  id: string;
  title: string;
  detail: string;
}

export interface PickNotice {
  tone: "allowed" | "blocked" | "error";
  message: string;
}
