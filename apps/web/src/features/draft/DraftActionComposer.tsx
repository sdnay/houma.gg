import { useMemo, useState } from "react";
import { LockKeyhole, Undo2 } from "lucide-react";

import { nextStandardDraftTurn, type Role } from "@lol/domain";
import { DraftApiError, type DraftSession, type RecordDraftActionInput } from "../../api/draftSessions";
import type { ChampionReference } from "../../api/reference";

interface DraftActionComposerProps {
  readonly session: DraftSession;
  readonly champions: readonly ChampionReference[];
  readonly onRecord: (input: RecordDraftActionInput) => Promise<unknown>;
  readonly onRevert: (expectedRevision: number, reason: string) => Promise<unknown>;
  readonly unavailableChampionIds: ReadonlySet<number>;
}

export function DraftActionComposer({ session, champions, onRecord, onRevert, unavailableChampionIds }: DraftActionComposerProps) {
  const nextTurn = nextStandardDraftTurn(session.actions.length, session.firstPickSide);
  const used = useMemo(() => new Set(session.actions.map((action) => action.championId)), [session.actions]);
  const available = useMemo(
    () => champions.filter((champion) => !used.has(champion.championId) && !unavailableChampionIds.has(champion.championId)),
    [champions, unavailableChampionIds, used],
  );
  const [championId, setChampionId] = useState<number | null>(null);
  const [role, setRole] = useState<Role | "">("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!nextTurn || session.status === "completed" || session.status === "archived") return null;

  const submit = async () => {
    if (!championId) return;
    setBusy(true);
    setMessage(null);
    try {
      await onRecord({ expectedRevision: session.revision, side: nextTurn.side, type: nextTurn.type, championId, role: nextTurn.type === "pick" && role ? role : null });
      setChampionId(null);
      setRole("");
    } catch (cause) {
      setMessage(commandError(cause));
    } finally {
      setBusy(false);
    }
  };

  const revert = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await onRevert(session.revision, "Draft operator correction");
      setChampionId(null);
    } catch (cause) {
      setMessage(commandError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`draft-action-composer draft-action-composer--${nextTurn.side}`} aria-label="Next draft action">
      <div className="draft-action-composer__turn"><span>Turn {nextTurn.sequence}</span><strong>{nextTurn.side} {nextTurn.type}</strong></div>
      <label><span>Champion</span><select value={championId ?? ""} onChange={(event) => setChampionId(event.target.value ? Number(event.target.value) : null)}><option value="">Select champion</option>{available.map((champion) => <option value={champion.championId} key={champion.championId}>{champion.name}</option>)}</select></label>
      {nextTurn.type === "pick" ? <label><span>Role (optional)</span><select value={role} onChange={(event) => setRole(event.target.value as Role | "")}><option value="">Flex / unknown</option>{["TOP", "JGL", "MID", "BOT", "SUP"].map((value) => <option key={value}>{value}</option>)}</select></label> : null}
      <button className="primary-button" type="button" disabled={!championId || busy} onClick={() => void submit()}><LockKeyhole aria-hidden="true" />Lock {nextTurn.type}</button>
      <button className="icon-button" type="button" title="Revert last action" disabled={session.actions.length === 0 || busy} onClick={() => void revert()}><Undo2 aria-hidden="true" /></button>
      {message ? <p role="alert">{message}</p> : null}
    </section>
  );
}

function commandError(cause: unknown): string {
  if (cause instanceof DraftApiError && cause.payload && typeof cause.payload === "object" && "code" in cause.payload) {
    if (cause.payload.code === "STALE_DRAFT_REVISION") return "The session changed. Latest data is being loaded.";
    if (cause.payload.code === "CHAMPION_ALREADY_DRAFTED") return "This champion is already present in the draft.";
    if (cause.payload.code === "FEARLESS_CHAMPION_UNAVAILABLE") return "This champion was picked in a previous Fearless game.";
  }
  return cause instanceof Error ? cause.message : "The draft command failed";
}
