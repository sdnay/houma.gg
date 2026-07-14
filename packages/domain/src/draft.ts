export type Side = "blue" | "red";

export type Role = "TOP" | "JGL" | "MID" | "BOT" | "SUP";

export type DraftMode = "live" | "scenario" | "fearless";

export type DraftActionType = "pick" | "ban";

export interface DraftTurn {
  readonly sequence: number;
  readonly side: Side;
  readonly type: DraftActionType;
}

export const STANDARD_DRAFT_SEQUENCE: readonly DraftTurn[] = [
  ["blue", "ban"], ["red", "ban"], ["blue", "ban"], ["red", "ban"],
  ["blue", "ban"], ["red", "ban"], ["blue", "pick"], ["red", "pick"],
  ["red", "pick"], ["blue", "pick"], ["blue", "pick"], ["red", "pick"],
  ["red", "ban"], ["blue", "ban"], ["red", "ban"], ["blue", "ban"],
  ["red", "pick"], ["blue", "pick"], ["blue", "pick"], ["red", "pick"],
].map(([side, type], index) => ({ sequence: index + 1, side, type } as DraftTurn));

export function standardDraftSequence(firstPickSide: Side = "blue"): readonly DraftTurn[] {
  if (firstPickSide === "blue") return STANDARD_DRAFT_SEQUENCE;
  return STANDARD_DRAFT_SEQUENCE.map((turn) => ({
    ...turn,
    side: turn.side === "blue" ? "red" : "blue",
  }));
}

export function nextStandardDraftTurn(actionCount: number, firstPickSide: Side = "blue"): DraftTurn | null {
  return standardDraftSequence(firstPickSide)[actionCount] ?? null;
}

export interface ChampionSelection {
  readonly champion: string;
  readonly role: Role;
}

export interface DraftSlot extends Partial<ChampionSelection> {
  readonly index: number;
  readonly status: "locked" | "active" | "pending";
}

export interface DraftAction {
  readonly side: Side;
  readonly type: DraftActionType;
  readonly champion: string;
  readonly sequence: number;
}

export interface CandidatePrediction {
  readonly champion: string;
  readonly actionType: DraftActionType;
  readonly probability: number;
  readonly evidenceCount: number;
}

export interface ModelFactor {
  readonly label: string;
  readonly value: string;
  readonly tone: "positive" | "warning" | "negative" | "neutral";
}

export interface DraftPlan {
  readonly id: string;
  readonly rank: number;
  readonly picks: readonly ChampionSelection[];
  readonly winProbability: number;
  readonly confidence: number;
  readonly winCondition: string;
  readonly risk: string;
}

export interface DraftContext {
  readonly organization: string;
  readonly opponent: string;
  readonly patch: string;
  readonly format: "BO1" | "BO3" | "BO5";
  readonly gameNumber: number;
  readonly activeSide: Side;
}

export function formatProbability(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

export function confidenceLabel(value: number): "High" | "Medium" | "Low" {
  if (value >= 0.7) return "High";
  if (value >= 0.5) return "Medium";
  return "Low";
}
