export type DraftSessionStatus = "setup" | "in_progress" | "completed" | "archived";

const transitions: Readonly<Record<DraftSessionStatus, ReadonlySet<DraftSessionStatus>>> = {
  setup: new Set(["in_progress", "archived"]),
  in_progress: new Set(["completed", "archived"]),
  completed: new Set(["archived"]),
  archived: new Set(),
};

export function isDraftStatusTransitionAllowed(from: string, to: DraftSessionStatus): boolean {
  return isDraftSessionStatus(from) && transitions[from].has(to);
}

function isDraftSessionStatus(value: string): value is DraftSessionStatus {
  return value === "setup" || value === "in_progress" || value === "completed" || value === "archived";
}
